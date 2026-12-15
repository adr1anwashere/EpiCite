"use client";

import "@xyflow/react/dist/style.css";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type EdgeTypes,
  type NodeTypes,
} from "@xyflow/react";
import { Info, Maximize2, Minus, Plus, X } from "lucide-react";

import type { AuditMode, CitationEdge, PaperNode } from "@/lib/types";
import { CitationEdgeLine, type CitationFlowEdge } from "./CitationEdgeLine";
import {
  HopHeaderNodeCard,
  PaperNodeCard,
  type HopHeaderNode,
  type PaperFlowNode,
} from "./PaperNodeCard";

const COLUMN_PITCH = 248;
const ROW_PITCH = 82;

const NODE_TYPES: NodeTypes = {
  paperNode: PaperNodeCard,
  hopHeader: HopHeaderNodeCard,
};

const EDGE_TYPES: EdgeTypes = {
  citationEdge: CitationEdgeLine,
};

export interface GraphCanvasProps {
  mode: AuditMode;
  nodes: PaperNode[];
  edges: CitationEdge[];
  playbackHop: number; // 0..3
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  focusRequest: { nodeId: string; seq: number } | null;
  onSelectNode: (nodeId: string) => void;
  onSelectEdge: (edgeId: string) => void;
}

function buildHopColumnLayout(
  nodes: PaperNode[],
  edges: CitationEdge[],
  mode: AuditMode,
): {
  positions: Map<string, { x: number; y: number }>;
  headers: HopHeaderNode[];
} {
  // Group nodes by hop 0..3
  const byHop = new Map<number, PaperNode[]>();
  for (const n of nodes) {
    const h = Math.max(0, Math.min(3, n.hop));
    const list = byHop.get(h) ?? [];
    list.push(n);
    byHop.set(h, list);
  }

  // Build parent lookup so child nodes align near their parent's Y coordinate (minimizing edge crossings)
  const parentsOf = new Map<string, string[]>();
  for (const e of edges) {
    const list = parentsOf.get(e.target) ?? [];
    list.push(e.source);
    parentsOf.set(e.target, list);
  }

  const positions = new Map<string, { x: number; y: number }>();
  const hopsPresent = Array.from(byHop.keys()).sort((a, b) => a - b);

  // Determine vertical span from largest column so every hop column centers cleanly
  const maxColSize = Math.max(
    1,
    ...hopsPresent.map((h) => (byHop.get(h) ?? []).length),
  );
  const totalHeight = (maxColSize - 1) * ROW_PITCH;

  for (const hop of hopsPresent) {
    const col = (byHop.get(hop) ?? []).slice();
    if (hop === 0) {
      col.sort((a, b) => a.integrity_score - b.integrity_score);
    } else {
      // Order by average parent Y, then by integrity score (riskiest near top/center)
      col.sort((a, b) => {
        const pa = (parentsOf.get(a.id) ?? [])
          .map((pid) => positions.get(pid)?.y)
          .filter((v): v is number => v !== undefined);
        const pb = (parentsOf.get(b.id) ?? [])
          .map((pid) => positions.get(pid)?.y)
          .filter((v): v is number => v !== undefined);
        const ya = pa.length ? pa.reduce((s, v) => s + v, 0) / pa.length : 0;
        const yb = pb.length ? pb.reduce((s, v) => s + v, 0) / pb.length : 0;
        if (Math.abs(ya - yb) > 1) return ya - yb;
        return a.integrity_score - b.integrity_score;
      });
    }

    const colHeight = (col.length - 1) * ROW_PITCH;
    const startY = (totalHeight - colHeight) / 2;
    col.forEach((node, idx) => {
      positions.set(node.id, {
        x: hop * COLUMN_PITCH,
        y: startY + idx * ROW_PITCH,
      });
    });
  }

  const headerY = -54;
  const headers: HopHeaderNode[] = hopsPresent.map((hop) => {
    let label = `HOP ${hop}`;
    if (hop === 0) {
      label = mode === "bibliography" ? "HOP 0 · YOUR DRAFT" : "HOP 0 · SOURCE";
    } else if (mode === "bibliography" && hop === 1) {
      label = "HOP 1 · DIRECT REFS";
    }
    return {
      id: `__header_hop_${hop}`,
      type: "hopHeader",
      position: { x: hop * COLUMN_PITCH, y: headerY },
      data: { label },
      draggable: false,
      selectable: false,
      focusable: false,
    };
  });

  return { positions, headers };
}

