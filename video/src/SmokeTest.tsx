import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { UI_TOKENS, dotGridBackground } from "./theme";

export const EpiCiteMarkSvg: React.FC<{ size?: number; mode?: "dark" | "light" }> = ({
  size = 44,
  mode = "dark",
}) => {
  const t = UI_TOKENS[mode];
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none">
      <line x1="7" y1="14" x2="21" y2="7" stroke={t.mu} strokeWidth="2" strokeLinecap="round" />
      <line x1="7" y1="14" x2="21" y2="21" stroke={t.mu} strokeWidth="2" strokeLinecap="round" />
      <circle cx="7" cy="14" r="4" fill={t.comp} />
      <circle cx="21" cy="7" r="3.6" fill={t.cont} />
      <circle cx="21" cy="21" r="3.6" fill={t.ver} />
    </svg>
  );
};

export const SmokeTest: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = UI_TOKENS.dark;

  const reveal = spring({ frame, fps, config: { damping: 22, stiffness: 120 } });
  const opacity = interpolate(frame, [0, 14], [0, 1], { extrapolateRight: "clamp" });

  return (
    <AbsoluteFill
      style={{
        ...dotGridBackground("dark"),
        alignItems: "center",
        justifyContent: "center",
        fontFamily: UI_TOKENS.fonts.sans,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 18,
          opacity,
          transform: `translateY(${interpolate(reveal, [0, 1], [18, 0])}px)`,
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 10,
            padding: "8px 18px",
            borderRadius: UI_TOKENS.radii.pill,
            backgroundColor: t.sf,
            border: `1px solid ${t.bd}`,
            fontFamily: UI_TOKENS.fonts.mono,
            fontSize: 16,
            color: t.verT,
          }}
        >
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: 999,
              backgroundColor: t.ver,
            }}
          />
          64,752 retractions indexed · PyTorch 2.15.0
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <EpiCiteMarkSvg size={64} mode="dark" />
          <span
            style={{
              fontFamily: UI_TOKENS.fonts.serif,
              fontSize: 82,
              fontWeight: 600,
              letterSpacing: "-0.02em",
              color: t.tx,
            }}
          >
            EpiCite
          </span>
        </div>

        <div
          style={{
            fontFamily: UI_TOKENS.fonts.sans,
            fontSize: 22,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
            color: t.mu,
            fontWeight: 600,
          }}
        >
          Epidemiology for Scientific Citations
        </div>
      </div>
    </AbsoluteFill>
  );
};
