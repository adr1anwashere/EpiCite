"""Shared Pydantic data contracts for EpiCite (1:1 mirrored in frontend/src/lib/types.ts)."""

from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field, field_validator


# ─── Canonical Enums & Tier Helpers (aligned with ui.md §2.2) ───────────

Tier = Literal["comp", "cont", "watch", "ver"]
RiskTierLabel = Literal["Compromised", "Contested", "Watchlist", "Verified"]
StanceLabel = Literal["supports", "contradicts", "neutral"]
StanceSource = Literal["abstract_nli", "context_nli", "metadata_fallback"]
AuditMode = Literal["paper", "bibliography"]
NodeRole = Literal["root", "draft", "upstream", "downstream"]
EdgeDirection = Literal["depends_on", "cited_by"]
BriefGenerator = Literal["gemini-2.5-flash", "deterministic_fallback"]
SSEStageName = Literal[
    "crawling",
    "retraction_check",
    "nli_scoring",
    "gnn_propagation",
    "forensic_brief",
    "complete",
    "error",
]

TIER_TO_LABEL: dict[Tier, RiskTierLabel] = {
    "comp": "Compromised",
    "cont": "Contested",
    "watch": "Watchlist",
    "ver": "Verified",
}


def tier_of(score: float) -> Tier:
    """Derive canonical integrity tier from a 0–100 integrity score (ui.md §2.2)."""
    if score < 25:
        return "comp"
    if score < 50:
        return "cont"
    if score < 75:
        return "watch"
    return "ver"


def tier_label_of(score: float) -> RiskTierLabel:
    return TIER_TO_LABEL[tier_of(score)]


# ─── Graph Entities ──────────────────────────────────────────────────────


class UpstreamContributor(BaseModel):
    """Top upstream risk contributor ranked by EpiGNN attention weight α."""

    node_id: str
    label: str
    doi: Optional[str] = None
    is_retracted: bool = False
    is_simulated_retracted: bool = False
    attention: float = Field(ge=0.0, le=1.0)


class PaperNode(BaseModel):
    """Single paper node in the citation contagion graph."""

    id: str
    doi: Optional[str] = None
    title: str
    short_label: str
    authors: list[str] = Field(default_factory=list)
    year: Optional[int] = None
    venue: Optional[str] = None
    abstract: Optional[str] = None
    cited_by_count: int = 0
    reference_count: int = 0
    hop: int = Field(ge=0, le=3)
    role: NodeRole = "downstream"

    # Retraction & concern metadata
    is_retracted: bool = False
    has_expression_of_concern: bool = False
    retraction_reason: Optional[str] = None
    retraction_date: Optional[str] = None
    retraction_severity: float = Field(default=0.0, ge=0.0, le=1.0)
    open_access: bool = False

    # EpiGNN outputs (0–100 scale)
    integrity_score: float = Field(ge=0.0, le=100.0)
    tier: Tier
    # Length 4: [hop_0_own, hop_1, hop_2, hop_3_final]
    per_hop_scores: list[float] = Field(min_length=4, max_length=4)
    contagion_exposure: float = 0.0
    top_upstream_risks: list[UpstreamContributor] = Field(default_factory=list)

    # What-If simulator overlay
    is_simulated_retracted: bool = False
    score_delta: Optional[float] = None


class CitationEdge(BaseModel):
    """Directed citation edge enriched with PyTorch NLI stance and EpiGNN attention."""

    id: str
    # Layout flow (left-to-right across hop columns)
    source: str
    target: str
    # Explicit bibliographic roles
    citing_id: str
    cited_id: str
    direction: EdgeDirection

    # Stage 1 PyTorch NLI outputs
    p_support: float = Field(ge=0.0, le=1.0)
    p_contradict: float = Field(ge=0.0, le=1.0)
    p_neutral: float = Field(ge=0.0, le=1.0)
    stance_label: StanceLabel
    stance_source: StanceSource
    evidence_snippet: Optional[str] = None

    # Stage 2 EpiGNN attention weight α
    attention_weight: float = Field(default=0.0, ge=0.0, le=1.0)
    is_top_attention: bool = False


class GraphPayload(BaseModel):
    nodes: list[PaperNode]
    edges: list[CitationEdge]


