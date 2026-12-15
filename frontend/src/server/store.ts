import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

import { TIER_LABEL, tierOf } from "@/lib/tier";
import type {
  AuditResponse,
  ModelCardResponse,
  ShowcaseSummary,
} from "@/lib/types";

import evalReportJson from "./data/eval_report.json";
import showcasesJson from "./data/showcases.json";

export interface RetractionRecord {
  doi: string;
  reason: string;
  severity: number;
  retractionDate: string | null;
  hasExpressionOfConcern: boolean;
  isRetracted: boolean;
}

interface CompressedRW {
  reasons: string[];
  entries: Record<string, [number, number, string, number]>;
}

const SHOWCASE_DISPLAY_META: Record<
  string,
  { title: string; subtitle: string; status_label: string }
> = {
  "lesne-2006": {
    title: "Lesné et al. 2006 · Aβ*56",
    subtitle: "Alzheimer's amyloid-beta oligomer study · Retracted 2024",
    status_label: "Retracted 2024",
  },
  "lk-99-2023": {
    title: "LK-99 Superconductor · 2023",
    subtitle: "Room-temperature claim challenged by failed replications",
    status_label: "Failed Replications",
  },
  "wakefield-1998": {
    title: "Wakefield et al. 1998 · Lancet",
    subtitle: "Retracted MMR study with long-tail citation persistence",
    status_label: "Retracted 2010",
  },
  "attention-2017": {
    title: "Attention Is All You Need · 2017",
    subtitle: "Vaswani et al. Transformer landmark · Healthy control",
    status_label: "Healthy Control",
  },
};

const SHOWCASE_ORDER = [
  "lesne-2006",
  "lk-99-2023",
  "wakefield-1998",
  "attention-2017",
];

const DOI_PREFIX_RE = /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i;

export function normalizeDoi(raw?: string | null): string | null {
  if (!raw) return null;
  let cleaned = raw.trim().replace(DOI_PREFIX_RE, "").trim().replace(/[.,;]+$/, "");
  while (cleaned.endsWith(")")) {
    const opens = (cleaned.match(/\(/g) || []).length;
    const closes = (cleaned.match(/\)/g) || []).length;
    if (closes > opens) {
      cleaned = cleaned.slice(0, -1).replace(/[.,;]+$/, "");
    } else {
      break;
    }
  }
  if (!cleaned || ["unavailable", "none", "n/a", "null", "0"].includes(cleaned.toLowerCase())) {
    return null;
  }
  if (!cleaned.startsWith("10.")) return null;
  return cleaned.toLowerCase();
}

// Warm-instance caches
const liveAuditsCache = new Map<string, AuditResponse>();
let rwIndexCache: CompressedRW | null = null;
let sampleBibCache: string | null = null;

export function getRetractionWatchIndex(): CompressedRW {
  if (rwIndexCache) return rwIndexCache;
  const gzPath = path.join(
    process.cwd(),
    "src",
    "server",
    "data",
    "retraction_watch.json.gz",
  );
  const rawGz = fs.readFileSync(gzPath);
  const inflated = zlib.gunzipSync(rawGz).toString("utf-8");
  rwIndexCache = JSON.parse(inflated) as CompressedRW;
  return rwIndexCache;
}

export function getRetractionWatchCount(): number {
  try {
    return Object.keys(getRetractionWatchIndex().entries).length;
  } catch {
    return 0;
  }
}

export function lookupRetractionByDoi(doi?: string | null): RetractionRecord | null {
  const norm = normalizeDoi(doi);
  if (!norm) return null;
  const idx = getRetractionWatchIndex();
  const entry = idx.entries[norm];
  if (!entry) return null;
  const [reasonIdx, severity, retractionDate, isEoc] = entry;
  return {
    doi: norm,
    reason: idx.reasons[reasonIdx] || "Retracted",
    severity,
    retractionDate: retractionDate || null,
    hasExpressionOfConcern: isEoc === 1,
    isRetracted: isEoc !== 1,
  };
}

export function getAllShowcases(): AuditResponse[] {
  return showcasesJson as unknown as AuditResponse[];
}

export function listShowcaseSummaries(): ShowcaseSummary[] {
  const bySlug = new Map<string, ShowcaseSummary>();
  for (const a of getAllShowcases()) {
    const slug = a.showcase_slug || a.audit_id;
    const meta = SHOWCASE_DISPLAY_META[slug];
    const rootNode =
      a.graph.nodes.find((n) => n.id === a.root_node_id) ?? a.graph.nodes[0];
    const tier = tierOf(a.integrity_score);
    bySlug.set(slug, {
      audit_id: a.audit_id,
      slug,
      title: meta?.title ?? a.root_title,
      subtitle: meta?.subtitle ?? (a.root_doi || ""),
      year: rootNode?.year ?? null,
      status_label: meta?.status_label ?? TIER_LABEL[tier],
      integrity_score: a.integrity_score,
      tier,
      risk_tier_label: TIER_LABEL[tier],
      node_count: a.stats.node_count,
      retracted_ancestors: a.stats.retracted_ancestors,
      contradicting_edges: a.stats.contradicting_edges,
    });
  }
  const ordered: ShowcaseSummary[] = [];
  for (const slug of SHOWCASE_ORDER) {
    const item = bySlug.get(slug);
    if (item) ordered.push(item);
  }
  return ordered;
}

export function getModelCardData(): ModelCardResponse {
  return evalReportJson as unknown as ModelCardResponse;
}

export function getSampleBibText(): string {
  if (sampleBibCache !== null) return sampleBibCache;
  const p = path.join(
    process.cwd(),
    "src",
    "server",
    "data",
    "sample_bibliography.bib",
  );
  sampleBibCache = fs.readFileSync(p, "utf-8");
  return sampleBibCache;
}

export function saveLiveAudit(audit: AuditResponse): void {
  if (liveAuditsCache.size > 60) {
    const firstKey = liveAuditsCache.keys().next().value;
    if (firstKey) liveAuditsCache.delete(firstKey);
  }
  liveAuditsCache.set(audit.audit_id, audit);
}

export function loadAuditById(auditId: string): AuditResponse | null {
  const showcase = getAllShowcases().find(
    (s) => s.audit_id === auditId || s.showcase_slug === auditId,
  );
  if (showcase) return showcase;
  return liveAuditsCache.get(auditId) ?? null;
}
