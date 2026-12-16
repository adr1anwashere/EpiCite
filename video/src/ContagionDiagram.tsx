import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { UI_TOKENS } from "./theme";

/**
 * Animated ui.md-native Paper A -> Paper B -> Paper C contagion diagram
 * Shown during Act 1a (2.5s -> 25.7s) while explaining hidden multi-hop retraction contagion.
 */
export const ContagionDiagram: React.FC<{ startSec: number }> = ({ startSec }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = UI_TOKENS.dark;
  const localSec = frame / fps - startSec;

  // Reveal milestones matched to Act 1a narration:
  // 0s..10s: Zotero 1-hop view (Paper A looks Verified 88)
  // 10.5s: "blind one hop deeper" -> Paper B & Paper C appear
  // 18.5s: "quietly retracted years later for image fabrication" -> Paper C turns Compromised & contagion ripples back!
  const showChain = spring({
    frame: Math.max(0, Math.round((localSec - 10.2) * fps)),
    fps,
    config: { damping: 22, stiffness: 120 },
  });

  const retractProgress = interpolate(localSec, [17.8, 19.6], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const rippleToB = interpolate(localSec, [19.4, 20.8], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const rippleToA = interpolate(localSec, [20.6, 22.0], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const scoreA = Math.round(interpolate(rippleToA, [0, 1], [88, 21]));
  const scoreB = Math.round(interpolate(rippleToB, [0, 1], [84, 14]));
  const scoreC = Math.round(interpolate(retractProgress, [0, 1], [79, 6]));

  const tierOf = (s: number) =>
    s < 25
      ? { ink: t.comp, soft: t.compS, text: t.compT, label: "Compromised" }
      : s < 50
        ? { ink: t.cont, soft: t.contS, text: t.contT, label: "Contested" }
        : s < 75
          ? { ink: t.watch, soft: t.watchS, text: t.watchT, label: "Watchlist" }
          : { ink: t.ver, soft: t.verS, text: t.verT, label: "Verified" };

  const tA = tierOf(scoreA);
  const tB = tierOf(scoreB);
  const tC = tierOf(scoreC);

  const NodeCard: React.FC<{
    title: string;
    sub: string;
    score: number;
    tier: ReturnType<typeof tierOf>;
    hop: string;
    opacity?: number;
    alertTag?: string;
  }> = ({ title, sub, score, tier, hop, opacity = 1, alertTag }) => (
    <div
      style={{
        opacity,
        width: 248,
        padding: "16px 18px",
        borderRadius: UI_TOKENS.radii.node,
        backgroundColor: t.sf,
        border: `2px solid ${tier.ink}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        position: "relative",
      }}
    >
      <div>
        <div
          style={{
            fontFamily: UI_TOKENS.fonts.mono,
            fontSize: 11,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            color: t.mu,
            marginBottom: 4,
          }}
        >
          {hop}
        </div>
        <div
          style={{
            fontFamily: UI_TOKENS.fonts.serif,
            fontSize: 21,
            fontWeight: 600,
            color: t.tx,
            lineHeight: 1.15,
          }}
        >
          {title}
        </div>
        <div
          style={{
            fontFamily: UI_TOKENS.fonts.sans,
            fontSize: 12.5,
            color: alertTag ? t.compT : t.mu,
            fontWeight: alertTag ? 600 : 500,
            marginTop: 4,
          }}
        >
          {alertTag ?? sub}
        </div>
      </div>

      <div
        style={{
          width: 48,
          height: 48,
          borderRadius: 999,
          backgroundColor: tier.soft,
          border: `1.8px solid ${tier.ink}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: UI_TOKENS.fonts.mono,
          fontSize: 18,
          fontWeight: 600,
          color: tier.text,
          flexShrink: 0,
        }}
      >
        {score}
      </div>
    </div>
  );

  const EdgeArrow: React.FC<{ active: number; label: string }> = ({ active, label }) => (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        width: 92,
        opacity: showChain,
      }}
    >
      <div
        style={{
          fontFamily: UI_TOKENS.fonts.mono,
          fontSize: 11,
          color: active > 0.3 ? t.compT : t.mu,
          marginBottom: 6,
          letterSpacing: "0.04em",
        }}
      >
        {label}
      </div>
      <div
        style={{
          width: "100%",
          height: 2.5,
          backgroundColor: active > 0.3 ? t.comp : t.bd,
          position: "relative",
        }}
      >
        <div
          style={{
            position: "absolute",
            left: 0,
            top: -4.5,
            width: 0,
            height: 0,
            borderTop: "6px solid transparent",
            borderBottom: "6px solid transparent",
            borderRight: `9px solid ${active > 0.3 ? t.comp : t.mu}`,
          }}
        />
      </div>
    </div>
  );

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        padding: "36px 40px",
        borderRadius: UI_TOKENS.radii.ring,
        backgroundColor: "rgba(24, 28, 38, 0.72)",
        border: `1px solid ${t.bd}`,
      }}
    >
      <div
        style={{
          fontFamily: UI_TOKENS.fonts.sans,
          fontSize: 12,
          fontWeight: 700,
          letterSpacing: "0.1em",
          textTransform: "uppercase",
          color: t.mu,
          marginBottom: 10,
        }}
      >
        {localSec < 10.2
          ? "Standard 1-Hop Lookup (Zotero / Crossref)"
          : "Multi-Hop Citation Contagion (Hidden Depth)"}
      </div>
      <div
        style={{
          fontFamily: UI_TOKENS.fonts.serif,
          fontSize: 34,
          fontWeight: 600,
          color: t.tx,
          marginBottom: 38,
          lineHeight: 1.2,
        }}
      >
        {retractProgress > 0.4
          ? "One retracted ancestor compromises downstream science."
          : localSec >= 10.2
            ? "Existing tools go blind one hop deeper."
            : "Paper A looks clean on the surface."}
      </div>

      {/* Node Row */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-start" }}>
        <NodeCard
          hop="HOP 0 · TARGET"
          title="Paper A"
          sub={rippleToA > 0.5 ? "Compromised (−67 pts)" : "Not retracted"}
          score={scoreA}
          tier={tA}
        />
        <EdgeArrow active={rippleToA} label="cites" />
        <NodeCard
          hop="HOP 1 · UPSTREAM"
          title="Paper B"
          sub={rippleToB > 0.5 ? "Built on retracted" : "Cites Paper C"}
          score={scoreB}
          tier={tB}
          opacity={showChain}
        />
        <EdgeArrow active={rippleToB} label="relies on" />
        <NodeCard
          hop="HOP 2 · ANCESTOR"
          title="Paper C"
          sub="Foundational claim"
          alertTag={retractProgress > 0.35 ? "Retracted · Image Fab." : undefined}
          score={scoreC}
          tier={tC}
          opacity={showChain}
        />
      </div>

      {/* Bottom status caption inside card */}
      <div
        style={{
          marginTop: 34,
          display: "flex",
          alignItems: "center",
          gap: 12,
          fontFamily: UI_TOKENS.fonts.mono,
          fontSize: 13.5,
          color: rippleToA > 0.5 ? t.compT : t.mu,
        }}
      >
        <span
          style={{
            padding: "5px 12px",
            borderRadius: 999,
            backgroundColor: rippleToA > 0.5 ? t.compS : t.sf2,
            border: `1px solid ${rippleToA > 0.5 ? t.comp : t.bd}`,
            color: rippleToA > 0.5 ? t.compT : t.mu,
            fontWeight: 600,
          }}
        >
          {rippleToA > 0.5 ? "● Contagion Cascade Detected" : "○ 1-Hop Blind Spot"}
        </span>
        <span>
          {rippleToA > 0.5
            ? "EpiGNN propagates epistemic risk across up to 3 citation hops"
            : "Paper A itself is never flagged by single-paper retraction checks"}
        </span>
      </div>
    </div>
  );
};
