"""Stage 2 runtime service: CPU EpiGNN scoring, attention extraction, and <100ms What-If simulation."""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path
from typing import Any, Optional

import torch

from app.config import REPO_ROOT, get_settings
from app.schemas import (
    CitationEdge,
    GraphPayload,
    ModelCardResponse,
    PaperNode,
    SimulatedNodeUpdate,
    SimulationResponse,
    UpstreamContributor,
    tier_of,
)
from app.services.openalex import CrawledEdge, CrawledNode
from app.services.stance_scorer import StanceResult

# Ensure repo root is importable regardless of whether uvicorn runs from repo root or backend/
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from ml.model import EpiGNN, build_graph_tensors  # noqa: E402


def _extract_edge_attentions(
    edge_attention: torch.Tensor,
    edge_lookup: list[tuple[str, int]],
    edges_raw: list[dict[str, Any]],
) -> dict[str, float]:
    """Map directional propagation attention weights back to canonical CitationEdge IDs."""
    # Prefer dependency-channel (+1) attention; keep max if challenge channel (-1) is stronger (e.g. LK-99)
    attn_by_edge: dict[str, float] = {str(e["id"]): 0.0 for e in edges_raw}
    if edge_attention.numel() == 0:
        return attn_by_edge

    attn_vals = edge_attention.detach().cpu().tolist()
    for (eid, _sign), val in zip(edge_lookup, attn_vals):
        v = float(val)
        if v > attn_by_edge.get(eid, 0.0):
            attn_by_edge[eid] = v

    return {eid: round(min(max(v, 0.0), 1.0), 4) for eid, v in attn_by_edge.items()}


def _compute_top_upstream_risks(
    nodes_raw: list[dict[str, Any]],
    edges_raw: list[dict[str, Any]],
    edge_index: torch.Tensor,
    edge_attention: torch.Tensor,
    final_scores_01: list[float],
    toggled_set: set[str],
) -> dict[str, list[UpstreamContributor]]:
    """Rank top upstream risk contributors per node using EpiGNN attention weights α."""
    if edge_index.numel() == 0:
        return {n["id"]: [] for n in nodes_raw}

    src_list = edge_index[0].detach().cpu().tolist()
    dst_list = edge_index[1].detach().cpu().tolist()
    attn_list = edge_attention.detach().cpu().tolist()

    # Aggregate best attention per (dst_idx, src_idx) pair
    incoming_map: dict[int, dict[int, float]] = {}
    for s_idx, d_idx, a_val in zip(src_list, dst_list, attn_list):
        if s_idx == d_idx:
            continue
        bucket = incoming_map.setdefault(d_idx, {})
        if a_val > bucket.get(s_idx, 0.0):
            bucket[s_idx] = float(a_val)

    result: dict[str, list[UpstreamContributor]] = {}
    for dst_idx, node in enumerate(nodes_raw):
        nid = node["id"]
        neighbors = incoming_map.get(dst_idx, {})
        ranked: list[tuple[float, UpstreamContributor]] = []
        for src_idx, alpha in neighbors.items():
            src_node = nodes_raw[src_idx]
            src_id = src_node["id"]
            is_ret = bool(src_node.get("is_retracted", False))
            is_sim = src_id in toggled_set
            # Prioritize high-attention & low-integrity/retracted contributors
            risk_priority = alpha * (1.35 - final_scores_01[src_idx])
            ranked.append(
                (
                    risk_priority,
                    UpstreamContributor(
                        node_id=src_id,
                        label=str(src_node.get("short_label") or src_node.get("title") or src_id),
                        doi=src_node.get("doi"),
                        is_retracted=is_ret,
                        is_simulated_retracted=is_sim,
                        attention=round(min(max(alpha, 0.0), 1.0), 3),
                    ),
                )
            )
        ranked.sort(key=lambda item: item[0], reverse=True)
        result[nid] = [contrib for _, contrib in ranked[:4]]
    return result