# ─── Forensic Brief & Audit Responses ───────────────────────────────────


class ForensicBrief(BaseModel):
    """Strictly grounded plain-English audit report referencing graph DOIs."""

    verdict: str
    critical_paths: list[str] = Field(default_factory=list)
    contradiction_signals: list[str] = Field(default_factory=list)
    recommendation: str
    cited_dois: list[str] = Field(default_factory=list)
    grounded_node_count: int = 0
    generator: BriefGenerator = "deterministic_fallback"


class AuditStats(BaseModel):
    node_count: int
    edge_count: int
    max_hops: int
    retracted_ancestors: int
    contradicting_edges: int
    resolved_refs: Optional[int] = None
    extracted_refs: Optional[int] = None


class AuditResponse(BaseModel):
    audit_id: str
    mode: AuditMode
    root_node_id: str
    root_title: str
    root_doi: Optional[str] = None
    integrity_score: float = Field(ge=0.0, le=100.0)
    tier: Tier
    risk_tier_label: RiskTierLabel
    cached: bool = False
    is_showcase: bool = False
    showcase_slug: Optional[str] = None
    stats: AuditStats
    graph: GraphPayload
    brief: ForensicBrief
    created_at: str


class ShowcaseSummary(BaseModel):
    """Lightweight card payload for the 4 famous showcase controversies on `/`."""

    audit_id: str
    slug: str
    title: str
    subtitle: str
    year: Optional[int] = None
    status_label: str
    integrity_score: float = Field(ge=0.0, le=100.0)
    tier: Tier
    risk_tier_label: RiskTierLabel
    node_count: int
    retracted_ancestors: int
    contradicting_edges: int


# ─── Requests & What-If Simulation ───────────────────────────────────────


class AuditPaperRequest(BaseModel):
    query: str = Field(min_length=2, max_length=500)
    max_hops: int = Field(default=3, ge=1, le=3)
    max_nodes: int = Field(default=45, ge=5, le=60)

    @field_validator("query")
    @classmethod
    def strip_query(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Query must contain at least 2 non-whitespace characters.")
        return cleaned


class SimulationRequest(BaseModel):
    """Stateless-capable What-If Retraction Simulation request."""

    audit_id: Optional[str] = None
    graph_payload: Optional[GraphPayload] = None
    toggled_retracted_ids: list[str] = Field(default_factory=list)


class SimulatedNodeUpdate(BaseModel):
    node_id: str
    integrity_score: float = Field(ge=0.0, le=100.0)
    tier: Tier
    per_hop_scores: list[float] = Field(min_length=4, max_length=4)
    score_delta: float
    is_simulated_retracted: bool
    top_upstream_risks: list[UpstreamContributor] = Field(default_factory=list)


class SimulationResponse(BaseModel):
    audit_id: Optional[str] = None
    toggled_retracted_ids: list[str]
    root_integrity_score: float = Field(ge=0.0, le=100.0)
    root_tier: Tier
    affected_count_over_25: int
    affected_count_total: int
    average_drop: float
    inference_ms: float
    node_updates: list[SimulatedNodeUpdate]
    edge_attention_updates: dict[str, float] = Field(default_factory=dict)


# ─── Model Card, Health & SSE Streaming ──────────────────────────────────


class AblationRow(BaseModel):
    model_name: str
    roc_auc: float
    f1: float
    mae: float
    monotonicity_rate: float
    inference_ms: float
    is_winner: bool = False


class ModelCardMetrics(BaseModel):
    roc_auc: float
    f1: float
    mae: float
    monotonicity_rate: float
    cpu_inference_ms: float


class ModelCardResponse(BaseModel):
    model_name: str
    architecture: str
    parameters_count: int
    training_graphs: int
    validation_graphs: int
    dataset_sources: list[str]
    metrics: ModelCardMetrics
    ablation_table: list[AblationRow]
    device_inference: str = "cpu"


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    version: str
    pytorch_version: str
    device: str
    nli_loaded: bool
    epignn_loaded: bool
    retraction_watch_count: int
    showcases_loaded: int


class SSEStageEvent(BaseModel):
    stage: SSEStageName
    step: int
    total_steps: int = 4
    message: str
    detail: Optional[str] = None
    audit: Optional[AuditResponse] = None
