import { TIER_CSS_VARS, TIER_LABEL, tierOf, type Tier } from "@/lib/tier";

interface IntegrityGaugeProps {
  score: number;
  size?: number;
  strokeWidth?: number;
}

export function IntegrityGauge({
  score,
  size = 52,
  strokeWidth = 6,
}: IntegrityGaugeProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const tier = tierOf(clamped);
  const vars = TIER_CSS_VARS[tier];
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);

  return (
    <div
      role="img"
      aria-label={`Integrity ${clamped} of 100`}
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
            transition: "stroke-dashoffset 400ms ease-out, stroke 200ms ease-out",
          }}
        />
      </svg>
      <span
        className="absolute font-mono text-[15px] font-semibold leading-none"
        style={{ color: "var(--txT)" }}
      >
        {clamped}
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
      className={`inline-flex items-center gap-1.5 rounded-full font-sans font-semibold leading-none whitespace-nowrap ${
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