function GraphCanvasInner({
  mode,
  nodes,
  edges,
  playbackHop,
  selectedNodeId,
  selectedEdgeId,
  focusRequest,
  onSelectNode,
  onSelectEdge,
}: GraphCanvasProps) {
  const { zoomIn, zoomOut, fitView, setCenter } = useReactFlow();
  const [riskOnly, setRiskOnly] = useState(false);
  const [showHint, setShowHint] = useState(true);

  // Filter to risk paths if toggled (keeps root, retracted, simulated, contradicting, & integrity < 75 + their connectors)
  const { visibleNodes, visibleEdges } = useMemo(() => {
    if (!riskOnly || nodes.length <= 14) {
      return { visibleNodes: nodes, visibleEdges: edges };
    }
    const keepIds = new Set<string>();
    for (const n of nodes) {
      if (
        n.hop === 0 ||
        n.is_retracted ||
        n.is_simulated_retracted ||
        n.has_expression_of_concern ||
        n.integrity_score < 75 ||
        n.id === selectedNodeId
      ) {
        keepIds.add(n.id);
      }
    }
    for (const e of edges) {
      if (e.stance_label === "contradicts" || e.is_top_attention) {
        keepIds.add(e.source);
        keepIds.add(e.target);
      }
    }
    // Pull in ancestors along edges leading to kept nodes so graph stays connected
    for (let pass = 0; pass < 3; pass++) {
      for (const e of edges) {
        if (keepIds.has(e.target)) keepIds.add(e.source);
      }
    }
    // Ensure at least 10 nodes remain for context
    if (keepIds.size < 10) {
      for (const n of nodes.slice(0, 12)) keepIds.add(n.id);
    }
    return {
      visibleNodes: nodes.filter((n) => keepIds.has(n.id)),
      visibleEdges: edges.filter(
        (e) => keepIds.has(e.source) && keepIds.has(e.target),
      ),
    };
  }, [nodes, edges, riskOnly, selectedNodeId]);

  const { positions, headers } = useMemo(
    () => buildHopColumnLayout(visibleNodes, visibleEdges, mode),
    [visibleNodes, visibleEdges, mode],
  );

  // Determine which edge to highlight in cobalt (--hl):
  // If a node is selected, highlight its strongest incoming attention edge; else the graph's top attention edge.
  const highlightedEdgeId = useMemo(() => {
    if (selectedEdgeId) return selectedEdgeId;
    if (selectedNodeId) {
      const incoming = visibleEdges
        .filter((e) => e.target === selectedNodeId || e.citing_id === selectedNodeId)
        .sort((a, b) => b.attention_weight - a.attention_weight);
      if (incoming.length > 0 && incoming[0].attention_weight >= 0.05) {
        return incoming[0].id;
      }
    }
    const top = visibleEdges.find((e) => e.is_top_attention);
    return top?.id ?? null;
  }, [visibleEdges, selectedNodeId, selectedEdgeId]);

  const flowNodes = useMemo<(PaperFlowNode | HopHeaderNode)[]>(() => {
    const hopIdx = Math.max(0, Math.min(3, playbackHop));
    const paperFlowNodes: PaperFlowNode[] = visibleNodes.map((n) => {
      const pos = positions.get(n.id) ?? { x: n.hop * COLUMN_PITCH, y: 0 };
      const displayScore = n.per_hop_scores[hopIdx] ?? n.integrity_score;
      return {
        id: n.id,
        type: "paperNode",
        position: pos,
        draggable: false,
        data: {
          paperId: n.id,
          shortLabel: n.short_label,
          fullTitle: n.title,
          hop: n.hop,
          role: n.role,
          displayScore,
          hop0Score: n.per_hop_scores[0] ?? n.integrity_score,
          playbackHop: hopIdx,
          isRetracted: n.is_retracted,
          hasExpressionOfConcern: n.has_expression_of_concern,
          isSimulatedRetracted: n.is_simulated_retracted,
          scoreDelta: n.score_delta,
          isSelected: n.id === selectedNodeId,
        },
      };
    });
    return [...headers, ...paperFlowNodes];
  }, [visibleNodes, positions, headers, playbackHop, selectedNodeId]);

  const flowEdges = useMemo<CitationFlowEdge[]>(() => {
    return visibleEdges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      type: "citationEdge",
      zIndex: e.id === highlightedEdgeId ? 20 : e.stance_label === "contradicts" ? 10 : 1,
      data: {
        stanceLabel: e.stance_label,
        stanceSource: e.stance_source,
        attentionWeight: e.attention_weight,
        isHighlighted: e.id === highlightedEdgeId,
        isSelected: e.id === selectedEdgeId,
      },
    }));
  }, [visibleEdges, highlightedEdgeId, selectedEdgeId]);

  // Smooth pan & zoom when a DOI chip or upstream risk row requests focus
  useEffect(() => {
    if (!focusRequest) return;
    const pos = positions.get(focusRequest.nodeId);
    if (!pos) return;
    setCenter(pos.x + 86, pos.y + 27, { zoom: 1.05, duration: 350 });
  }, [focusRequest, positions, setCenter]);

  const handleFit = useCallback(() => {
    fitView({ padding: 0.18, duration: 250 });
  }, [fitView]);

  const hopsCount = new Set(visibleNodes.map((n) => n.hop)).size;

  return (
    <div
      className="relative flex-1 min-h-[420px] dot-grid-canvas overflow-hidden"
      aria-label={`Citation contagion graph, ${visibleNodes.length} papers across ${hopsCount} hops`}
    >
      {/* Shared SVG marker definitions inheriting ui.md CSS variables */}
      <svg className="absolute h-0 w-0 pointer-events-none" aria-hidden="true">
        <defs>
          {[
            { id: "epicite-arrow-mu", color: "var(--mu)" },
            { id: "epicite-arrow-bd", color: "var(--bd)" },
            { id: "epicite-arrow-comp", color: "var(--comp)" },
            { id: "epicite-arrow-hl", color: "var(--hl)" },
          ].map((m) => (
            <marker
              key={m.id}
              id={m.id}
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 1 1.5 L 9 5 L 1 8.5 z" style={{ fill: m.color }} />
            </marker>
          ))}
        </defs>
      </svg>

      <ReactFlow
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        onNodeClick={(_evt, node) => {
          if (node.type === "paperNode") {
            setShowHint(false);
            onSelectNode(node.id);
          }
        }}
        onEdgeClick={(_evt, edge) => {
          setShowHint(false);
          onSelectEdge(edge.id);
        }}
        fitView
        fitViewOptions={{ padding: 0.16, maxZoom: 1.05 }}
        minZoom={0.35}
        maxZoom={1.7}
        proOptions={{ hideAttribution: true }}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable
        className="!bg-transparent"
      />

      {/* Unobtrusive onboarding hint pill (auto-hides on first node click) */}
      {showHint && (
        <div className="no-print epicite-fade-up absolute top-4 left-4 z-10 max-w-[360px] rounded-[10px] border border-bd bg-sf px-3 py-2 flex items-center gap-2 text-[11.5px] text-mu">
          <Info className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--hlT)" }} aria-hidden="true" />
          <span>Tip: Click any node to inspect GNN layers or simulate its retraction.</span>
          <button
            type="button"
            onClick={() => setShowHint(false)}
            aria-label="Dismiss tip"
            className="ml-1 shrink-0 rounded-[5px] p-0.5 text-mu hover:text-tx"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Top-right Zoom & Fit controls (ui.md §5.4) */}
      <div className="no-print absolute top-4 right-4 z-10 flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => zoomIn({ duration: 200 })}
          aria-label="Zoom in"
          className="h-9 w-9 rounded-[9px] border border-bd bg-sf flex items-center justify-center text-tx hover:border-mu transition-colors"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => zoomOut({ duration: 200 })}
          aria-label="Zoom out"
          className="h-9 w-9 rounded-[9px] border border-bd bg-sf flex items-center justify-center text-tx hover:border-mu transition-colors"
        >
          <Minus className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={handleFit}
          aria-label="Fit graph to view"
          title="Fit view"
          className="h-9 w-9 rounded-[9px] border border-bd bg-sf flex items-center justify-center text-tx hover:border-mu transition-colors"
        >
          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Bottom-left Legend + Dense Graph Filter (ui.md §5.4) */}
      <div className="absolute bottom-4 left-4 z-10 flex flex-wrap items-center gap-2">
        <div className="rounded-[10px] border border-bd bg-sf px-3 py-2 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11px] font-medium">
          {[
            { label: "Compromised", color: "var(--compT)", dot: "var(--comp)" },
            { label: "Contested", color: "var(--contT)", dot: "var(--cont)" },
            { label: "Watchlist", color: "var(--watchT)", dot: "var(--watch)" },
            { label: "Verified", color: "var(--verT)", dot: "var(--ver)" },
          ].map((item) => (
            <span
              key={item.label}
              className="inline-flex items-center gap-1.5"
              style={{ color: item.color }}
            >
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: item.dot }}
              />
              {item.label}
            </span>
          ))}

          <span className="h-3 w-px bg-bd" aria-hidden="true" />

          <span className="inline-flex items-center gap-1.5 text-mu">
            <span
              aria-hidden="true"
              className="inline-block w-3.5 border-t-[1.5px]"
              style={{ borderColor: "var(--mu)" }}
            />
            Supports
          </span>
          <span className="inline-flex items-center gap-1.5 text-mu">
            <span
              aria-hidden="true"
              className="inline-block w-3.5 border-t-[2px] border-dashed"
              style={{ borderColor: "var(--comp)" }}
            />
            Contradicts
          </span>
        </div>

        {nodes.length > 14 && (
          <div className="no-print inline-flex items-center rounded-[10px] border border-bd bg-sf2 p-[3px] text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setRiskOnly(false)}
              aria-pressed={!riskOnly}
              className={`h-[26px] rounded-[7px] px-2.5 transition-colors ${
                !riskOnly ? "bg-ac text-onac" : "text-mu hover:text-tx"
              }`}
            >
              All ({nodes.length})
            </button>
            <button
              type="button"
              onClick={() => setRiskOnly(true)}
              aria-pressed={riskOnly}
              className={`h-[26px] rounded-[7px] px-2.5 transition-colors ${
                riskOnly ? "bg-ac text-onac" : "text-mu hover:text-tx"
              }`}
            >
              Risk paths
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function GraphCanvas(props: GraphCanvasProps) {
  return (
    <ReactFlowProvider>
      <GraphCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
