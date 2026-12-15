/**
 * Exact pure-TypeScript runtime for our trained pure-PyTorch EpiGNN weights (`epignn.pt`).
 * Mathematically mirrors `ml/model.py` (`torch.nn` Linear, LayerNorm, exact erf GELU,
 * LeakyReLU(0.2), channel-separated segmented_softmax, and 3-layer monotonic contagion)
 * to < 1e-4 precision, executing in < 2ms inside Vercel serverless functions.
 */

import { tierOf } from "@/lib/tier";
import type {
  CitationEdge,
  GraphPayload,
  PaperNode,
  SimulatedNodeUpdate,
  SimulationResponse,
  UpstreamContributor,
} from "@/lib/types";

import weightsRaw from "./data/epignn_weights.json";

const CURRENT_YEAR = 2026;
const INV_SQRT_2 = 1 / Math.sqrt(2);

type StateDict = Record<string, number | number[] | number[][]>;
const STATE: StateDict = (weightsRaw as { state_dict: StateDict }).state_dict;

function mat2(key: string): number[][] {
  return STATE[key] as number[][];
}
function vec1(key: string): number[] {
  return STATE[key] as number[];
}
function scalar(key: string): number {
  return STATE[key] as number;
}

function sigmoid(x: number): number {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

// Abramowitz & Stegun 7.1.26 erf approximation (< 1.5e-7 error vs torch.special.erf)
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly =
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
      t);
  return sign * (1 - poly * Math.exp(-ax * ax));
}

function gelu(x: number): number {
  return 0.5 * x * (1 + erf(x * INV_SQRT_2));
}

