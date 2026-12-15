"use client";

import { memo } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type Edge,
  type EdgeProps,
} from "@xyflow/react";

import type { StanceLabel, StanceSource } from "@/lib/types";

export interface CitationFlowEdgeData extends Record<string, unknown> {
  stanceLabel: StanceLabel;
  stanceSource: StanceSource;
  attentionWeight: number;
  isHighlighted: boolean;
  isSelected: boolean;
}

export type CitationFlowEdge = Edge<CitationFlowEdgeData, "citationEdge">;

function CitationEdgeLineInner({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps<CitationFlowEdge>) {
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    curvature: 0.32,
  });

  const stance = data?.stanceLabel ?? "neutral";
  const sourceKind = data?.stanceSource ?? "metadata_fallback";
  const attention = data?.attentionWeight ?? 0;
  const isHighlighted = Boolean(data?.isHighlighted || data?.isSelected);
  const isContradicts = stance === "contradicts";

  let strokeColor = "var(--bd)";
  let strokeWidth = 1.5;
  let strokeDasharray: string | undefined;
  let markerEnd = "url(#epicite-arrow-bd)";

  if (isHighlighted) {
    strokeColor = "var(--hl)";
    strokeWidth = 3.5;
    markerEnd = "url(#epicite-arrow-hl)";
  } else if (isContradicts) {
    strokeColor = "var(--comp)";
    strokeWidth = 2;
    strokeDasharray = "6 4";
    markerEnd = "url(#epicite-arrow-comp)";
  } else if (stance === "supports" && sourceKind !== "metadata_fallback") {
    strokeColor = "var(--mu)";
    strokeWidth = 1.5;
    markerEnd = "url(#epicite-arrow-mu)";
  }

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        interactionWidth={18}
        style={{
          stroke: strokeColor,
          strokeWidth,
          strokeDasharray,
          transition: "stroke 200ms ease-out, stroke-width 200ms ease-out",
        }}
      />

      {/* Subtle animated flow overlay for highest-attention contagion path (ui.md §7) */}
      {isHighlighted && (
        <path
          d={edgePath}
          fill="none"
          className="epicite-attn-flow pointer-events-none"
          style={{
            stroke: "var(--onac)",
            strokeWidth: 1.5,
            opacity: 0.45,
          }}
        />
      )}

      {isHighlighted && attention >= 0.05 && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              backgroundColor: "var(--hl)",
              color: "var(--onac)",
            }}
            className="nodrag nopan pointer-events-none rounded-full px-2 py-[3px] font-mono text-[11px] font-semibold leading-none"
          >
            α {attention.toFixed(2).replace(/^0/, "")}
          </div>
        </EdgeLabelRenderer>
      )}

      {!isHighlighted && isContradicts && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              backgroundColor: "var(--sf)",
              color: "var(--compT)",
              border: "1px solid var(--comp)",
            }}
            className="nodrag nopan pointer-events-none rounded-full px-2 py-[2px] font-sans text-[11px] font-semibold leading-none"
          >
            contradicts
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const CitationEdgeLine = memo(CitationEdgeLineInner);
