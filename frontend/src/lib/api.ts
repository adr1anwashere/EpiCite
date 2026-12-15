/**
 * Typed REST + SSE client and Markdown export utilities for EpiCite.
 */

import { TIER_LABEL } from "./tier";
import type {
  AuditResponse,
  GraphPayload,
  HealthResponse,
  ModelCardResponse,
  SSEStageEvent,
  ShowcaseSummary,
  SimulationResponse,
} from "./types";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "");

function saveAuditToSession(audit: AuditResponse): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(`epicite-audit-${audit.audit_id}`, JSON.stringify(audit));
  } catch {
    // Ignore storage quota / private mode errors.
  }
}

function loadAuditFromSession(auditId: string): AuditResponse | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(`epicite-audit-${auditId}`);
    return raw ? (JSON.parse(raw) as AuditResponse) : null;
  } catch {
    return null;
  }
}

async function handleJson<T>(resp: Response): Promise<T> {
  if (!resp.ok) {
    let detail = `Request failed (${resp.status})`;
    try {
      const data = (await resp.json()) as { detail?: string };
      if (data.detail) detail = data.detail;
    } catch {
      // Ignore non-JSON error bodies.
    }
    throw new Error(detail);
  }
  return (await resp.json()) as T;
}

export async function pingHealth(): Promise<HealthResponse | null> {
  try {
    const resp = await fetch(`${API_BASE}/api/health`, { cache: "no-store" });
    if (!resp.ok) return null;
    return (await resp.json()) as HealthResponse;
  } catch {
    return null;
  }
}

export async function fetchShowcases(): Promise<ShowcaseSummary[]> {
  const resp = await fetch(`${API_BASE}/api/showcase`, { cache: "no-store" });
  return handleJson<ShowcaseSummary[]>(resp);
}

export async function fetchAudit(auditId: string): Promise<AuditResponse> {
  const resp = await fetch(
    `${API_BASE}/api/audit/${encodeURIComponent(auditId)}`,
    { cache: "no-store" },
  );
  if (resp.ok) {
    return (await resp.json()) as AuditResponse;
  }
  const cached = loadAuditFromSession(auditId);
  if (cached) return cached;
  return handleJson<AuditResponse>(resp);
}

export async function fetchModelCard(): Promise<ModelCardResponse> {
  const resp = await fetch(`${API_BASE}/api/model-card`, { cache: "no-store" });
  return handleJson<ModelCardResponse>(resp);
}

export async function fetchSampleBib(): Promise<string> {
  const resp = await fetch(`${API_BASE}/api/audit/sample-bib`, {
    cache: "no-store",
  });
  if (!resp.ok) {
    throw new Error(`Could not fetch sample bibliography (${resp.status})`);
  }
  return resp.text();
}

export async function streamPaperAudit(
  query: string,
  maxHops: number,
  onEvent: (event: SSEStageEvent) => void,
  signal?: AbortSignal,
): Promise<AuditResponse> {
  const resp = await fetch(`${API_BASE}/api/audit/paper/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, max_hops: maxHops, max_nodes: 36 }),
    signal,
  });

  if (!resp.ok || !resp.body) {
    let detail = `Audit stream failed (${resp.status})`;
    try {
      const errData = (await resp.json()) as { detail?: string };
      if (errData.detail) detail = errData.detail;
    } catch {
      // Ignore parse failure.
    }
    throw new Error(detail);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalAudit: AuditResponse | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() ?? "";

    for (const chunk of chunks) {
      const dataLine = chunk
        .split("\n")
        .find((line) => line.startsWith("data: "));
      if (!dataLine) continue;
      const evt = JSON.parse(dataLine.slice(6)) as SSEStageEvent;
      onEvent(evt);
      if (evt.stage === "error") {
        throw new Error(evt.detail || evt.message);
      }
      if (evt.stage === "complete" && evt.audit) {
        finalAudit = evt.audit;
      }
    }
  }

  if (!finalAudit) {
    throw new Error("Audit stream ended before returning a completed report.");
  }
  saveAuditToSession(finalAudit);
  return finalAudit;
}

export async function uploadBibliographyFile(file: File): Promise<AuditResponse> {
  const form = new FormData();
  form.append("file", file);
  const resp = await fetch(`${API_BASE}/api/audit/upload`, {
    method: "POST",
    body: form,
  });
  const audit = await handleJson<AuditResponse>(resp);
  saveAuditToSession(audit);
  return audit;
}

export async function runWhatIfSimulation(params: {
  auditId?: string;
  graphPayload?: GraphPayload;
  toggledRetractedIds: string[];
}): Promise<SimulationResponse> {
  const resp = await fetch(`${API_BASE}/api/simulate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      audit_id: params.auditId ?? null,
      graph_payload: params.graphPayload ?? null,
      toggled_retracted_ids: params.toggledRetractedIds,
    }),
  });
  return handleJson<SimulationResponse>(resp);
}

export function buildAuditMarkdown(audit: AuditResponse): string {
  const lines: string[] = [
    `# EpiCite Forensic Audit Report`,
    ``,
    `**Paper:** ${audit.root_title}`,
    audit.root_doi ? `**DOI:** \`${audit.root_doi}\`` : `**Mode:** Bibliography Audit`,
    `**Epistemic Integrity Score:** \`${Math.round(audit.integrity_score)} / 100\` (${TIER_LABEL[audit.tier]})`,
    `**Graph Scope:** ${audit.stats.node_count} papers · ${audit.stats.edge_count} edges · ${audit.stats.max_hops} hops`,
    `**Signals:** ${audit.stats.retracted_ancestors} retracted papers · ${audit.stats.contradicting_edges} contradicting edges`,
    `**Brief Generator:** \`${audit.brief.generator}\` (grounded in ${audit.brief.grounded_node_count} verified nodes)`,
    ``,
    `---`,
    ``,
    `## Executive Verdict`,
    ``,
    audit.brief.verdict,
    ``,
    `## Critical Contagion Paths`,
    ``,
    ...audit.brief.critical_paths.map((item) => `- ${item}`),
    ``,
    `## Contradiction & Replication Signals`,
    ``,
    ...audit.brief.contradiction_signals.map((item) => `- ${item}`),
    ``,
    `## Recommendation for Researchers`,
    ``,
    audit.brief.recommendation,
    ``,
    `---`,
    ``,
    `## Audited Citation Graph Nodes`,
    ``,
    `| Paper | Hop | Integrity | Tier | Status | DOI |`,
    `| :--- | :---: | :---: | :--- | :--- | :--- |`,
    ...audit.graph.nodes
      .slice()
      .sort((a, b) => a.hop - b.hop || a.integrity_score - b.integrity_score)
      .map((n) => {
        const status = n.is_retracted
          ? `Retracted${n.retraction_date ? ` (${n.retraction_date})` : ""}`
          : n.has_expression_of_concern
            ? "Expression of concern"
            : "Published";
        const doiCell = n.doi ? `\`${n.doi}\`` : "—";
        const cleanTitle = n.title.replace(/\|/g, " ");
        return `| ${n.short_label} — ${cleanTitle} | ${n.hop} | ${Math.round(n.integrity_score)} | ${TIER_LABEL[n.tier]} | ${status} | ${doiCell} |`;
      }),
    ``,
  ];
  return lines.join("\n");
}

export function downloadAuditMarkdown(audit: AuditResponse): void {
  const md = buildAuditMarkdown(audit);
  const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const slug = audit.showcase_slug || audit.audit_id;
  link.href = url;
  link.download = `epicite-audit-${slug}.md`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
