/**
 * Shared TypeScript API contracts for EpiCite.
 * Strictly 1:1 mirrored with backend/app/schemas.py.
 */

import type { RiskTierLabel, Tier } from "./tier";

export type { RiskTierLabel, Tier };

export type StanceLabel = "supports" | "contradicts" | "neutral";
export type StanceSource = "abstract_nli" | "context_nli" | "metadata_fallback";
export type AuditMode = "paper" | "bibliography";
export type NodeRole = "root" | "draft" | "upstream" | "downstream";
export type EdgeDirection = "depends_on" | "cited_by";
export type BriefGenerator = "gemini-2.5-flash" | "deterministic_fallback";
export type SSEStageName =
  | "crawling"
  | "retraction_check"
  | "nli_scoring"
  | "gnn_propagation"
  | "forensic_brief"
  | "complete"
  | "error";

export interface UpstreamContributor {
  node_id: string;
  label: string;
  doi: string | null;
  is_retracted: boolean;
  is_simulated_retracted: boolean;
  attention: number;
}

export interface PaperNode {
  id: string;
  doi: string | null;
  title: string;
  short_label: string;
  authors: string[];
  year: number | null;
  venue: string | null;
  abstract: string | null;
  cited_by_count: number;
  reference_count: number;
  hop: number;
  role: NodeRole;

  is_retracted: boolean;
  has_expression_of_concern: boolean;
  retraction_reason: string | null;
  retraction_date: string | null;
  retraction_severity: number;
  open_access: boolean;

  integrity_score: number;
  tier: Tier;
  /** Length 4: [hop_0_own, hop_1, hop_2, hop_3_final] */
  per_hop_scores: [number, number, number, number];
  contagion_exposure: number;
  top_upstream_risks: UpstreamContributor[];

  is_simulated_retracted: boolean;
  score_delta: number | null;
}

export interface CitationEdge {
  id: string;
  source: string;
  target: string;
  citing_id: string;
  cited_id: string;
  direction: EdgeDirection;

  p_support: number;
  p_contradict: number;
  p_neutral: number;
  stance_label: StanceLabel;
  stance_source: StanceSource;
  evidence_snippet: string | null;

  attention_weight: number;
  is_top_attention: boolean;
}

export interface GraphPayload {
  nodes: PaperNode[];
  edges: CitationEdge[];
}

export interface ForensicBrief {
  verdict: string;
  critical_paths: string[];
  contradiction_signals: string[];
  recommendation: string;
  cited_dois: string[];
  grounded_node_count: number;
  generator: BriefGenerator;
}

export interface AuditStats {
  node_count: number;
  edge_count: number;
  max_hops: number;
  retracted_ancestors: number;
  contradicting_edges: number;
  resolved_refs: number | null;
  extracted_refs: number | null;
}

export interface AuditResponse {
  audit_id: string;
  mode: AuditMode;
  root_node_id: string;
  root_title: string;
  root_doi: string | null;
  integrity_score: number;
  tier: Tier;
  risk_tier_label: RiskTierLabel;
  cached: boolean;
  is_showcase: boolean;
  showcase_slug: string | null;
  stats: AuditStats;
  graph: GraphPayload;
  brief: ForensicBrief;
  created_at: string;
}

export interface ShowcaseSummary {
  audit_id: string;
  slug: string;
  title: string;
  subtitle: string;
  year: number | null;
  status_label: string;
  integrity_score: number;
  tier: Tier;
  risk_tier_label: RiskTierLabel;
  node_count: number;
  retracted_ancestors: number;
  contradicting_edges: number;
}

export interface AuditPaperRequest {
  query: string;
  max_hops?: number;
  max_nodes?: number;
}

export interface SimulationRequest {
  audit_id?: string | null;
  graph_payload?: GraphPayload | null;
  toggled_retracted_ids: string[];
}

export interface SimulatedNodeUpdate {
  node_id: string;
  integrity_score: number;
  tier: Tier;
  per_hop_scores: [number, number, number, number];
  score_delta: number;
  is_simulated_retracted: boolean;
  top_upstream_risks: UpstreamContributor[];
}

export interface SimulationResponse {
  audit_id: string | null;
  toggled_retracted_ids: string[];
  root_integrity_score: number;
  root_tier: Tier;
  affected_count_over_25: number;
  affected_count_total: number;
  average_drop: number;
  inference_ms: number;
  node_updates: SimulatedNodeUpdate[];
  edge_attention_updates: Record<string, number>;
}

export interface AblationRow {
  model_name: string;
  roc_auc: number;
  f1: number;
  mae: number;
  monotonicity_rate: number;
  inference_ms: number;
  is_winner: boolean;
}

export interface ModelCardMetrics {
  roc_auc: number;
  f1: number;
  mae: number;
  monotonicity_rate: number;
  cpu_inference_ms: number;
}

export interface ModelCardResponse {
  model_name: string;
  architecture: string;
  parameters_count: number;
  training_graphs: number;
  validation_graphs: number;
  dataset_sources: string[];
  metrics: ModelCardMetrics;
  ablation_table: AblationRow[];
  device_inference: string;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  version: string;
  pytorch_version: string;
  device: string;
  nli_loaded: boolean;
  epignn_loaded: boolean;
  retraction_watch_count: number;
  showcases_loaded: number;
}

export interface SSEStageEvent {
  stage: SSEStageName;
  step: number;
  total_steps: number;
  message: string;
  detail: string | null;
  audit: AuditResponse | null;
}
