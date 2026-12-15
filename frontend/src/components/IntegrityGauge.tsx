"use client";

import { TIER_CSS_VARS, TIER_LABEL, tierOf, type Tier } from "@/lib/tier";
import { useTweenedNumber } from "@/lib/useTweenedNumber";

interface IntegrityGaugeProps {
  score: number;
  size?: number;
  strokeWidth?: number;
  animateOnMount?: boolean;
}

export function IntegrityGauge({
  score,
  size = 52,
  strokeWidth = 6,
  animateOnMount = false,
}: IntegrityGaugeProps) {
  const clampedTarget = Math.max(0, Math.min(100, score));
  const animatedValue = useTweenedNumber(clampedTarget, {
    durationMs: animateOnMount ? 520 : 380,
    startFromZero: animateOnMount,
  });
  const clampedDisplay = Math.max(0, Math.min(100, Math.round(animatedValue)));
  const tier = tierOf(clampedTarget);
  const vars = TIER_CSS_VARS[tier];
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - animatedValue / 100);

  return (
    <div
      role="img"
      aria-label={`Integrity ${Math.round(clampedTarget)} of 100`}
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          style={{ stroke: "var(--sf2)", strokeWidth }}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{
            stroke: vars.ink,
            strokeWidth,
            transition: "stroke 200ms ease-out",
          }}
        />
      </svg>
      <span
        className="absolute font-mono text-[15px] font-semibold leading-none tabular-nums"
        style={{ color: "var(--txT)" }}
      >
        {clampedDisplay}
      </span>
    </div>
  );
}

interface TierPillProps {
  tier: Tier;
  size?: "sm" | "md";
}

export function TierPill({ tier, size = "md" }: TierPillProps) {
  const vars = TIER_CSS_VARS[tier];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-sans font-semibold leading-none whitespace-nowrap transition-colors duration-200 ${
        size === "sm" ? "px-2.5 py-[3px] text-[11px]" : "px-2.5 py-1 text-[12px]"
      }`}
      style={{
        backgroundColor: vars.soft,
        color: vars.text,
        border: `1px solid ${vars.ink}`,
      }}
    >
      <span
        aria-hidden="true"
        className="h-2 w-2 rounded-full shrink-0"
        style={{ backgroundColor: "currentColor" }}
      />
      <span>{TIER_LABEL[tier]}</span>
    </span>
  );
}