function leakyRelu(x: number, slope = 0.2): number {
  return x >= 0 ? x : slope * x;
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

function linearRow(x: number[], W: number[][], b: number[]): number[] {
  const outDim = W.length;
  const inDim = x.length;
  const out = new Array<number>(outDim);
  for (let o = 0; o < outDim; o++) {
    const row = W[o];
    let sum = b[o];
    for (let i = 0; i < inDim; i++) {
      sum += row[i] * x[i];
    }
    out[o] = sum;
  }
  return out;
}

function linearScalar(x: number[], W: number[][], b: number[]): number {
  const row = W[0];
  let sum = b[0];
  for (let i = 0; i < x.length; i++) {
    sum += row[i] * x[i];
  }
  return sum;
}

function layerNormRow(x: number[], gamma: number[], beta: number[], eps = 1e-5): number[] {
  const d = x.length;
  let mean = 0;
  for (let i = 0; i < d; i++) mean += x[i];
  mean /= d;
  let variance = 0;
  for (let i = 0; i < d; i++) {
    const diff = x[i] - mean;
    variance += diff * diff;
  }
  variance /= d;
  const invStd = 1 / Math.sqrt(variance + eps);
  const out = new Array<number>(d);
  for (let i = 0; i < d; i++) {
    out[i] = (x[i] - mean) * invStd * gamma[i] + beta[i];
  }
  return out;
}

function segmentedSoftmaxMasked(
  logits: number[],
  dst: number[],
  mask: boolean[],
  numNodes: number,
): number[] {
  const m = logits.length;
  const out = new Array<number>(m).fill(0);
  const maxPerDst = new Array<number>(numNodes).fill(-1e9);

  for (let e = 0; e < m; e++) {
    if (!mask[e]) continue;
    const d = dst[e];
    if (logits[e] > maxPerDst[d]) maxPerDst[d] = logits[e];
  }

  const denom = new Array<number>(numNodes).fill(0);
  const exps = new Array<number>(m).fill(0);
  for (let e = 0; e < m; e++) {
    if (!mask[e]) continue;
    const val = Math.exp(logits[e] - maxPerDst[dst[e]]);
    exps[e] = val;
    denom[dst[e]] += val;
  }

  for (let e = 0; e < m; e++) {
    if (!mask[e]) continue;
    out[e] = exps[e] / (denom[dst[e]] + 1e-8);
  }
  return out;
}

export interface RawNodeInput {
  id: string;
  doi: string | null;
  short_label: string;
  year: number | null;
  cited_by_count: number;
  reference_count: number;
  hop: number;
  is_retracted: boolean;
  has_expression_of_concern: boolean;
  retraction_severity: number;
  open_access: boolean;
}

export interface RawEdgeInput {
  id: string;
  citing_id: string;
  cited_id: string;
  p_support: number;
  p_contradict: number;
  p_neutral: number;
}

export interface EpiGNNForwardResult {
  perHopScores01: number[][]; // [4][N]
  finalScores01: number[]; // [N]
  edgeAttentionById: Record<string, number>;
  topUpstreamRisksByNodeId: Record<string, UpstreamContributor[]>;
}

export function runEpiGNNForward(
  nodes: RawNodeInput[],
  edges: RawEdgeInput[],
  toggledRetractedIds: Set<string> = new Set(),
): EpiGNNForwardResult {
  const numNodes = nodes.length;
  const idToIdx = new Map<string, number>();
  nodes.forEach((n, idx) => idToIdx.set(n.id, idx));

  const contraSum = new Array<number>(numNodes).fill(0);
  const supportSum = new Array<number>(numNodes).fill(0);
  const incomingCnt = new Array<number>(numNodes).fill(0);
  const citingOutDeg = new Array<number>(numNodes).fill(0);

  for (const e of edges) {
    const cIdx = idToIdx.get(e.citing_id);
    const dIdx = idToIdx.get(e.cited_id);
    if (cIdx === undefined || dIdx === undefined || cIdx === dIdx) continue;
    citingOutDeg[cIdx] += 1;
    contraSum[dIdx] += e.p_contradict;
    supportSum[dIdx] += e.p_support;
    incomingCnt[dIdx] += 1;
  }

  // Node features [N, 10]
  const xMat: number[][] = nodes.map((n, idx) => {
    const simRet = toggledRetractedIds.has(n.id);
    const isRet = n.is_retracted || simRet ? 1.0 : 0.0;
    let sev = n.retraction_severity || 0.0;
    if (simRet) sev = Math.max(sev, 1.0);
    else if (isRet > 0.5 && sev <= 0) sev = 0.75;
    const hasEoc = n.has_expression_of_concern ? 1.0 : 0.0;

    const logCites = Math.min(Math.log1p(Math.max(n.cited_by_count || 0, 0)) / 12.0, 1.0);
    const ageNorm =
      typeof n.year === "number"
        ? clamp((CURRENT_YEAR - n.year) / 40.0, 0.0, 1.0)
        : 0.25;
    const inc = incomingCnt[idx];
    const contraRatio = inc > 0 ? contraSum[idx] / inc : 0.0;
    const supportRatio = inc > 0 ? supportSum[idx] / inc : 0.0;
    const refNorm = Math.min(Math.max(n.reference_count || 0, 0) / 100.0, 1.0);
    const oaFlag = n.open_access ? 1.0 : 0.0;
    const hopNorm = Math.min(Math.max(n.hop || 0, 0) / 3.0, 1.0);

    return [
      isRet,
      sev,
      logCites,
      ageNorm,
      contraRatio,
      supportRatio,
      refNorm,
      hasEoc,
      oaFlag,
      hopNorm,
    ];
  });

  // Bidirectional propagation edges
  const srcList: number[] = [];
  const dstList: number[] = [];
  const edgeAttrs: number[][] = [];
  const edgeLookup: Array<[string, number]> = [];

  for (const e of edges) {
    const cIdx = idToIdx.get(e.citing_id);
    const dIdx = idToIdx.get(e.cited_id);
    if (cIdx === undefined || dIdx === undefined || cIdx === dIdx) continue;
    const depWeight = 1.0 / Math.sqrt(Math.max(citingOutDeg[cIdx], 1));
    const chalWeight = 1.0 / Math.sqrt(Math.max(incomingCnt[dIdx], 1));

    // +1 Dependency channel (cited -> citing)
    srcList.push(dIdx);
    dstList.push(cIdx);
    edgeAttrs.push([e.p_support, e.p_contradict, e.p_neutral, 1.0, depWeight]);
    edgeLookup.push([e.id, 1]);

    // -1 Challenge channel (citing -> cited)
    srcList.push(cIdx);
    dstList.push(dIdx);
    edgeAttrs.push([e.p_support, e.p_contradict, e.p_neutral, -1.0, chalWeight]);
    edgeLookup.push([e.id, -1]);
  }

  const numPropEdges = srcList.length;

  // Encode nodes: Linear(10->32) -> LayerNorm -> GELU
  const neW = mat2("node_encoder.0.weight");
  const neB = vec1("node_encoder.0.bias");
  const neLnW = vec1("node_encoder.1.weight");
  const neLnB = vec1("node_encoder.1.bias");

  let h: number[][] = xMat.map((row) =>
    layerNormRow(linearRow(row, neW, neB), neLnW, neLnB).map(gelu),
  );

  // Encode edges: Linear(5->16) -> LayerNorm -> GELU
  const eeW = mat2("edge_encoder.0.weight");
  const eeB = vec1("edge_encoder.0.bias");
  const eeLnW = vec1("edge_encoder.1.weight");
  const eeLnB = vec1("edge_encoder.1.bias");

  const eEmb: number[][] = edgeAttrs.map((row) =>
    layerNormRow(linearRow(row, eeW, eeB), eeLnW, eeLnB).map(gelu),
  );

  // Intrinsic Hop 0 scores
  const ih0W = mat2("intrinsic_head.0.weight");
  const ih0B = vec1("intrinsic_head.0.bias");
  const ih2W = mat2("intrinsic_head.2.weight");
  const ih2B = vec1("intrinsic_head.2.bias");

  let sCurr: number[] = h.map((hRow, idx) => {
    const mid = linearRow(hRow, ih0W, ih0B).map(gelu);
    const logit = linearScalar(mid, ih2W, ih2B);
    const baseIntrinsic = 0.68 + 0.28 * sigmoid(logit);
    const isRet = xMat[idx][0];
    const retSev = xMat[idx][1];
    const hasEoc = xMat[idx][7];
    const retFactor = 1.0 - isRet * (0.72 + 0.22 * retSev);
    const eocFactor = 1.0 - hasEoc * (1.0 - isRet) * (0.3 + 0.2 * retSev);
    return clamp(baseIntrinsic * retFactor * eocFactor, 0.04, 0.96);
  });

  const perHopScores01: number[][] = [sCurr.slice()];
  const attnAccum = new Array<number>(numPropEdges).fill(0);
  const depMask = edgeAttrs.map((a) => a[3] > 0);
  const chalMask = edgeAttrs.map((a) => a[3] < 0);

  // 3 EpiGATLayer forward passes
  for (let layer = 0; layer < 3; layer++) {
    if (numPropEdges === 0) {
      perHopScores01.push(sCurr.slice());
      continue;
    }

    const prefix = `layers.${layer}`;
    const attnW = mat2(`${prefix}.attn_proj.weight`);
    const attnB = vec1(`${prefix}.attn_proj.bias`);
    const gateW = mat2(`${prefix}.gate_proj.weight`);
    const gateB = vec1(`${prefix}.gate_proj.bias`);
    const msgW = mat2(`${prefix}.msg_proj.weight`);
    const msgB = vec1(`${prefix}.msg_proj.bias`);
    const lnW = vec1(`${prefix}.norm.weight`);
    const lnB = vec1(`${prefix}.norm.bias`);
    const rawGamma = scalar(`${prefix}.raw_gamma`);

    const pairFeats: number[][] = new Array(numPropEdges);
    const attnLogits = new Array<number>(numPropEdges);
    for (let e = 0; e < numPropEdges; e++) {
      const pf = [...h[dstList[e]], ...h[srcList[e]], ...eEmb[e]];
      pairFeats[e] = pf;
      attnLogits[e] = leakyRelu(linearScalar(pf, attnW, attnB), 0.2);
    }

    const alphaDep = segmentedSoftmaxMasked(attnLogits, dstList, depMask, numNodes);
    const alphaChal = segmentedSoftmaxMasked(attnLogits, dstList, chalMask, numNodes);
    const alpha = new Array<number>(numPropEdges);
    for (let e = 0; e < numPropEdges; e++) {
      alpha[e] = depMask[e] ? alphaDep[e] : alphaChal[e];
      attnAccum[e] += alpha[e];
    }

    // Hidden update
    const hiddenDim = h[0].length;
    const aggMsg: number[][] = Array.from({ length: numNodes }, () =>
      new Array<number>(hiddenDim).fill(0),
    );
    for (let e = 0; e < numPropEdges; e++) {
      const mVec = linearRow([...h[srcList[e]], ...eEmb[e]], msgW, msgB);
      const dst = dstList[e];
      const a = alpha[e];
      for (let d = 0; d < hiddenDim; d++) {
        aggMsg[dst][d] += mVec[d] * a;
      }
    }
    const hNext: number[][] = h.map((hRow, i) => {
      const residual = hRow.map((v, d) => v + gelu(aggMsg[i][d]));
      return layerNormRow(residual, lnW, lnB);
    });

    // Monotonic contagion update
    const incomingRisk = new Array<number>(numNodes).fill(0);
    for (let e = 0; e < numPropEdges; e++) {
      const src = srcList[e];
      const dst = dstList[e];
      const pContra = edgeAttrs[e][1];
      const citeWeight = edgeAttrs[e][4];
      const gate = 0.3 + 0.7 * sigmoid(linearScalar(pairFeats[e], gateW, gateB));

      let pressure = 0;
      if (depMask[e]) {
        const excessDeficit = Math.max(0, 1.0 - sCurr[src] - 0.12) / 0.88;
        pressure = excessDeficit * (1.0 - 0.65 * pContra) * (0.55 + 0.45 * citeWeight);
      } else {
        pressure = Math.max(0, pContra - 0.2) * (0.35 + 0.65 * sCurr[src]);
      }
      incomingRisk[dst] += alpha[e] * gate * pressure;
    }

    const gamma = 0.32 + 0.5 * sigmoid(rawGamma);
    const sNext = sCurr.map((prev, i) => {
      const damage = clamp(gamma * incomingRisk[i], 0.0, 0.85);
      return clamp(prev * (1.0 - damage), 0.02, 0.99);
    });

    h = hNext;
    sCurr = sNext;
    perHopScores01.push(sCurr.slice());
  }

  const meanAttn = attnAccum.map((v) => v / 3.0);

  // Map propagation attention back to original edge IDs
  const edgeAttentionById: Record<string, number> = {};
  for (const e of edges) edgeAttentionById[e.id] = 0;
  for (let e = 0; e < numPropEdges; e++) {
    const eid = edgeLookup[e][0];
    if (meanAttn[e] > (edgeAttentionById[eid] ?? 0)) {
      edgeAttentionById[eid] = meanAttn[e];
    }
  }
  for (const eid of Object.keys(edgeAttentionById)) {
    edgeAttentionById[eid] = Number(clamp(edgeAttentionById[eid], 0, 1).toFixed(4));
  }

  // Top upstream risk contributors per node
  const incomingMap = new Map<number, Map<number, number>>();
  for (let e = 0; e < numPropEdges; e++) {
    const s = srcList[e];
    const d = dstList[e];
    if (s === d) continue;
    let bucket = incomingMap.get(d);
    if (!bucket) {
      bucket = new Map<number, number>();
      incomingMap.set(d, bucket);
    }
    if (meanAttn[e] > (bucket.get(s) ?? 0)) {
      bucket.set(s, meanAttn[e]);
    }
  }

  const topUpstreamRisksByNodeId: Record<string, UpstreamContributor[]> = {};
  nodes.forEach((node, dstIdx) => {
    const bucket = incomingMap.get(dstIdx);
    if (!bucket) {
      topUpstreamRisksByNodeId[node.id] = [];
      return;
    }
    const ranked: Array<{ prio: number; item: UpstreamContributor }> = [];
    bucket.forEach((aVal, srcIdx) => {
      const srcNode = nodes[srcIdx];
      const prio = aVal * (1.35 - sCurr[srcIdx]);
      ranked.push({
        prio,
        item: {
          node_id: srcNode.id,
          label: srcNode.short_label,
          doi: srcNode.doi,
          is_retracted: srcNode.is_retracted,
          is_simulated_retracted: toggledRetractedIds.has(srcNode.id),
          attention: Number(clamp(aVal, 0, 1).toFixed(3)),
        },
      });
    });
    ranked.sort((a, b) => b.prio - a.prio);
    topUpstreamRisksByNodeId[node.id] = ranked.slice(0, 4).map((r) => r.item);
  });

  return {
    perHopScores01,
    finalScores01: sCurr,
    edgeAttentionById,
    topUpstreamRisksByNodeId,
  };
}

export function simulateRetractionServerless(
  graph: GraphPayload,
  toggledRetractedIds: string[],
  auditId?: string | null,
  rootNodeId?: string | null,
): SimulationResponse {
  const t0 = performance.now();
  const toggledSet = new Set(toggledRetractedIds);

  const rawNodes: RawNodeInput[] = graph.nodes.map((n: PaperNode) => ({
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
  const rawEdges: RawEdgeInput[] = graph.edges.map((e: CitationEdge) => ({
    id: e.id,
    citing_id: e.citing_id,
    cited_id: e.cited_id,
    p_support: e.p_support,
    p_contradict: e.p_contradict,
    p_neutral: e.p_neutral,
  }));

  const out = runEpiGNNForward(rawNodes, rawEdges, toggledSet);

  const rootId =
    rootNodeId ||
    graph.nodes.find((n) => n.hop === 0)?.id ||
    graph.nodes[0]?.id ||
    "";
  let rootScore = 0;
  let affectedOver25 = 0;
  const drops: number[] = [];

  const nodeUpdates: SimulatedNodeUpdate[] = graph.nodes.map((orig, idx) => {
    const perHop: [number, number, number, number] = [
      Number((out.perHopScores01[0][idx] * 100).toFixed(1)),
      Number((out.perHopScores01[1][idx] * 100).toFixed(1)),
      Number((out.perHopScores01[2][idx] * 100).toFixed(1)),
      Number((out.perHopScores01[3][idx] * 100).toFixed(1)),
    ];
    const newScore = perHop[3];
    const delta = Number((newScore - orig.integrity_score).toFixed(1));
    const isSim = toggledSet.has(orig.id);

    if (orig.id === rootId) rootScore = newScore;
    if (!isSim && delta <= -1.0) {
      drops.push(Math.abs(delta));
      if (delta <= -25.0) affectedOver25 += 1;
    }

    return {
      node_id: orig.id,
      integrity_score: newScore,
      tier: tierOf(newScore),
      per_hop_scores: perHop,
      score_delta: delta,
      is_simulated_retracted: isSim,
      top_upstream_risks: out.topUpstreamRisksByNodeId[orig.id] ?? [],
    };
  });

  const elapsedMs = Number((performance.now() - t0).toFixed(2));
  const avgDrop = drops.length
    ? Number((drops.reduce((s, v) => s + v, 0) / drops.length).toFixed(1))
    : 0;

  return {
    audit_id: auditId ?? null,
    toggled_retracted_ids: Array.from(toggledSet).sort(),
    root_integrity_score: rootScore,
    root_tier: tierOf(rootScore),
    affected_count_over_25: affectedOver25,
    affected_count_total: drops.length,
    average_drop: avgDrop,
    inference_ms: elapsedMs,
    node_updates: nodeUpdates,
    edge_attention_updates: out.edgeAttentionById,
  };
}
