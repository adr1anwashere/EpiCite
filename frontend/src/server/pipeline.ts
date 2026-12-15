/**
 * End-to-end 4-stage serverless audit orchestrator for Vercel App Router API routes.
 */

import crypto from "node:crypto";

import { TIER_LABEL, tierOf } from "@/lib/tier";
import type {
  AuditResponse,
  CitationEdge,
  GraphPayload,
  PaperNode,
  SSEStageEvent,
} from "@/lib/types";

import { runEpiGNNForward, type RawEdgeInput, type RawNodeInput } from "./epignn";
import {
  crawlBibliographyServerless,
  crawlPaperServerless,
  type CrawledGraph,
} from "./openalex";
import { extractUploadedReferences } from "./refParser";
import {
  generateForensicBriefServerless,
  scoreEdgesServerless,
} from "./stanceAndBrief";
import { saveLiveAudit } from "./store";

type EmitFn = (evt: SSEStageEvent) => void;

async function scoreAndAssemble(
  crawled: CrawledGraph,
  emit?: EmitFn,
): Promise<AuditResponse> {
  emit?.({
    stage: "nli_scoring",
    step: 2,
    total_steps: 4,
    message: "Scoring citation stance",
    detail: `Analyzing ${crawled.edges.length} citation edges across ${crawled.nodes.size} papers`,
    audit: null,
  });

  const stances = await scoreEdgesServerless(crawled.nodes, crawled.edges);

  emit?.({
    stage: "gnn_propagation",
    step: 3,
    total_steps: 4,
    message: "Propagating contagion via EpiGNN",
    detail: "Running trained 3-layer pure-PyTorch EpiGNN weights",
    audit: null,
  });

  const orderedNodes = Array.from(crawled.nodes.values());
  const rawNodes: RawNodeInput[] = orderedNodes.map((n) => ({
    id: n.id,
    doi: n.doi,
    short_label: n.short_label,
    year: n.year,
    cited_by_count: n.cited_by_count,
    reference_count: n.reference_count,
    hop: n.hop,
    is_retracted: n.is_retracted,
    has_expression_of_concern: n.has_expression_of_concern,
    retraction_severity: n.retraction_severity,
    open_access: n.open_access,
  }));
  const rawEdges: RawEdgeInput[] = crawled.edges.map((e) => {
    const st = stances.get(e.id)!;
    return {
      id: e.id,
      citing_id: e.citing_id,
      cited_id: e.cited_id,
      p_support: st.p_support,
      p_contradict: st.p_contradict,
      p_neutral: st.p_neutral,
    };
  });

  const gnnOut = runEpiGNNForward(rawNodes, rawEdges);

  // Pick hottest contagion edge for on-canvas cobalt α pill
  let hottestEdgeId: string | null = null;
  let hottestScore = -1;
  for (const e of crawled.edges) {
    const aVal = gnnOut.edgeAttentionById[e.id] ?? 0;
    const citedNode = crawled.nodes.get(e.cited_id);
    const st = stances.get(e.id)!;
    const boost = citedNode?.is_retracted ? 1.5 : st.p_contradict > 0.42 ? 1.3 : 1.0;
    if (aVal * boost > hottestScore && aVal > 0.05) {
      hottestScore = aVal * boost;
      hottestEdgeId = e.id;
    }
  }

  const paperNodes: PaperNode[] = orderedNodes.map((n, idx) => {
    const perHop: [number, number, number, number] = [
      Number((gnnOut.perHopScores01[0][idx] * 100).toFixed(1)),
      Number((gnnOut.perHopScores01[1][idx] * 100).toFixed(1)),
      Number((gnnOut.perHopScores01[2][idx] * 100).toFixed(1)),
      Number((gnnOut.perHopScores01[3][idx] * 100).toFixed(1)),
    ];
    const finalScore = perHop[3];
    return {
      id: n.id,
      doi: n.doi,
      title: n.title,
      short_label: n.short_label,
      authors: n.authors,
      year: n.year,
      venue: n.venue,
      abstract: n.abstract,
      cited_by_count: n.cited_by_count,
      reference_count: n.reference_count,
      hop: n.hop,
      role: n.role,
      is_retracted: n.is_retracted,
      has_expression_of_concern: n.has_expression_of_concern,
      retraction_reason: n.retraction_reason,
      retraction_date: n.retraction_date,
      retraction_severity: n.retraction_severity,
      open_access: n.open_access,
      integrity_score: finalScore,
      tier: tierOf(finalScore),
      per_hop_scores: perHop,
      contagion_exposure: Number(Math.max(0, perHop[0] - finalScore).toFixed(1)),
      top_upstream_risks: gnnOut.topUpstreamRisksByNodeId[n.id] ?? [],
      is_simulated_retracted: false,
      score_delta: null,
    };
  });

  const citationEdges: CitationEdge[] = crawled.edges.map((e) => {
    const st = stances.get(e.id)!;
    return {
      id: e.id,
      source: e.source,
      target: e.target,
      citing_id: e.citing_id,
      cited_id: e.cited_id,
      direction: e.direction,
      p_support: st.p_support,
      p_contradict: st.p_contradict,
      p_neutral: st.p_neutral,
      stance_label: st.stance_label,
      stance_source: st.stance_source,
      evidence_snippet: st.evidence_snippet,
      attention_weight: gnnOut.edgeAttentionById[e.id] ?? 0,
      is_top_attention: e.id === hottestEdgeId,
    };
  });

  const graph: GraphPayload = { nodes: paperNodes, edges: citationEdges };
  const rootNode = paperNodes.find((n) => n.id === crawled.root_id) ?? paperNodes[0];

  emit?.({
    stage: "forensic_brief",
    step: 4,
    total_steps: 4,
    message: "Writing grounded Forensic Brief",
    detail: `Root integrity ${Math.round(rootNode.integrity_score)}/100 (${TIER_LABEL[rootNode.tier]})`,
    audit: null,
  });

  const brief = await generateForensicBriefServerless(rootNode, graph, crawled.mode);
  const auditId = `aud-${crypto.randomBytes(5).toString("hex")}`;
  const score = rootNode.integrity_score;
  const tier = tierOf(score);

  const response: AuditResponse = {
    audit_id: auditId,
    mode: crawled.mode,
    root_node_id: rootNode.id,
    root_title: rootNode.title,
    root_doi: rootNode.doi,
    integrity_score: score,
    tier,
    risk_tier_label: TIER_LABEL[tier],
    cached: false,
    is_showcase: false,
    showcase_slug: null,
    stats: {
      node_count: paperNodes.length,
      edge_count: citationEdges.length,
      max_hops: Math.max(0, ...paperNodes.map((n) => n.hop)),
      retracted_ancestors: paperNodes.filter((n) => n.is_retracted).length,
      contradicting_edges: citationEdges.filter(
        (e) => e.stance_label === "contradicts" || e.p_contradict >= 0.42,
      ).length,
      resolved_refs: crawled.resolved_refs,
      extracted_refs: crawled.extracted_refs,
    },
    graph,
    brief,
    created_at: new Date().toISOString(),
  };

  saveLiveAudit(response);

  emit?.({
    stage: "complete",
    step: 4,
    total_steps: 4,
    message: "Audit complete",
    detail: `${paperNodes.length} papers analyzed`,
    audit: response,
  });

  return response;
}

