"""Phase 2 ML verification tests: Stage 1 PyTorch NLI + Stage 2 pure-PyTorch EpiGNN."""

from __future__ import annotations

import json
import time

import torch

from app.config import REPO_ROOT
from app.services.openalex import CrawledEdge, CrawledNode
from app.services.stance_scorer import METADATA_FALLBACK_PROBS, StanceScorer
from ml.model import EpiGNN, build_graph_tensors


def _dummy_node(
    nid: str,
    *,
    hop: int = 0,
    is_retracted: bool = False,
    severity: float = 0.0,
    abstract: str | None = None,
) -> CrawledNode:
    return CrawledNode(
        id=nid,
        doi=f"10.1000/{nid.lower()}",
        title=f"Study {nid}",
        short_label=f"Author {2010 + hop}",
        authors=["Author A"],
        year=2010 + hop,
        venue="Journal",
        abstract=abstract,
        cited_by_count=42,
        reference_count=15,
        hop=hop,
        role="root" if hop == 0 else "downstream",
        is_retracted=is_retracted,
        has_expression_of_concern=False,
        retraction_reason="Data fabrication" if is_retracted else None,
        retraction_date="2024-06-24" if is_retracted else None,
        retraction_severity=severity,
        open_access=True,
    )


def test_stance_scorer_metadata_fallback_is_honest() -> None:
    """Missing abstracts must return metadata_fallback neutral prior, never guessed Supports."""
    scorer = StanceScorer(device="cpu")
    n0 = _dummy_node("W0", hop=0, abstract=None)
    n1 = _dummy_node("W1", hop=1, abstract=None)
    e1 = CrawledEdge(
        id="e-1", source="W0", target="W1", citing_id="W1", cited_id="W0", direction="cited_by"
    )
    res = scorer.score_edges({"W0": n0, "W1": n1}, [e1])
    st = res["e-1"]
    assert st.stance_source == "metadata_fallback"
    assert st.stance_label == "neutral"
    assert (st.p_support, st.p_contradict, st.p_neutral) == METADATA_FALLBACK_PROBS
    assert st.evidence_snippet is None


def test_stance_scorer_distinguishes_contradiction_vs_support() -> None:
    scorer = StanceScorer(device="cpu")
    scores = scorer.score_pairs(
        [
            (
                "Our measurements found no evidence of room-temperature superconductivity in LK-99; samples behave as insulators.",
                "LK-99 is a room-temperature ambient-pressure superconductor.",
            ),
            (
                "Independent experiments replicated and confirmed that self-attention improves translation quality.",
                "Self-attention improves translation quality.",
            ),
        ]
    )
    # Pair 0: strong contradiction
    assert scores[0][1] > 0.70
    # Pair 1: strong support
    assert scores[1][0] > 0.70


def test_epignn_checkpoint_loads_and_propagates_monotonically() -> None:
    weights_path = REPO_ROOT / "ml" / "artifacts" / "epignn.pt"
    assert weights_path.exists(), "Run `python ml/train.py` before Checkpoint 2 tests."

    ckpt = torch.load(weights_path, map_location="cpu", weights_only=True)
    model = EpiGNN(**ckpt["config"])
    model.load_state_dict(ckpt["state_dict"])
    model.eval()

    # 4-node citation chain: N0 (root) <- N1 (hop 1) <- N2 (hop 2) <- N3 (hop 3)
    nodes = [
        {
            "id": f"N{i}",
            "hop": i,
            "is_retracted": False,
            "retraction_severity": 0.0,
            "has_expression_of_concern": False,
            "cited_by_count": 50,
            "reference_count": 10,
            "year": 2015 + i,
            "open_access": True,
        }
        for i in range(4)
    ]
    edges = [
        {
            "id": f"e-{i}",
            "citing_id": f"N{i}",
            "cited_id": f"N{i - 1}",
            "p_support": 0.75,
            "p_contradict": 0.05,
            "p_neutral": 0.20,
        }
        for i in range(1, 4)
    ]

    x_clean, ei, ea, _ = build_graph_tensors(nodes, edges)
    x_ret, _, _, _ = build_graph_tensors(nodes, edges, toggled_retracted_ids={"N0"})

    with torch.inference_mode():
        out_clean = model(x_clean, ei, ea)
        out_ret = model(x_ret, ei, ea)

    assert out_ret.per_hop_scores.shape == (4, 4)
    # Root N0 drops sharply when simulated retracted
    assert float(out_ret.final_scores[0]) < 0.25
    # Every downstream node (Hops 1, 2, 3) visibly loses integrity when N0 is retracted
    for hop_idx in (1, 2, 3):
        assert float(out_ret.final_scores[hop_idx]) < float(out_clean.final_scores[hop_idx]) - 0.01


def test_epignn_cpu_latency_and_eval_report_beats_baselines() -> None:
    report_path = REPO_ROOT / "ml" / "artifacts" / "eval_report.json"
    assert report_path.exists(), "eval_report.json missing."
    report = json.loads(report_path.read_text(encoding="utf-8"))

    metrics = report["metrics"]
    assert metrics["monotonicity_rate"] >= 0.98
    assert metrics["cpu_inference_ms"] < 50.0

    rows = {r["model_name"]: r for r in report["ablation_table"]}
    epignn = rows["EpiGNN (Pure-PyTorch 3-Layer GAT)"]
    naive = rows["Naive 1-Hop Retraction Lookup"]
    decay = rows["Fixed Exponential Hop-Decay Baseline"]
    assert epignn["roc_auc"] > naive["roc_auc"]
    assert epignn["roc_auc"] > decay["roc_auc"]
    assert epignn["f1"] >= naive["f1"]
    assert epignn["f1"] >= decay["f1"]

    # Direct 45-node CPU forward latency check
    ckpt = torch.load(REPO_ROOT / "ml" / "artifacts" / "epignn.pt", map_location="cpu", weights_only=True)
    model = EpiGNN(**ckpt["config"])
    model.load_state_dict(ckpt["state_dict"])
    model.eval()

    x = torch.rand((45, 10))
    ei = torch.randint(0, 45, (2, 160))
    ea = torch.rand((160, 5))
    with torch.inference_mode():
        _ = model(x, ei, ea)
        t0 = time.perf_counter()
        _ = model(x, ei, ea)
        ms = (time.perf_counter() - t0) * 1000.0
    assert ms < 50.0, f"45-node CPU forward took {ms:.2f}ms (must be <50ms)"
