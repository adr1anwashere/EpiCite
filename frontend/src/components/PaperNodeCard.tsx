"use client";

import { memo } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";

import { TIER_CSS_VARS, tierOf } from "@/lib/tier";
import { useTweenedNumber } from "@/lib/useTweenedNumber";

export interface PaperFlowNodeData extends Record<string, unknown> {
  paperId: string;
  shortLabel: string;
  fullTitle: string;
  hop: number;
  role: "root" | "draft" | "upstream" | "downstream";
  displayScore: number;
  hop0Score: number;
  playbackHop: number;
  isRetracted: boolean;
  hasExpressionOfConcern: boolean;
  isSimulatedRetracted: boolean;
  scoreDelta: number | null;
  isSelected: boolean;
}

export type PaperFlowNode = Node<PaperFlowNodeData, "paperNode">;

function PaperNodeCardInner({ data }: NodeProps<PaperFlowNode>) {
  const staggerMs = Math.max(0, data.hop) * 65;
  const tweenedScore = useTweenedNumber(data.displayScore, {
    durationMs: 380,
    delayMs: staggerMs,
  });
  const scoreRounded = Math.max(0, Math.min(100, Math.round(tweenedScore)));
  const targetRounded = Math.max(
    0,
    Math.min(100, Math.round(data.displayScore)),
  );
  const tier = data.isSimulatedRetracted ? "comp" : tierOf(targetRounded);
  const vars = TIER_CSS_VARS[tier];

  let subLabel = `Hop ${data.hop}`;
  let subIsDanger = false;
  if (data.isSimulatedRetracted) {
    subLabel = "Simulated retraction";
    subIsDanger = true;
  } else if (data.role === "draft") {
    subLabel = "Draft · Source";
  } else if (data.isRetracted && data.hop === 0) {
    subLabel = "Retracted · Root";
    subIsDanger = true;
  } else if (data.isRetracted) {
    subLabel = `Retracted · Hop ${data.hop}`;
    subIsDanger = true;
  } else if (data.hasExpressionOfConcern) {
    subLabel = `Concern · Hop ${data.hop}`;
    subIsDanger = true;
  } else if (data.hop === 0) {
    subLabel = "Root · Source";
  }

  const showDelta =
    data.scoreDelta !== null &&
    !data.isSimulatedRetracted &&
    data.scoreDelta <= -1;

  // Trigger a single subtle contagion ripple when a node is actively hit during Hop Playback or What-If
  const degradedAtCurrentHop =
    data.hop0Score - data.displayScore >= 10 ||
    data.isSimulatedRetracted ||
    showDelta;
  const rippleKey = degradedAtCurrentHop
    ? `${data.playbackHop}-${Math.round(data.displayScore)}-${data.isSimulatedRetracted ? 1 : 0}`
    : null;

  return (
    <div
      className="relative group"
      title={`${data.fullTitle} — Integrity ${targetRounded}/100`}
    >
      {/* Single expanding contagion ripple when score degrades (ui.md §7) */}
      {rippleKey && (
        <div
          key={rippleKey}
          aria-hidden="true"
          className="epicite-ripple-ring pointer-events-none absolute inset-0 rounded-[11px]"
          style={{
            border: `2px solid ${vars.ink}`,
            animationDelay: `${staggerMs}ms`,
          }}
        />
      )}

      {/* Selected outer ring (ui.md §5.4: extra 2.5px --hl ring, offset 5px, radius 15px) */}
      {data.isSelected && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-[5px] rounded-[15px] transition-opacity duration-150"
          style={{ border: "2.5px solid var(--hl)" }}
        />
      )}

      {/* What-If drop delta pill staggered by hop (ui.md §7) */}
      {showDelta && (
        <div
          key={`delta-${Math.round(data.scoreDelta!)}`}
          className="epicite-delta-pop pointer-events-none absolute -top-6 right-1 rounded-full px-2 py-[2px] font-mono text-[11px] font-semibold leading-none tabular-nums"
          style={{
            backgroundColor: "var(--compS)",
            color: "var(--compT)",
            border: "1px solid var(--comp)",
            animationDelay: `${staggerMs}ms`,
          }}
        >
          −{Math.abs(Math.round(data.scoreDelta!))}
        </div>
      )}

      <div
        className="w-[172px] h-[54px] rounded-[11px] px-3 flex items-center justify-between gap-2 transition-[border-color,background-color,transform] duration-200 cursor-pointer group-hover:-translate-y-[1px]"
        style={{
          backgroundColor: "var(--sf)",
          border: `2px ${data.isSimulatedRetracted ? "dashed" : "solid"} ${vars.ink}`,
        }}
      >
        <Handle
          type="target"
          position={Position.Left}
          className="!w-1.5 !h-1.5 !border-0 !bg-transparent !left-0"
        />

        <div className="min-w-0 flex-1 flex flex-col gap-0.5">
          <div className="truncate font-sans text-[12.5px] font-semibold leading-tight text-tx">
            {data.shortLabel}
          </div>
          <div
            className="truncate font-sans text-[11px] font-medium leading-tight"
            style={{ color: subIsDanger ? "var(--compT)" : "var(--mu)" }}
          >
            {subLabel}
          </div>
        </div>

        <div
          className="relative h-[30px] w-[30px] shrink-0 rounded-full flex items-center justify-center font-mono text-[12px] font-semibold tabular-nums transition-colors duration-200"
          style={{
            backgroundColor: vars.soft,
            color: vars.text,
            border: `1.5px solid ${vars.ink}`,
          }}
        >
          <span className={data.isSimulatedRetracted ? "line-through" : undefined}>
            {scoreRounded}
          </span>
        </div>

        <Handle
          type="source"
          position={Position.Right}
          className="!w-1.5 !h-1.5 !border-0 !bg-transparent !right-0"
        />
      </div>
    </div>
  );
}

export const PaperNodeCard = memo(PaperNodeCardInner);

export interface HopHeaderNodeData extends Record<string, unknown> {
  label: string;
}

export type HopHeaderNode = Node<HopHeaderNodeData, "hopHeader">;

function HopHeaderNodeInner({ data }: NodeProps<HopHeaderNode>) {
  return (
    <div className="pointer-events-none select-none w-[172px] text-center font-sans text-[11px] font-bold uppercase tracking-[0.08em] text-mu">
      {data.label}
    </div>
  );
}

export const HopHeaderNodeCard = memo(HopHeaderNodeInner);