class GNNService:
    """Singleton CPU inference wrapper for trained pure-PyTorch EpiGNN."""

    def __init__(
        self,
        *,
        weights_path: Optional[Path] = None,
        report_path: Optional[Path] = None,
    ) -> None:
        settings = get_settings()
        self.weights_path = Path(weights_path or settings.epignn_weights_path)
        self.report_path = Path(report_path or settings.eval_report_path)
        self._model: Optional[EpiGNN] = None

    @property
    def is_loaded(self) -> bool:
        return self._model is not None

    def load(self) -> None:
        if self._model is not None:
            return
        if not self.weights_path.exists():
            raise FileNotFoundError(f"EpiGNN weights missing at {self.weights_path}")
        ckpt = torch.load(self.weights_path, map_location="cpu", weights_only=True)
        model = EpiGNN(**ckpt["config"])
        model.load_state_dict(ckpt["state_dict"])
        model.eval()
        # Warm up PyTorch CPU kernels so even the first /api/simulate request runs in <5ms
        with torch.inference_mode():
            _ = model(
                torch.zeros((2, 10), dtype=torch.float32),
                torch.tensor([[0], [1]], dtype=torch.long),
                torch.zeros((1, 5), dtype=torch.float32),
            )
        self._model = model

    def get_model_card(self) -> ModelCardResponse:
        if not self.report_path.exists():
            raise FileNotFoundError(f"Eval report missing at {self.report_path}")
        data = json.loads(self.report_path.read_text(encoding="utf-8"))
        return ModelCardResponse.model_validate(data)

    def score_crawled_graph(
        self,
        crawled_nodes: dict[str, CrawledNode],
        crawled_edges: list[CrawledEdge],
        stances_by_edge: dict[str, StanceResult],
    ) -> GraphPayload:
        """Run EpiGNN forward pass on a crawled + NLI-scored graph and build GraphPayload."""
        self.load()
        assert self._model is not None

        ordered_nodes = list(crawled_nodes.values())
        nodes_raw: list[dict[str, Any]] = [
            {
                "id": n.id,
                "doi": n.doi,
                "title": n.title,
                "short_label": n.short_label,
                "year": n.year,
                "cited_by_count": n.cited_by_count,
                "reference_count": n.reference_count,
                "hop": n.hop,
                "role": n.role,
                "is_retracted": n.is_retracted,
                "has_expression_of_concern": n.has_expression_of_concern,
                "retraction_severity": n.retraction_severity,
                "open_access": n.open_access,
            }
            for n in ordered_nodes
        ]
        edges_raw: list[dict[str, Any]] = []
        for e in crawled_edges:
            st = stances_by_edge[e.id]
            edges_raw.append(
                {
                    "id": e.id,
                    "source": e.source,
                    "target": e.target,
                    "citing_id": e.citing_id,
                    "cited_id": e.cited_id,
                    "direction": e.direction,
                    "p_support": st.p_support,
                    "p_contradict": st.p_contradict,
                    "p_neutral": st.p_neutral,
                    "stance_label": st.stance_label,
                    "stance_source": st.stance_source,
                    "evidence_snippet": st.evidence_snippet,
                }
            )

        x, edge_index, edge_attr, edge_lookup = build_graph_tensors(nodes_raw, edges_raw)
        with torch.inference_mode():
            out = self._model(x, edge_index, edge_attr)

        per_hop_100 = (out.per_hop_scores.detach().cpu() * 100.0).tolist()  # [4][N]
        final_01 = out.final_scores.detach().cpu().tolist()
        attn_by_edge = _extract_edge_attentions(out.edge_attention, edge_lookup, edges_raw)
        top_risks_map = _compute_top_upstream_risks(
            nodes_raw, edges_raw, edge_index, out.edge_attention, final_01, set()
        )

        # Highlight the single hottest contagion edge for on-canvas α pill (ui.md §2.3)
        hottest_edge_id: Optional[str] = None
        hottest_score = -1.0
        node_by_id = {n.id: n for n in ordered_nodes}
        for er in edges_raw:
            eid = er["id"]
            a_val = attn_by_edge.get(eid, 0.0)
            cited_n = node_by_id.get(er["cited_id"])
            risk_boost = 1.5 if (cited_n and cited_n.is_retracted) else (1.3 if er["p_contradict"] > 0.42 else 1.0)
            if a_val * risk_boost > hottest_score and a_val > 0.05:
                hottest_score = a_val * risk_boost
                hottest_edge_id = eid

        paper_nodes: list[PaperNode] = []
        for idx, n in enumerate(ordered_nodes):
            hop_scores = [round(float(per_hop_100[layer][idx]), 1) for layer in range(4)]
            final_score = hop_scores[3]
            exposure = round(max(0.0, hop_scores[0] - final_score), 1)
            paper_nodes.append(
                PaperNode(
                    id=n.id,
                    doi=n.doi,
                    title=n.title,
                    short_label=n.short_label,
                    authors=n.authors,
                    year=n.year,
                    venue=n.venue,
                    abstract=n.abstract,
                    cited_by_count=n.cited_by_count,
                    reference_count=n.reference_count,
                    hop=n.hop,
                    role=n.role,  # type: ignore[arg-type]
                    is_retracted=n.is_retracted,
                    has_expression_of_concern=n.has_expression_of_concern,
                    retraction_reason=n.retraction_reason,
                    retraction_date=n.retraction_date,
                    retraction_severity=n.retraction_severity,
                    open_access=n.open_access,
                    integrity_score=final_score,
                    tier=tier_of(final_score),
                    per_hop_scores=hop_scores,
                    contagion_exposure=exposure,
                    top_upstream_risks=top_risks_map.get(n.id, []),
                    is_simulated_retracted=False,
                    score_delta=None,
                )
            )

        citation_edges: list[CitationEdge] = []
        for er in edges_raw:
            eid = er["id"]
            citation_edges.append(
                CitationEdge(
                    id=eid,
                    source=er["source"],
                    target=er["target"],
                    citing_id=er["citing_id"],
                    cited_id=er["cited_id"],
                    direction=er["direction"],
                    p_support=er["p_support"],
                    p_contradict=er["p_contradict"],
                    p_neutral=er["p_neutral"],
                    stance_label=er["stance_label"],
                    stance_source=er["stance_source"],
                    evidence_snippet=er["evidence_snippet"],
                    attention_weight=attn_by_edge.get(eid, 0.0),
                    is_top_attention=(eid == hottest_edge_id),
                )
            )

        return GraphPayload(nodes=paper_nodes, edges=citation_edges)

    def simulate_retraction(
        self,
        graph: GraphPayload,
        *,
        toggled_retracted_ids: list[str],
        audit_id: Optional[str] = None,
        root_node_id: Optional[str] = None,
    ) -> SimulationResponse:
        """Fast (<100ms) pure-PyTorch EpiGNN counterfactual What-If re-inference."""
        self.load()
        assert self._model is not None

        t0 = time.perf_counter()
        toggled_set = set(toggled_retracted_ids)

        nodes_raw = [n.model_dump() for n in graph.nodes]
        edges_raw = [e.model_dump() for e in graph.edges]

        x_cf, edge_index, edge_attr, edge_lookup = build_graph_tensors(
            nodes_raw, edges_raw, toggled_retracted_ids=toggled_set
        )
        with torch.inference_mode():
            out_cf = self._model(x_cf, edge_index, edge_attr)

        per_hop_100 = (out_cf.per_hop_scores.detach().cpu() * 100.0).tolist()
        final_01 = out_cf.final_scores.detach().cpu().tolist()
        attn_by_edge = _extract_edge_attentions(out_cf.edge_attention, edge_lookup, edges_raw)
        top_risks_map = _compute_top_upstream_risks(
            nodes_raw, edges_raw, edge_index, out_cf.edge_attention, final_01, toggled_set
        )

        updates: list[SimulatedNodeUpdate] = []
        drops_downstream: list[float] = []
        affected_over_25 = 0
        root_id = root_node_id or (graph.nodes[0].id if graph.nodes else "")
        root_score = 0.0

        for idx, orig in enumerate(graph.nodes):
            hop_scores = [round(float(per_hop_100[layer][idx]), 1) for layer in range(4)]
            new_score = hop_scores[3]
            delta = round(new_score - orig.integrity_score, 1)
            is_sim = orig.id in toggled_set

            if orig.id == root_id:
                root_score = new_score

            # Count non-toggled downstream/affected papers whose score drops
            if not is_sim and delta <= -1.0:
                drops_downstream.append(abs(delta))
                if delta <= -25.0:
                    affected_over_25 += 1

            updates.append(
                SimulatedNodeUpdate(
                    node_id=orig.id,
                    integrity_score=new_score,
                    tier=tier_of(new_score),
                    per_hop_scores=hop_scores,
                    score_delta=delta,
                    is_simulated_retracted=is_sim,
                    top_upstream_risks=top_risks_map.get(orig.id, []),
                )
            )

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        avg_drop = round(sum(drops_downstream) / len(drops_downstream), 1) if drops_downstream else 0.0

        return SimulationResponse(
            audit_id=audit_id,
            toggled_retracted_ids=sorted(toggled_set),
            root_integrity_score=root_score,
            root_tier=tier_of(root_score),
            affected_count_over_25=affected_over_25,
            affected_count_total=len(drops_downstream),
            average_drop=avg_drop,
            inference_ms=elapsed_ms,
            node_updates=updates,
            edge_attention_updates=attn_by_edge,
        )


_gnn_singleton: Optional[GNNService] = None


def get_gnn_service() -> GNNService:
    global _gnn_singleton
    if _gnn_singleton is None:
        _gnn_singleton = GNNService()
    return _gnn_singleton