export async function runPaperAuditServerless(
  query: string,
  maxHops = 3,
  maxNodes = 28,
  emit?: EmitFn,
): Promise<AuditResponse> {
  emit?.({
    stage: "crawling",
    step: 1,
    total_steps: 4,
    message: "Crawling citation tree (OpenAlex + Retraction Watch)",
    detail: `Resolving "${query.slice(0, 80)}"`,
    audit: null,
  });
  const crawled = await crawlPaperServerless(query, maxHops, maxNodes);
  return scoreAndAssemble(crawled, emit);
}

export async function runBibliographyAuditServerless(
  buf: Buffer,
  filename: string,
): Promise<AuditResponse> {
  if (buf.length > 10 * 1024 * 1024) {
    throw new Error("Uploaded file exceeds the 10 MB size limit.");
  }
  const extracted = extractUploadedReferences(buf, filename);
  if (extracted.queries.length === 0) {
    throw new Error("No DOIs, arXiv IDs, or recognizable references found in the uploaded file.");
  }
  const crawled = await crawlBibliographyServerless(
    extracted.queries,
    `Bibliography Audit · ${filename}`,
    32,
  );
  if (crawled.nodes.size <= 1) {
    throw new Error(
      `Extracted ${extracted.extractedCount} references, but none could be resolved in OpenAlex.`,
    );
  }
  return scoreAndAssemble(crawled);
}
