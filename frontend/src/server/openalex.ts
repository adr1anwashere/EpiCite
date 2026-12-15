/**
 * Serverless Risk-Aware OpenAlex & CrossRef batch citation crawler.
 */

import { lookupRetractionByDoi, normalizeDoi } from "./store";

const OPENALEX_BASE = "https://api.openalex.org";
const CROSSREF_BASE = "https://api.crossref.org";
const OPENALEX_SELECT =
  "id,doi,title,publication_year,primary_location,authorships,abstract_inverted_index,is_retracted,cited_by_count,referenced_works,open_access";

const DOI_EXTRACT_RE = /(10\.\d{4,9}\/[^\s"'<>\]]+)/i;
const ARXIV_EXTRACT_RE = /(?:arxiv\.org\/(?:abs|pdf)\/|arxiv:\s*)?(\d{4}\.\d{4,5})(?:v\d+)?/i;
const OPENALEX_ID_RE = /^(?:https?:\/\/openalex\.org\/)?(W\d+)$/i;

export interface CrawledNode {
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
  role: "root" | "draft" | "upstream" | "downstream";
  is_retracted: boolean;
  has_expression_of_concern: boolean;
  retraction_reason: string | null;
  retraction_date: string | null;
  retraction_severity: number;
  open_access: boolean;
  referenced_works: string[];
}

export interface CrawledEdge {
  id: string;
  source: string;
  target: string;
  citing_id: string;
  cited_id: string;
  direction: "depends_on" | "cited_by";
}

export interface CrawledGraph {
  root_id: string;
  mode: "paper" | "bibliography";
  nodes: Map<string, CrawledNode>;
  edges: CrawledEdge[];
  resolved_refs: number | null;
  extracted_refs: number | null;
}

interface NormalizedWork {
  openalex_id: string;
  doi: string | null;
  title: string;
  year: number | null;
  venue: string | null;
  authors: string[];
  abstract: string | null;
  is_retracted: boolean;
  cited_by_count: number;
  reference_count: number;
  open_access: boolean;
  referenced_works: string[];
}

function normalizeOpenAlexId(raw: string): string {
  const val = raw.trim();
  const idx = val.lastIndexOf("/");
  return (idx >= 0 ? val.slice(idx + 1) : val).toUpperCase();
}

function reconstructAbstract(
  inv: Record<string, number[]> | null | undefined,
  maxChars = 1600,
): string | null {
  if (!inv || typeof inv !== "object") return null;
  let maxPos = -1;
  for (const positions of Object.values(inv)) {
    for (const p of positions) {
      if (p > maxPos) maxPos = p;
    }
  }
  if (maxPos < 0) return null;
  const capped = Math.min(maxPos + 1, 1800);
  const words = new Array<string>(capped).fill("");
  for (const [token, positions] of Object.entries(inv)) {
    for (const p of positions) {
      if (p >= 0 && p < capped) words[p] = token;
    }
  }
  let text = words.filter(Boolean).join(" ").trim();
  if (!text) return null;
  if (text.length > maxChars) {
    text = text.slice(0, maxChars).replace(/\s+\S*$/, "") + "…";
  }
  return text;
}

function makeShortLabel(authors: string[], year: number | null, title: string): string {
  const yr = year ? String(year) : "n.d.";
  if (authors.length > 0) {
    const first = authors[0].trim();
    const rawSurname = first.includes(",")
      ? first.split(",", 1)[0].trim()
      : first.split(/\s+/).slice(-1)[0] || "Unknown";
    const surname = rawSurname.replace(/[^\p{L}\p{N}\-']/gu, "") || "Unknown";
    return `${surname} ${yr}`;
  }
  const prefix = title.trim().split(/\s+/).slice(0, 2).join(" ").slice(0, 14) || "Paper";
  return `${prefix} ${yr}`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseOpenAlexWork(raw: any): NormalizedWork {
  const authors: string[] = [];
  for (const auth of raw?.authorships ?? []) {
    const name = auth?.author?.display_name;
    if (name) authors.push(String(name));
    if (authors.length >= 8) break;
  }
  const refs: string[] = (raw?.referenced_works ?? [])
    .filter(Boolean)
    .map((r: string) => normalizeOpenAlexId(r));
  return {
    openalex_id: normalizeOpenAlexId(String(raw?.id ?? "")),
    doi: normalizeDoi(raw?.doi),
    title: String(raw?.title ?? "Untitled work").trim(),
    year: typeof raw?.publication_year === "number" ? raw.publication_year : null,
    venue: raw?.primary_location?.source?.display_name ?? null,
    authors,
    abstract: reconstructAbstract(raw?.abstract_inverted_index),
    is_retracted: Boolean(raw?.is_retracted),
    cited_by_count: Number(raw?.cited_by_count ?? 0),
    reference_count: refs.length,
    open_access: Boolean(raw?.open_access?.is_oa),
    referenced_works: refs,
  };
}

function enrichWork(
  w: NormalizedWork,
  hop: number,
  role: CrawledNode["role"],
): CrawledNode {
  const rw = lookupRetractionByDoi(w.doi);
  let isRetracted = w.is_retracted;
  let hasEoc = false;
  let reason: string | null = null;
  let retDate: string | null = null;
  let severity = 0;

  if (rw) {
    reason = rw.reason;
    retDate = rw.retractionDate;
    severity = rw.severity;
    if (rw.hasExpressionOfConcern) {
      hasEoc = true;
    } else {
      isRetracted = true;
    }
  } else if (isRetracted) {
    reason = "Flagged as retracted in OpenAlex metadata";
    severity = 0.7;
  }

  return {
    id: w.openalex_id,
    doi: w.doi,
    title: w.title,
    short_label: makeShortLabel(w.authors, w.year, w.title),
    authors: w.authors,
    year: w.year,
    venue: w.venue,
    abstract: w.abstract,
    cited_by_count: w.cited_by_count,
    reference_count: w.reference_count,
    hop,
    role,
    is_retracted: isRetracted,
    has_expression_of_concern: hasEoc,
    retraction_reason: reason,
    retraction_date: retDate,
    retraction_severity: severity,
    open_access: w.open_access,
    referenced_works: w.referenced_works,
  };
}

const MAILTO = process.env.OPENALEX_MAILTO || "epicite-research@example.com";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fetchJson(url: string, timeoutMs = 9000): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      headers: {
        "User-Agent": `EpiCite/0.1 (mailto:${MAILTO})`,
        Accept: "application/json",
      },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function oaUrl(path: string, params: Record<string, string | number>): string {
  const sp = new URLSearchParams({ mailto: MAILTO });
  for (const [k, v] of Object.entries(params)) sp.set(k, String(v));
  return `${OPENALEX_BASE}${path}?${sp.toString()}`;
}

export async function resolvePaperQuery(query: string): Promise<NormalizedWork | null> {
  const q = query.trim();

  // 1. OpenAlex ID
  const oaMatch = q.match(OPENALEX_ID_RE);
  if (oaMatch) {
    const data = await fetchJson(
      oaUrl(`/works/${normalizeOpenAlexId(oaMatch[1])}`, { select: OPENALEX_SELECT }),
    );
    if (data?.id) return parseOpenAlexWork(data);
  }

  // 2. DOI
  const doiMatch = q.match(DOI_EXTRACT_RE);
  if (doiMatch) {
    const doi = normalizeDoi(doiMatch[1]);
    if (doi) {
      const encoded = encodeURIComponent(`https://doi.org/${doi}`);
      const data = await fetchJson(
        oaUrl(`/works/${encoded}`, { select: OPENALEX_SELECT }),
      );
      if (data?.id) return parseOpenAlexWork(data);
    }
  }

  // 3. arXiv ID / URL
  const arxivMatch = q.match(ARXIV_EXTRACT_RE);
  if (arxivMatch && (/arxiv/i.test(q) || /^\d{4}\.\d{4,5}(?:v\d+)?$/i.test(q))) {
    const aid = arxivMatch[1];
    const encoded = encodeURIComponent(`https://doi.org/10.48550/arxiv.${aid}`);
    const data = await fetchJson(
      oaUrl(`/works/${encoded}`, { select: OPENALEX_SELECT }),
    );
    if (data?.id) return parseOpenAlexWork(data);
    const search = await fetchJson(
      oaUrl("/works", { search: aid, "per-page": 3, select: OPENALEX_SELECT }),
    );
    if (search?.results?.[0]) return parseOpenAlexWork(search.results[0]);
  }

  // 4. Title search via OpenAlex
  const search = await fetchJson(
    oaUrl("/works", { search: q, "per-page": 5, select: OPENALEX_SELECT }),
  );
  if (search?.results?.length) {
    const qNorm = q.toLowerCase().replace(/\W+/g, " ").trim();
    const exact = search.results.find(
      (item: { title?: string }) =>
        (item.title ?? "").toLowerCase().replace(/\W+/g, " ").trim() === qNorm,
    );
    return parseOpenAlexWork(exact ?? search.results[0]);
  }

  // 5. CrossRef fallback
  const crUrl = `${CROSSREF_BASE}/works?query.bibliographic=${encodeURIComponent(q)}&rows=1&mailto=${encodeURIComponent(MAILTO)}`;
  const cr = await fetchJson(crUrl, 6000);
  const foundDoi = normalizeDoi(cr?.message?.items?.[0]?.DOI);
  if (foundDoi) {
    const encoded = encodeURIComponent(`https://doi.org/${foundDoi}`);
    const data = await fetchJson(
      oaUrl(`/works/${encoded}`, { select: OPENALEX_SELECT }),
    );
    if (data?.id) return parseOpenAlexWork(data);
  }

  return null;
}

async function fetchWorksBatch(ids: string[]): Promise<Map<string, NormalizedWork>> {
  const unique = Array.from(new Set(ids.map(normalizeOpenAlexId))).filter(Boolean);
  const out = new Map<string, NormalizedWork>();
  if (unique.length === 0) return out;

  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += 25) {
    chunks.push(unique.slice(i, i + 25));
  }

  const results = await Promise.all(
    chunks.map((c) =>
      fetchJson(
        oaUrl("/works", {
          filter: `openalex:${c.join("|")}`,
          "per-page": c.length,
          select: OPENALEX_SELECT,
        }),
        9000,
      ),
    ),
  );
  for (const data of results) {
    for (const raw of data?.results ?? []) {
      const w = parseOpenAlexWork(raw);
      out.set(w.openalex_id, w);
    }
  }
  return out;
}

async function fetchCitingWorks(
  oaId: string,
  limit = 7,
  includeRetractedProbe = true,
): Promise<NormalizedWork[]> {
  const calls = [
    fetchJson(
      oaUrl("/works", {
        filter: `cites:${oaId}`,
        sort: "cited_by_count:desc",
        "per-page": limit,
        select: OPENALEX_SELECT,
      }),
      9000,
    ),
  ];
  if (includeRetractedProbe) {
    calls.push(
      fetchJson(
        oaUrl("/works", {
          filter: `cites:${oaId},is_retracted:true`,
          sort: "cited_by_count:desc",
          "per-page": 3,
          select: OPENALEX_SELECT,
        }),
        7000,
      ),
    );
  }

  const resps = await Promise.all(calls);
  const ordered = includeRetractedProbe ? resps.slice().reverse() : resps;
  const seen = new Set<string>();
  const works: NormalizedWork[] = [];
  for (const data of ordered) {
    for (const raw of data?.results ?? []) {
      const w = parseOpenAlexWork(raw);
      if (w.openalex_id !== oaId && !seen.has(w.openalex_id)) {
        seen.add(w.openalex_id);
        works.push(w);
      }
    }
  }
  return works;
}

function prioritizeWorks(works: NormalizedWork[], limit: number): NormalizedWork[] {
  return works
    .slice()
    .sort((a, b) => {
      const aRet = a.is_retracted || Boolean(lookupRetractionByDoi(a.doi)) ? 1 : 0;
      const bRet = b.is_retracted || Boolean(lookupRetractionByDoi(b.doi)) ? 1 : 0;
      if (aRet !== bRet) return bRet - aRet;
      const aAbs = a.abstract ? 1 : 0;
      const bAbs = b.abstract ? 1 : 0;
      if (aAbs !== bAbs) return bAbs - aAbs;
      return b.cited_by_count - a.cited_by_count;
    })
    .slice(0, limit);
}

export async function crawlPaperServerless(
  query: string,
  maxHops = 3,
  maxNodes = 28,
): Promise<CrawledGraph> {
  const deadline = Date.now() + 12_000;
  const rootWork = await resolvePaperQuery(query);
  if (!rootWork) {
    throw new Error(`Could not resolve paper for query: "${query}"`);
  }

  const rootNode = enrichWork(rootWork, 0, "root");
  const isRecentArxiv =
    (rootNode.doi ?? "").includes("10.48550/arxiv.") &&
    (rootNode.year ?? 0) >= 2022 &&
    rootNode.cited_by_count >= 20;
  const isBlastRadius =
    rootNode.is_retracted ||
    rootNode.has_expression_of_concern ||
    isRecentArxiv ||
    (rootNode.reference_count < 15 && rootNode.cited_by_count >= 10);

  const nodes = new Map<string, CrawledNode>([[rootNode.id, rootNode]]);
  const edgeMap = new Map<string, CrawledEdge>();

  const addEdge = (
    src: string,
    dst: string,
    citingId: string,
    citedId: string,
    direction: "depends_on" | "cited_by",
  ) => {
    if (src === dst || edgeMap.size >= 70) return;
    const key = `${src}->${dst}`;
    if (edgeMap.has(key)) return;
    edgeMap.set(key, {
      id: `e-${edgeMap.size + 1}`,
      source: src,
      target: dst,
      citing_id: citingId,
      cited_id: citedId,
      direction,
    });
  };

  if (isBlastRadius) {
    let frontier = [rootNode.id];
    const branchByHop: Record<number, number> = { 1: 7, 2: 3, 3: 2 };
    for (let hop = 1; hop <= Math.min(maxHops, 3); hop++) {
      if (!frontier.length || nodes.size >= maxNodes || Date.now() >= deadline) break;
      const branch = branchByHop[hop] ?? 2;
      const citingLists = await Promise.all(
        frontier.map((id) => fetchCitingWorks(id, branch, hop === 1)),
      );
      const nextFrontier: CrawledNode[] = [];
      frontier.forEach((pid, idx) => {
        const ranked = prioritizeWorks(citingLists[idx], branch);
        for (const w of ranked) {
          if (nodes.has(w.openalex_id)) {
            if ((nodes.get(w.openalex_id)?.hop ?? 0) >= (nodes.get(pid)?.hop ?? 0)) {
              addEdge(pid, w.openalex_id, w.openalex_id, pid, "cited_by");
            }
            continue;
          }
          if (nodes.size >= maxNodes) break;
          const n = enrichWork(w, hop, "downstream");
          nodes.set(n.id, n);
          addEdge(pid, n.id, n.id, pid, "cited_by");
          nextFrontier.push(n);
        }
      });
      nextFrontier.sort(
        (a, b) =>
          Number(b.is_retracted) - Number(a.is_retracted) ||
          b.cited_by_count - a.cited_by_count,
      );
      frontier = nextFrontier.slice(0, 4).map((n) => n.id);
    }
  } else {
    let frontier = [rootNode.id];
    const branchByHop: Record<number, number> = { 1: 10, 2: 4, 3: 3 };
    for (let hop = 1; hop <= Math.min(maxHops, 3); hop++) {
      if (!frontier.length || nodes.size >= maxNodes || Date.now() >= deadline) break;
      const parentRefs = new Map<string, string[]>();
      const candidateIds: string[] = [];
      for (const pid of frontier) {
        const refs = (nodes.get(pid)?.referenced_works ?? []).slice(0, 25);
        parentRefs.set(pid, refs);
        for (const r of refs) {
          if (!nodes.has(r) && !candidateIds.includes(r)) candidateIds.push(r);
          if (candidateIds.length >= 45) break;
        }
        if (candidateIds.length >= 45) break;
      }

      const fetched = await fetchWorksBatch(candidateIds);
      const nextFrontier: CrawledNode[] = [];
      const branch = branchByHop[hop] ?? 3;
      for (const pid of frontier) {
        const works = (parentRefs.get(pid) ?? [])
          .map((rid) => fetched.get(rid))
          .filter((w): w is NormalizedWork => Boolean(w));
        for (const w of prioritizeWorks(works, branch)) {
          if (nodes.has(w.openalex_id)) {
            if ((nodes.get(w.openalex_id)?.hop ?? 0) >= (nodes.get(pid)?.hop ?? 0)) {
              addEdge(pid, w.openalex_id, pid, w.openalex_id, "depends_on");
            }
            continue;
          }
          if (nodes.size >= maxNodes) break;
          const n = enrichWork(w, hop, "upstream");
          nodes.set(n.id, n);
          addEdge(pid, n.id, pid, n.id, "depends_on");
          nextFrontier.push(n);
        }
      }
      nextFrontier.sort(
        (a, b) =>
          Number(b.is_retracted) - Number(a.is_retracted) ||
          b.cited_by_count - a.cited_by_count,
      );
      frontier = nextFrontier.slice(0, 4).map((n) => n.id);
    }

    // Add cross-citation edges among discovered nodes
    for (const [nid, node] of nodes.entries()) {
      for (const rid of node.referenced_works) {
        const target = nodes.get(rid);
        if (target && rid !== nid && node.hop <= target.hop) {
          addEdge(nid, rid, nid, rid, "depends_on");
        }
      }
    }
  }

  return {
    root_id: rootNode.id,
    mode: "paper",
    nodes,
    edges: Array.from(edgeMap.values()),
    resolved_refs: null,
    extracted_refs: null,
  };
}

export async function crawlBibliographyServerless(
  queries: string[],
  draftTitle: string,
  maxNodes = 32,
): Promise<CrawledGraph> {
  const deadline = Date.now() + 14_000;
  const extractedCount = queries.length;
  const capped = queries.slice(0, 18);

  const draftId = "DRAFT_ROOT";
  const nodes = new Map<string, CrawledNode>([
    [
      draftId,
      {
        id: draftId,
        doi: null,
        title: draftTitle,
        short_label: "Your Draft",
        authors: [],
        year: null,
        venue: "Uploaded Bibliography",
        abstract: null,
        cited_by_count: 0,
        reference_count: extractedCount,
        hop: 0,
        role: "draft",
        is_retracted: false,
        has_expression_of_concern: false,
        retraction_reason: null,
        retraction_date: null,
        retraction_severity: 0,
        open_access: true,
        referenced_works: [],
      },
    ],
  ]);
  const edgeMap = new Map<string, CrawledEdge>();
  const addEdge = (src: string, dst: string) => {
    if (src === dst || edgeMap.size >= 70) return;
    const key = `${src}->${dst}`;
    if (!edgeMap.has(key)) {
      edgeMap.set(key, {
        id: `e-${edgeMap.size + 1}`,
        source: src,
        target: dst,
        citing_id: src,
        cited_id: dst,
        direction: "depends_on",
      });
    }
  };

  // Resolve references concurrently in chunks of 6
  const hop1Works: NormalizedWork[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < capped.length; i += 6) {
    if (Date.now() >= deadline) break;
    const batch = capped.slice(i, i + 6);
    const resolved = await Promise.all(batch.map((q) => resolvePaperQuery(q)));
    for (const w of resolved) {
      if (w && !seen.has(w.openalex_id)) {
        seen.add(w.openalex_id);
        hop1Works.push(w);
      }
    }
  }

  for (const w of hop1Works) {
    if (nodes.size >= maxNodes) break;
    const n = enrichWork(w, 1, "upstream");
    nodes.set(n.id, n);
    addEdge(draftId, n.id);
  }

  // Hop 2 upstream dependencies
  if (Date.now() < deadline && nodes.size < maxNodes) {
    const parentRefs = new Map<string, string[]>();
    const candidateIds: string[] = [];
    for (const w of hop1Works) {
      const refs = w.referenced_works.slice(0, 20);
      parentRefs.set(w.openalex_id, refs);
      for (const r of refs) {
        if (!nodes.has(r) && !candidateIds.includes(r)) candidateIds.push(r);
        if (candidateIds.length >= 45) break;
      }
      if (candidateIds.length >= 45) break;
    }

    const fetched = await fetchWorksBatch(candidateIds);
    for (const w of hop1Works) {
      const refWorks = (parentRefs.get(w.openalex_id) ?? [])
        .map((rid) => fetched.get(rid))
        .filter((rw): rw is NormalizedWork => Boolean(rw));
      for (const rw of prioritizeWorks(refWorks, 3)) {
        if (nodes.has(rw.openalex_id)) {
          if ((nodes.get(rw.openalex_id)?.hop ?? 0) >= 1) {
            addEdge(w.openalex_id, rw.openalex_id);
          }
          continue;
        }
        if (nodes.size >= maxNodes) break;
        const n = enrichWork(rw, 2, "upstream");
        nodes.set(n.id, n);
        addEdge(w.openalex_id, n.id);
      }
    }
  }

  return {
    root_id: draftId,
    mode: "bibliography",
    nodes,
    edges: Array.from(edgeMap.values()),
    resolved_refs: hop1Works.length,
    extracted_refs: extractedCount,
  };
}
