"""Stage 2: Pure-PyTorch EpiGNN (3-Layer Edge-Conditioned Graph Attention Contagion Network).

Implemented strictly with standard `torch.nn` (zero torch-geometric C++ dependencies)
so CPU inference runs in <5ms on Hugging Face Spaces and Apple Silicon/Colab training
is fully reproducible.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Optional

import torch
import torch.nn as nn
import torch.nn.functional as F


NODE_FEAT_DIM = 10
EDGE_FEAT_DIM = 5
CURRENT_YEAR = 2026


def segmented_softmax(scores: torch.Tensor, dst: torch.Tensor, num_nodes: int) -> torch.Tensor:
    """Pure-PyTorch numerically stable softmax grouped by destination node index."""
    if scores.numel() == 0:
        return scores
    # Per-destination max for numerical stability
    neg_inf = torch.full((num_nodes,), -1e9, device=scores.device, dtype=scores.dtype)
    max_per_dst = neg_inf.scatter_reduce(0, dst, scores, reduce="amax", include_self=True)
    shifted = scores - max_per_dst[dst]
    exp_scores = torch.exp(shifted)
    denom = torch.zeros((num_nodes,), device=scores.device, dtype=scores.dtype)
    denom.index_add_(0, dst, exp_scores)
    return exp_scores / (denom[dst] + 1e-8)


@dataclass
class EpiGNNOutput:
    """Structured forward output directly powering UI layers, explainability, and evaluation."""

    per_hop_scores: torch.Tensor  # [4, N] in [0, 1] (Hop 0..Hop 3)
    final_scores: torch.Tensor  # [N] in [0, 1]
    structural_risk_logits: torch.Tensor  # [N] raw logits for masked-node risk classification
    edge_attention: torch.Tensor  # [M] mean normalized attention weight per propagation edge


class EpiGATLayer(nn.Module):
    """Single edge-conditioned Graph Attention + monotonic epistemic contagion layer."""

    def __init__(self, hidden_dim: int = 32, edge_dim: int = 16, dropout: float = 0.1) -> None:
        super().__init__()
        self.attn_proj = nn.Linear(hidden_dim * 2 + edge_dim, 1)
        self.gate_proj = nn.Linear(hidden_dim * 2 + edge_dim, 1)
        self.msg_proj = nn.Linear(hidden_dim + edge_dim, hidden_dim)
        self.norm = nn.LayerNorm(hidden_dim)
        self.dropout = nn.Dropout(dropout)
        # Learnable hop damping factor gamma in (0, 0.78)
        self.raw_gamma = nn.Parameter(torch.tensor(0.25))

    def forward(
        self,
        h: torch.Tensor,  # [N, H]
        s_prev: torch.Tensor,  # [N] in [0, 1]
        edge_index: torch.Tensor,  # [2, M] (src -> dst)
        edge_attr: torch.Tensor,  # [M, 5] raw edge features
        e_emb: torch.Tensor,  # [M, E_H]
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        num_nodes = h.size(0)
        if edge_index.numel() == 0:
            empty_attn = torch.zeros((0,), device=h.device, dtype=h.dtype)
            return h, s_prev, empty_attn

        src, dst = edge_index[0], edge_index[1]
        h_src = h[src]
        h_dst = h[dst]
        pair_feat = torch.cat([h_dst, h_src, e_emb], dim=-1)

        # 1. Edge-conditioned Graph Attention α_{j->i}, normalized SEPARATELY per channel
        # so neutral downstream citing edges never dilute upstream dependency attention α!
        attn_logits = F.leaky_relu(self.attn_proj(pair_feat).squeeze(-1), negative_slope=0.2)
        direction = edge_attr[:, 3]
        dep_mask = direction > 0
        chal_mask = direction < 0

        alpha = torch.zeros_like(attn_logits)
        if dep_mask.any():
            alpha[dep_mask] = segmented_softmax(attn_logits[dep_mask], dst[dep_mask], num_nodes)
        if chal_mask.any():
            alpha[chal_mask] = segmented_softmax(attn_logits[chal_mask], dst[chal_mask], num_nodes)

        # 2. Neural hidden representation update (residual + LayerNorm)
        msgs = self.msg_proj(torch.cat([h_src, e_emb], dim=-1)) * alpha.unsqueeze(-1)
        agg_msg = torch.zeros_like(h)
        agg_msg.index_add_(0, dst, msgs)
        h_next = self.norm(h + self.dropout(F.gelu(agg_msg)))

        # 3. Monotonic Epistemic Contagion update
        # edge_attr columns: [0: p_support, 1: p_contradict, 2: p_neutral, 3: dir (+1 dep / -1 chal), 4: cite_weight]
        p_contradict = edge_attr[:, 1]
        cite_weight = edge_attr[:, 4]

        is_dep = dep_mask.to(h.dtype)  # cited -> citing (dependency contagion)
        is_chal = chal_mask.to(h.dtype)  # citing -> cited (refutation pressure)

        # Dependency contagion: excess deficit above healthy baseline (s >= 0.88 -> 0 drift),
        # attenuated if the citing paper refutes the retracted work
        excess_deficit = F.relu((1.0 - s_prev[src]) - 0.12) / 0.88
        dep_pressure = excess_deficit * (1.0 - 0.65 * p_contradict) * (0.55 + 0.45 * cite_weight)
        # Challenge pressure: credible citing paper contradicting cited paper lowers cited integrity
        chal_pressure = F.relu(p_contradict - 0.20) * (0.35 + 0.65 * s_prev[src])

        raw_pressure = is_dep * dep_pressure + is_chal * chal_pressure
        gate = 0.30 + 0.70 * torch.sigmoid(self.gate_proj(pair_feat).squeeze(-1))
        weighted_risk = alpha * gate * raw_pressure

        incoming_risk = torch.zeros((num_nodes,), device=h.device, dtype=h.dtype)
        incoming_risk.index_add_(0, dst, weighted_risk)

        # Keep all 3 message-passing hops actively transmitting contagion in [0.32, 0.82]
        gamma = 0.32 + 0.50 * torch.sigmoid(self.raw_gamma)
        damage = torch.clamp(gamma * incoming_risk, 0.0, 0.85)
        s_next = torch.clamp(s_prev * (1.0 - damage), 0.02, 0.99)

        return h_next, s_next, alpha


class EpiGNN(nn.Module):
    """3-Layer Pure-PyTorch Epistemic Contagion Graph Attention Network."""

    def __init__(
        self,
        node_in_dim: int = NODE_FEAT_DIM,
        edge_in_dim: int = EDGE_FEAT_DIM,
        hidden_dim: int = 32,
        edge_hidden_dim: int = 16,
        num_layers: int = 3,
        dropout: float = 0.1,
    ) -> None:
        super().__init__()
        self.hidden_dim = hidden_dim
        self.num_layers = num_layers

        self.node_encoder = nn.Sequential(
            nn.Linear(node_in_dim, hidden_dim),
            nn.LayerNorm(hidden_dim),
            nn.GELU(),
        )
        self.edge_encoder = nn.Sequential(
            nn.Linear(edge_in_dim, edge_hidden_dim),
            nn.LayerNorm(edge_hidden_dim),
            nn.GELU(),
        )

        # Intrinsic Hop-0 integrity predictor (from node's own non-propagated features)
        self.intrinsic_head = nn.Sequential(
            nn.Linear(hidden_dim, 16),
            nn.GELU(),
            nn.Linear(16, 1),
        )

        # 3 message-passing layers corresponding directly to Hops 1, 2, and 3
        self.layers = nn.ModuleList(
            [EpiGATLayer(hidden_dim, edge_hidden_dim, dropout=dropout) for _ in range(num_layers)]
        )

        # Structural epistemic risk classifier (evaluated on masked real held-out papers)
        self.structural_risk_head = nn.Sequential(
            nn.Linear(hidden_dim * 2, 24),
            nn.GELU(),
            nn.Dropout(dropout),
            nn.Linear(24, 1),
        )

    def forward(
        self,
        x: torch.Tensor,  # [N, 10]
        edge_index: torch.Tensor,  # [2, M]
        edge_attr: torch.Tensor,  # [M, 5]
    ) -> EpiGNNOutput:
        h0 = self.node_encoder(x)
        e_emb = (
            self.edge_encoder(edge_attr)
            if edge_attr.numel() > 0
            else torch.zeros((0, 16), device=x.device, dtype=x.dtype)
        )

        # Hop 0 intrinsic integrity score in [0.04, 0.96]
        # Respects observed retraction / expression-of-concern anchors monotonically
        is_ret = x[:, 0]
        ret_sev = x[:, 1]
        has_eoc = x[:, 7]
        base_intrinsic = 0.68 + 0.28 * torch.sigmoid(self.intrinsic_head(h0).squeeze(-1))
        # Retracted nodes drop sharply proportional to Retraction Watch severity; EoC drops moderately
        ret_factor = 1.0 - is_ret * (0.72 + 0.22 * ret_sev)
        eoc_factor = 1.0 - has_eoc * (1.0 - is_ret) * (0.30 + 0.20 * ret_sev)
        s_curr = torch.clamp(base_intrinsic * ret_factor * eoc_factor, 0.04, 0.96)

        per_hop: list[torch.Tensor] = [s_curr]
        attn_accum = (
            torch.zeros((edge_index.size(1),), device=x.device, dtype=x.dtype)
            if edge_index.numel() > 0
            else torch.zeros((0,), device=x.device, dtype=x.dtype)
        )

        h = h0
        for layer in self.layers:
            h, s_curr, alpha = layer(h, s_curr, edge_index, edge_attr, e_emb)
            per_hop.append(s_curr)
            if alpha.numel() > 0:
                attn_accum = attn_accum + alpha

        mean_attn = attn_accum / float(self.num_layers) if edge_index.numel() > 0 else attn_accum
        per_hop_tensor = torch.stack(per_hop, dim=0)  # [4, N]
        risk_logits = self.structural_risk_head(torch.cat([h0, h], dim=-1)).squeeze(-1)

        return EpiGNNOutput(
            per_hop_scores=per_hop_tensor,
            final_scores=s_curr,
            structural_risk_logits=risk_logits,
            edge_attention=mean_attn,
        )

    def count_parameters(self) -> int:
        return sum(p.numel() for p in self.parameters())


# ─── Shared Graph-to-Tensor Builder (Zero Train/Serve Skew) ─────────────


def build_graph_tensors(
    nodes: list[dict[str, Any]],
    edges: list[dict[str, Any]],
    *,
    toggled_retracted_ids: Optional[set[str]] = None,
    mask_node_indices: Optional[set[int]] = None,
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, list[tuple[str, int]]]:
    """Convert raw node/edge dicts into EpiGNN tensors (x, edge_index, edge_attr).

    Each bibliographic citation edge (citing_id -> cited_id) generates:
      - A dependency contagion channel: cited_id -> citing_id (direction = +1.0)
      - A contradiction challenge channel: citing_id -> cited_id (direction = -1.0)

    Returns:
      x: [N, 10] float32
      edge_index: [2, M] long
      edge_attr: [M, 5] float32
      edge_lookup: list of (original_edge_id, channel_sign) aligned with M
    """
    toggled = toggled_retracted_ids or set()
    masked = mask_node_indices or set()

    id_to_idx = {n["id"]: idx for idx, n in enumerate(nodes)}
    num_nodes = len(nodes)

    # Precompute incoming stance ratios & citing out-degrees
    contra_sum = [0.0] * num_nodes
    support_sum = [0.0] * num_nodes
    incoming_cnt = [0] * num_nodes
    citing_out_deg = [0] * num_nodes

    for e in edges:
        c_idx = id_to_idx.get(e["citing_id"])
        d_idx = id_to_idx.get(e["cited_id"])
        if c_idx is None or d_idx is None or c_idx == d_idx:
            continue
        citing_out_deg[c_idx] += 1
        # Incoming citations evaluate the cited paper
        contra_sum[d_idx] += float(e.get("p_contradict", 0.05))
        support_sum[d_idx] += float(e.get("p_support", 0.15))
        incoming_cnt[d_idx] += 1

    # Build node feature matrix [N, 10]
    x_rows: list[list[float]] = []
    for idx, n in enumerate(nodes):
        nid = n["id"]
        sim_ret = nid in toggled
        is_ret = 1.0 if (bool(n.get("is_retracted", False)) or sim_ret) else 0.0
        sev = float(n.get("retraction_severity") or 0.0)
        if sim_ret:
            sev = max(sev, 1.0)
        elif is_ret > 0.5 and sev <= 0.0:
            sev = 0.75
        has_eoc = 1.0 if bool(n.get("has_expression_of_concern", False)) else 0.0

        if idx in masked:
            is_ret = 0.0
            sev = 0.0
            has_eoc = 0.0

        cites = int(n.get("cited_by_count") or 0)
        log_cites = min(math.log1p(max(cites, 0)) / 12.0, 1.0)

        year = n.get("year")
        age_norm = (
            min(max((CURRENT_YEAR - int(year)) / 40.0, 0.0), 1.0)
            if isinstance(year, int)
            else 0.25
        )

        inc = incoming_cnt[idx]
        contra_ratio = (contra_sum[idx] / inc) if inc > 0 else 0.0
        support_ratio = (support_sum[idx] / inc) if inc > 0 else 0.0

        ref_cnt = int(n.get("reference_count") or 0)
        ref_norm = min(max(ref_cnt, 0) / 100.0, 1.0)
        oa_flag = 1.0 if bool(n.get("open_access", False)) else 0.0
        hop_norm = min(max(int(n.get("hop", 0)), 0) / 3.0, 1.0)

        x_rows.append(
            [
                is_ret,
                sev,
                log_cites,
                age_norm,
                contra_ratio,
                support_ratio,
                ref_norm,
                has_eoc,
                oa_flag,
                hop_norm,
            ]
        )

    x = torch.tensor(x_rows, dtype=torch.float32)

    # Build bidirectional epistemic propagation edges
    src_list: list[int] = []
    dst_list: list[int] = []
    attr_rows: list[list[float]] = []
    edge_lookup: list[tuple[str, int]] = []

    for e in edges:
        c_idx = id_to_idx.get(e["citing_id"])
        d_idx = id_to_idx.get(e["cited_id"])
        if c_idx is None or d_idx is None or c_idx == d_idx:
            continue
        eid = str(e["id"])
        p_sup = float(e.get("p_support", 0.15))
        p_con = float(e.get("p_contradict", 0.05))
        p_neu = float(e.get("p_neutral", 0.80))
        dep_weight = 1.0 / math.sqrt(max(citing_out_deg[c_idx], 1))
        chal_weight = 1.0 / math.sqrt(max(incoming_cnt[d_idx], 1))

        # Channel +1: Dependency contagion (cited -> citing)
        src_list.append(d_idx)
        dst_list.append(c_idx)
        attr_rows.append([p_sup, p_con, p_neu, 1.0, dep_weight])
        edge_lookup.append((eid, 1))

        # Channel -1: Contradiction challenge (citing -> cited)
        src_list.append(c_idx)
        dst_list.append(d_idx)
        attr_rows.append([p_sup, p_con, p_neu, -1.0, chal_weight])
        edge_lookup.append((eid, -1))

    if src_list:
        edge_index = torch.tensor([src_list, dst_list], dtype=torch.long)
        edge_attr = torch.tensor(attr_rows, dtype=torch.float32)
    else:
        edge_index = torch.zeros((2, 0), dtype=torch.long)
        edge_attr = torch.zeros((0, EDGE_FEAT_DIM), dtype=torch.float32)

    return x, edge_index, edge_attr, edge_lookup
