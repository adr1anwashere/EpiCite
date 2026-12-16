import React from "react";
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { UI_TOKENS } from "./theme";
import cutlist from "./cutlist.json";

type CaptionItem = {
  act: number;
  startSec: number;
  endSec: number;
  text: string;
};

export const SubtitleBar: React.FC<{ liftUp?: boolean }> = ({ liftUp = false }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const nowSec = frame / fps;
  const t = UI_TOKENS.dark;

  const active = (cutlist.captions as CaptionItem[]).find(
    (c) => nowSec >= c.startSec - 0.08 && nowSec <= c.endSec + 0.14
  );
  if (!active) return null;

  const fadeIn = interpolate(nowSec, [active.startSec - 0.08, active.startSec + 0.08], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const fadeOut = interpolate(nowSec, [active.endSec, active.endSec + 0.14], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: liftUp ? 114 : 28,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
        zIndex: 80,
        opacity: Math.min(fadeIn, fadeOut),
      }}
    >
      <div
        style={{
          maxWidth: 1080,
          padding: "10px 22px",
          borderRadius: UI_TOKENS.radii.card,
          backgroundColor: "rgba(24, 28, 38, 0.90)",
          border: `1px solid ${t.bd}`,
          boxShadow: t.modalShadow,
          fontFamily: UI_TOKENS.fonts.sans,
          fontSize: 22,
          fontWeight: 500,
          lineHeight: 1.35,
          color: t.tx,
          textAlign: "center",
          letterSpacing: "-0.005em",
        }}
      >
        {active.text}
      </div>
    </div>
  );
};
