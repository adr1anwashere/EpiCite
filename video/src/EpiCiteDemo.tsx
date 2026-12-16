import React from "react";
import {
  AbsoluteFill,
  Audio,
  OffthreadVideo,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { UI_TOKENS, dotGridBackground } from "./theme";
import { EpiCiteMarkSvg } from "./SmokeTest";
import { ContagionDiagram } from "./ContagionDiagram";
import { SubtitleBar } from "./SubtitleBar";
import cutlist from "./cutlist.json";

type ClipEntry = {
  id: string;
  act: number;
  timelineStartSec: number;
  timelineEndSec: number;
  durationSec: number;
};

const CLIPS = cutlist.clips as ClipEntry[];

/** Plays the exact active talking-head camera clip in sync with master_mix.wav */
const SpeakerVideoTrack: React.FC = () => {
  const { fps } = useVideoConfig();
  return (
    <>
      {CLIPS.map((c) => {
        const from = Math.round(c.timelineStartSec * fps);
        const dur = Math.max(1, Math.round(c.durationSec * fps) + 4);
        return (
          <Sequence key={c.id} from={from} durationInFrames={dur} layout="none">
            <OffthreadVideo
              src={staticFile(`media/aroll/${c.id}.mp4`)}
              muted
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                objectPosition: "50% 35%",
              }}
            />
          </Sequence>
        );
      })}
    </>
  );
};

/** Small monospaced editorial callout badge strictly matching ui.md tokens */
const CalloutPill: React.FC<{
  visible: boolean;
  label: string;
  value: string;
  variant?: "cobalt" | "ver" | "comp" | "watch";
  top?: number;
  right?: number;
  left?: number;
}> = ({ visible, label, value, variant = "cobalt", top = 26, right, left }) => {
  if (!visible) return null;
  const t = UI_TOKENS.dark;
  const palette = {
    cobalt: { bg: t.acs, bd: t.ac, dot: t.ac, tx: t.ac },
    ver: { bg: t.verS, bd: t.ver, dot: t.ver, tx: t.verT },
    comp: { bg: t.compS, bd: t.comp, dot: t.comp, tx: t.compT },
    watch: { bg: t.watchS, bd: t.watch, dot: t.watch, tx: t.watchT },
  }[variant];

  return (
    <div
      style={{
        position: "absolute",
        top,
        right,
        left,
        zIndex: 70,
        display: "inline-flex",
        alignItems: "center",
        gap: 10,
        padding: "9px 16px",
        borderRadius: UI_TOKENS.radii.pill,
        backgroundColor: palette.bg,
        border: `1.5px solid ${palette.bd}`,
        boxShadow: t.modalShadow,
      }}
    >
      <span
        style={{
          width: 9,
          height: 9,
          borderRadius: 999,
          backgroundColor: palette.dot,
        }}
      />
      <span
        style={{
          fontFamily: UI_TOKENS.fonts.sans,
          fontSize: 13,
          fontWeight: 700,
          letterSpacing: "0.07em",
          textTransform: "uppercase",
          color: t.tx,
        }}
      >
        {label}
      </span>
      <span
        style={{
          fontFamily: UI_TOKENS.fonts.mono,
          fontSize: 14,
          fontWeight: 600,
          color: palette.tx,
        }}
      >
        {value}
      </span>
    </div>
  );
};

/** Chapter indicator pill at top-left (always restrained & calm) */
const ChapterTag: React.FC<{ text: string }> = ({ text }) => {
  const t = UI_TOKENS.dark;
  return (
    <div
      style={{
        position: "absolute",
        top: 24,
        left: 34,
        zIndex: 65,
        display: "inline-flex",
        alignItems: "center",
        gap: 9,
        padding: "6px 14px",
        borderRadius: UI_TOKENS.radii.pill,
        backgroundColor: "rgba(24, 28, 38, 0.88)",
        border: `1px solid ${t.bd}`,
      }}
    >
      <EpiCiteMarkSvg size={18} mode="dark" />
      <span
        style={{
          fontFamily: UI_TOKENS.fonts.mono,
          fontSize: 12,
          fontWeight: 600,
          letterSpacing: "0.06em",
          textTransform: "uppercase",
          color: t.mu,
        }}
      >
        {text}
      </span>
    </div>
  );
};

/** Browser-framed live app B-roll container with smooth spring camera zoom */
const AppStage: React.FC<{
  children: React.ReactNode;
  zoom?: number;
  originX?: string;
  originY?: string;
  borderTone?: "dark" | "light";
}> = ({ children, zoom = 1, originX = "50%", originY = "50%", borderTone = "dark" }) => {
  const t = UI_TOKENS[borderTone];
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "54px 44px 72px",
      }}
    >
      <div
        style={{
          width: 1520,
          height: 950,
          borderRadius: UI_TOKENS.radii.node,
          overflow: "hidden",
          border: `1.5px solid ${t.bd}`,
          backgroundColor: t.bg,
          boxShadow: UI_TOKENS.dark.modalShadow,
          position: "relative",
        }}
      >
        <div
          style={{
            width: "100%",
            height: "100%",
            transform: `scale(${zoom})`,
            transformOrigin: `${originX} ${originY}`,
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
};

/** Animated Closing mini-graph that "lights up the map" during 206.4s -> 222.8s */
const CloserMapVisual: React.FC<{ startSec: number }> = ({ startSec }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = UI_TOKENS.dark;
  const local = frame / fps - startSec;
  const lightUp = interpolate(local, [12.5, 14.8], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const nodes = [
    { x: 110, y: 210, label: "Root · Retracted", score: "6", color: t.comp, soft: t.compS },
    { x: 340, y: 110, label: "Hop 1 · Citing A", score: "13", color: t.comp, soft: t.compS },
    { x: 340, y: 210, label: "Hop 1 · Citing B", score: "34", color: t.cont, soft: t.contS },
    { x: 340, y: 310, label: "Hop 1 · Control", score: "84", color: t.ver, soft: t.verS },
    { x: 580, y: 140, label: "Hop 2 · Cascade", score: "18", color: t.comp, soft: t.compS },
    { x: 580, y: 260, label: "Hop 2 · Watchlist", score: "62", color: t.watch, soft: t.watchS },
  ];
  const edges = [
    [0, 1, true],
    [0, 2, false],
    [0, 3, false],
    [1, 4, true],
    [2, 5, false],
  ] as const;

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        borderRadius: UI_TOKENS.radii.ring,
        backgroundColor: "rgba(24, 28, 38, 0.80)",
        border: `1px solid ${lightUp > 0.4 ? t.ac : t.bd}`,
        padding: "30px 36px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
      }}
    >
      <div>
        <div
          style={{
            fontFamily: UI_TOKENS.fonts.mono,
            fontSize: 12,
            letterSpacing: "0.1em",
            textTransform: "uppercase",
            color: lightUp > 0.4 ? t.ac : t.mu,
            marginBottom: 8,
          }}
        >
          {lightUp > 0.4 ? "EPISTEMIC BLAST RADIUS ILLUMINATED" : "HIDDEN IN FOOTNOTES"}
        </div>
        <div
          style={{
            fontFamily: UI_TOKENS.fonts.serif,
            fontSize: 34,
            fontWeight: 600,
            color: t.tx,
            lineHeight: 1.2,
          }}
        >
          {lightUp > 0.4
            ? "Retractions should light up the map."
            : "Science moves forward when foundations hold."}
        </div>
      </div>

      <svg width="720" height="400" viewBox="0 0 720 400" style={{ alignSelf: "center" }}>
        {edges.map(([a, b, hot], idx) => {
          const na = nodes[a];
          const nb = nodes[b];
          const stroke = lightUp > 0.25 ? (hot ? t.hl : t.mu) : t.bd;
          const sw = lightUp > 0.25 && hot ? 3.5 : 1.8;
          return (
            <line
              key={idx}
              x1={na.x + 56}
              y1={na.y}
              x2={nb.x - 56}
              y2={nb.y}
              stroke={stroke}
              strokeWidth={sw}
              strokeDasharray={hot ? undefined : "6 4"}
              opacity={0.45 + lightUp * 0.55}
            />
          );
        })}
        {nodes.map((n, i) => {
          const border = lightUp > 0.2 ? n.color : t.bd;
          const fill = lightUp > 0.2 ? t.sf : t.sf2;
          return (
            <g key={i} transform={`translate(${n.x - 68}, ${n.y - 26})`}>
              <rect
                width="136"
                height="52"
                rx="11"
                fill={fill}
                stroke={border}
                strokeWidth={lightUp > 0.2 ? 2.2 : 1.2}
              />
              <text
                x="12"
                y="23"
                fill={lightUp > 0.2 ? t.tx : t.mu}
                fontSize="11.5"
                fontFamily="Inter, sans-serif"
                fontWeight="600"
              >
                {n.label}
              </text>
              <text
                x="12"
                y="40"
                fill={lightUp > 0.2 ? n.color : t.mu}
                fontSize="11"
                fontFamily="IBM Plex Mono, monospace"
                fontWeight="600"
              >
                {lightUp > 0.2 ? `score ${n.score}` : "unindexed"}
              </text>
            </g>
          );
        })}
      </svg>

      <div
        style={{
          display: "flex",
          gap: 12,
          fontFamily: UI_TOKENS.fonts.mono,
          fontSize: 13,
          color: t.mu,
        }}
      >
        <span>64,752 Retraction Watch DOIs</span>
        <span>·</span>
        <span>Pure-PyTorch EpiGNN (0.887 ROC-AUC)</span>
        <span>·</span>
        <span style={{ color: t.ac }}>epi-cite.vercel.app</span>
      </div>
    </div>
  );
};

export const EpiCiteDemo: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const nowSec = frame / fps;
  const t = UI_TOKENS.dark;

  // Helpers for smooth zooms inside each B-roll act
  const smoothZoom = (tIn: number, tPeakEnd: number, tOut: number, maxZ: number) => {
    if (nowSec < tIn || nowSec > tOut) return 1;
    if (nowSec <= tIn + 0.8) {
      return interpolate(nowSec, [tIn, tIn + 0.8], [1, maxZ], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
    }
    if (nowSec <= tPeakEnd) return maxZ;
    return interpolate(nowSec, [tPeakEnd, tOut], [maxZ, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  };

  // Determine chapter label
  const chapterLabel =
    nowSec < 2.5
      ? ""
      : nowSec < 45.6
        ? "01 · The Citation Contagion Problem"
        : nowSec < 92.4
          ? "02 · Lesné 2006 Blast Radius & GNN Hop Playback"
          : nowSec < 132.0
            ? "03 · Live What-If Retraction Simulator"
            : nowSec < 161.5
              ? "04 · Draft Manuscript Bibliography Audit"
              : nowSec < 206.4
                ? "05 · Pure-PyTorch EpiGNN Model Card"
                : "06 · EpiCite";

  // Determine where the speaker PiP should sit during B-roll scenes
  // (Avoids covering Right Drawer Inspector, bottom Hop Playback bar, or centered Model Card)
  const isIntro = nowSec < 2.5;
  const isAct1Split = nowSec >= 2.5 && nowSec < 25.7;
  const isCloserSplit = nowSec >= 206.4 && nowSec < 222.8;
  const isOutroCard = nowSec >= 222.8;
  const isBrollPiP = !isIntro && !isAct1Split && !isCloserSplit && !isOutroCard;

  // Lift subtitles slightly during Hop Playback (77.8s..92.4s) so PlaybackBar stays 100% clear
  const liftSubs = nowSec >= 77.5 && nowSec <= 92.5;

  // PiP corner placement: top-left during Hop Playback, bottom-left everywhere else
  const pipTopLeft = nowSec >= 77.5 && nowSec <= 92.5;

  // Intro animations
  const introSpring = spring({ frame, fps, config: { damping: 22, stiffness: 110 } });
  const introOut = interpolate(nowSec, [2.1, 2.55], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  // Outro animations
  const outroLocalFrame = Math.max(0, Math.round((nowSec - 222.8) * fps));
  const outroSpring = spring({ frame: outroLocalFrame, fps, config: { damping: 22, stiffness: 100 } });
  const finalFadeOut = interpolate(frame, [durationInFrames - 18, durationInFrames], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Restrained, unclipped editorial zooms for B-Roll Acts
  const zAct1b = smoothZoom(36.2, 43.2, 44.6, 1.12);
  const zAct2Kpi = smoothZoom(55.5, 64.2, 65.4, 1.09);
  const zAct2Brief = smoothZoom(66.0, 76.2, 77.4, 1.11);
  const zAct2Hop = smoothZoom(78.2, 90.8, 92.0, 1.08);
  const act2Zoom = Math.max(zAct2Kpi, zAct2Brief, zAct2Hop);
  const act2OriginX = zAct2Brief > 1.01 ? "88%" : zAct2Hop > 1.01 ? "30%" : "44%";
  const act2OriginY = zAct2Brief > 1.01 ? "36%" : zAct2Hop > 1.01 ? "92%" : "8%";

  const zAct3Insp = smoothZoom(100.2, 108.5, 109.8, 1.12);
  const zAct3Sim = smoothZoom(118.0, 128.5, 130.0, 1.08);
  const act3Zoom = Math.max(zAct3Insp, zAct3Sim);
  const act3OriginX = zAct3Insp > 1.01 ? "92%" : "48%";
  const act3OriginY = zAct3Insp > 1.01 ? "42%" : "32%";

  const zAct4Res = smoothZoom(150.5, 159.5, 160.8, 1.10);
  const zAct5Mc = smoothZoom(178.8, 194.5, 196.2, 1.18);

  return (
    <AbsoluteFill style={{ ...dotGridBackground("dark"), opacity: finalFadeOut }}>
      {/* Single Sample-Accurate Mastered Audio Track (-14 LUFS Voice + Ducked BGM + 19 SFX) */}
      <Audio src={staticFile("media/audio/master_mix.wav")} />

      {/* =================================================================== */}
      {/* 0. INTRO TITLE CARD (0.0s -> 2.55s)                                  */}
      {/* =================================================================== */}
      {nowSec < 2.65 && (
        <AbsoluteFill
          style={{
            ...dotGridBackground("dark"),
            alignItems: "center",
            justifyContent: "center",
            opacity: introOut,
            zIndex: 50,
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 18,
              transform: `translateY(${interpolate(introSpring, [0, 1], [20, 0])}px)`,
            }}
          >
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 10,
                padding: "7px 18px",
                borderRadius: 999,
                backgroundColor: t.sf,
                border: `1px solid ${t.bd}`,
                fontFamily: UI_TOKENS.fonts.mono,
                fontSize: 15,
                color: t.verT,
              }}
            >
              <span style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: t.ver }} />
              SLAY HACKS 2026 · 64,752 RETRACTIONS INDEXED
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
              <EpiCiteMarkSvg size={68} mode="dark" />
              <span
                style={{
                  fontFamily: UI_TOKENS.fonts.serif,
                  fontSize: 88,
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
                fontSize: 21,
                fontWeight: 600,
                letterSpacing: "0.14em",
                textTransform: "uppercase",
                color: t.mu,
              }}
            >
              Epidemiology for Scientific Citations
            </div>
          </div>
        </AbsoluteFill>
      )}

      {/* =================================================================== */}
      {/* 1A. ACT 1 HOOK SPLIT-SCREEN + ANIMATED CONTAGION DIAGRAM (2.5->25.7)*/}
      {/* =================================================================== */}
      {isAct1Split && (
        <AbsoluteFill
          style={{
            padding: "76px 56px 96px",
            display: "flex",
            flexDirection: "row",
            gap: 32,
            alignItems: "stretch",
          }}
        >
          {/* Left Framed Talking Head */}
          <div
            style={{
              width: "36%",
              borderRadius: UI_TOKENS.radii.ring,
              overflow: "hidden",
              border: `1.5px solid ${t.bd}`,
              backgroundColor: t.sf,
              position: "relative",
              boxShadow: t.modalShadow,
            }}
          >
            <SpeakerVideoTrack />
            <div
              style={{
                position: "absolute",
                left: 16,
                bottom: 16,
                padding: "6px 12px",
                borderRadius: 999,
                backgroundColor: "rgba(17, 20, 27, 0.84)",
                border: `1px solid ${t.bd}`,
                fontFamily: UI_TOKENS.fonts.mono,
                fontSize: 12,
                color: t.tx,
              }}
            >
              EpiCite · Solo Build
            </div>
          </div>

          {/* Right Animated Paper A -> B -> C Diagram */}
          <div style={{ flex: 1 }}>
            <ContagionDiagram startSec={2.5} />
          </div>
        </AbsoluteFill>
      )}

      {/* =================================================================== */}
      {/* 1B. LIVE LANDING PAGE B-ROLL (25.7s -> 45.73s)                      */}
      {/* =================================================================== */}
      <Sequence from={Math.round(25.7 * fps)} durationInFrames={Math.round(20.1 * fps)}>
        <AppStage zoom={zAct1b} originX="28%" originY="6%">
          <OffthreadVideo
            src={staticFile("media/broll/clip1_landing.mp4")}
            startFrom={Math.round(6.1 * fps)}
            playbackRate={0.95}
            muted
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </AppStage>
      </Sequence>

      {/* =================================================================== */}
      {/* 2. LESNE 2006 BLAST RADIUS + BRIEF + HOP PLAYBACK (45.73s -> 92.4s) */}
      {/* =================================================================== */}
      {/* 2a: Full Forensic Brief & 5.7 Compromised hold (45.73s -> 70.0s, before DOI click @ 9.97s) */}
      <Sequence from={Math.round(45.73 * fps)} durationInFrames={Math.round(24.3 * fps)}>
        <AppStage zoom={act2Zoom} originX={act2OriginX} originY={act2OriginY} borderTone="light">
          <OffthreadVideo
            src={staticFile("media/broll/clip2_lesne.mp4")}
            startFrom={Math.round(6.16 * fps)}
            playbackRate={0.14}
            muted
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </AppStage>
      </Sequence>
      {/* 2b: Exact [DOI] chip click & pan onto verified node (70.0s -> 77.8s) */}
      <Sequence from={Math.round(70.0 * fps)} durationInFrames={Math.round(7.8 * fps)}>
        <AppStage zoom={act2Zoom} originX={act2OriginX} originY={act2OriginY} borderTone="light">
          <OffthreadVideo
            src={staticFile("media/broll/clip2_lesne.mp4")}
            startFrom={Math.round(9.7 * fps)}
            playbackRate={0.98}
            muted
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </AppStage>
      </Sequence>
      {/* 2c: GNN Hop 0 -> 1 -> 2 -> 3 Playback live (77.8s -> 92.4s) */}
      <Sequence from={Math.round(77.8 * fps)} durationInFrames={Math.round(14.7 * fps)}>
        <AppStage zoom={act2Zoom} originX={act2OriginX} originY={act2OriginY} borderTone="light">
          <OffthreadVideo
            src={staticFile("media/broll/clip2_lesne.mp4")}
            startFrom={Math.round(17.5 * fps)}
            playbackRate={0.96}
            muted
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </AppStage>
      </Sequence>

      {/* =================================================================== */}
      {/* 3. ATTENTION 2017 + LIVE WHAT-IF RETRACTION (92.4s -> 132.0s)       */}
      {/* =================================================================== */}
      {/* 3a: Ready -> Select Hop 1 node -> Inspector (92.4s -> 116.8s) */}
      <Sequence from={Math.round(92.4 * fps)} durationInFrames={Math.round(24.4 * fps)}>
        <AppStage zoom={act3Zoom} originX={act3OriginX} originY={act3OriginY}>
          <OffthreadVideo
            src={staticFile("media/broll/clip3_whatif.mp4")}
            startFrom={Math.round(5.63 * fps)}
            playbackRate={0.36}
            muted
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </AppStage>
      </Sequence>
      {/* 3b: Click Simulate Retraction -> Shockwave Ripple -> Light/Dark (116.8s -> 132.0s) */}
      <Sequence from={Math.round(116.8 * fps)} durationInFrames={Math.round(15.3 * fps)}>
        <AppStage zoom={act3Zoom} originX={act3OriginX} originY={act3OriginY}>
          <OffthreadVideo
            src={staticFile("media/broll/clip3_whatif.mp4")}
            startFrom={Math.round(14.35 * fps)}
            playbackRate={1.08}
            muted
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </AppStage>
      </Sequence>

      {/* =================================================================== */}
      {/* 4. DRAFT BIBLIOGRAPHY AUDIT (132.0s -> 161.5s)                      */}
      {/* =================================================================== */}
      {/* 4a: Upload Tab (132.0s -> 141.4s) */}
      <Sequence from={Math.round(132.0 * fps)} durationInFrames={Math.round(9.4 * fps)}>
        <AppStage borderTone="light">
          <OffthreadVideo
            src={staticFile("media/broll/clip4_bib.mp4")}
            startFrom={Math.round(3.6 * fps)}
            playbackRate={0.30}
            muted
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </AppStage>
      </Sequence>
      {/* 4b: Live OpenAlex + RW crawl speed-ramped 2.45x (141.4s -> 148.4s) */}
      <Sequence from={Math.round(141.4 * fps)} durationInFrames={Math.round(7.0 * fps)}>
        <AppStage borderTone="light">
          <OffthreadVideo
            src={staticFile("media/broll/clip4_bib.mp4")}
            startFrom={Math.round(6.35 * fps)}
            playbackRate={2.45}
            muted
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </AppStage>
      </Sequence>
      {/* 4c: Draft Risk Graph + 2 Retracted Ancestors + Export .md (148.4s -> 161.5s) */}
      <Sequence from={Math.round(148.4 * fps)} durationInFrames={Math.round(13.2 * fps)}>
        <AppStage zoom={zAct4Res} originX="38%" originY="28%" borderTone="light">
          <OffthreadVideo
            src={staticFile("media/broll/clip4_bib.mp4")}
            startFrom={Math.round(23.4 * fps)}
            playbackRate={0.86}
            muted
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </AppStage>
      </Sequence>

      {/* =================================================================== */}
      {/* 5A. PYTORCH MODEL CARD MODAL (161.5s -> 206.4s)                     */}
      {/* =================================================================== */}
      <Sequence from={Math.round(161.5 * fps)} durationInFrames={Math.round(45.0 * fps)}>
        <AppStage zoom={zAct5Mc} originX="50%" originY="52%">
          <OffthreadVideo
            src={staticFile("media/broll/clip5_modelcard.mp4")}
            startFrom={Math.round(5.15 * fps)}
            playbackRate={0.66}
            muted
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </AppStage>
      </Sequence>

      {/* =================================================================== */}
      {/* 5B. PERSONAL RESEARCHER CLOSER SPLIT (206.4s -> 222.8s)             */}
      {/* =================================================================== */}
      {isCloserSplit && (
        <AbsoluteFill
          style={{
            padding: "76px 56px 96px",
            display: "flex",
            flexDirection: "row",
            gap: 32,
            alignItems: "stretch",
          }}
        >
          <div
            style={{
              width: "38%",
              borderRadius: UI_TOKENS.radii.ring,
              overflow: "hidden",
              border: `1.5px solid ${t.ac}`,
              backgroundColor: t.sf,
              position: "relative",
              boxShadow: t.modalShadow,
            }}
          >
            <SpeakerVideoTrack />
          </div>
          <div style={{ flex: 1 }}>
            <CloserMapVisual startSec={206.4} />
          </div>
        </AbsoluteFill>
      )}

      {/* =================================================================== */}
      {/* 5C. EDITORIAL OUTRO LOCKUP (222.8s -> 233.57s)                      */}
      {/* =================================================================== */}
      {isOutroCard && (
        <AbsoluteFill
          style={{
            ...dotGridBackground("dark"),
            alignItems: "center",
            justifyContent: "center",
            zIndex: 55,
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 22,
              transform: `translateY(${interpolate(outroSpring, [0, 1], [18, 0])}px)`,
              opacity: interpolate(outroSpring, [0, 1], [0, 1]),
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
              <EpiCiteMarkSvg size={72} mode="dark" />
              <span
                style={{
                  fontFamily: UI_TOKENS.fonts.serif,
                  fontSize: 92,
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
                fontFamily: UI_TOKENS.fonts.serif,
                fontSize: 30,
                fontStyle: "italic",
                color: t.mu,
              }}
            >
              See what your citations are really built on.
            </div>

            <div
              style={{
                marginTop: 10,
                padding: "14px 30px",
                borderRadius: 999,
                backgroundColor: t.ac,
                color: t.onac,
                fontFamily: UI_TOKENS.fonts.mono,
                fontSize: 24,
                fontWeight: 600,
                letterSpacing: "0.01em",
              }}
            >
              epi-cite.vercel.app
            </div>

            <div
              style={{
                display: "flex",
                gap: 14,
                marginTop: 6,
                fontFamily: UI_TOKENS.fonts.mono,
                fontSize: 15,
                color: t.mu,
              }}
            >
              <span>github.com/adr1anwashere/EpiCite</span>
              <span>·</span>
              <span>Pure-PyTorch EpiGNN</span>
              <span>·</span>
              <span>SLAY HACKS 2026</span>
            </div>
          </div>

          {/* Speaker PiP gently fades out right after final spoken word (230.2s) */}
          {nowSec < 230.6 && (
            <div
              style={{
                position: "absolute",
                left: 44,
                bottom: 92,
                width: 240,
                height: 158,
                borderRadius: UI_TOKENS.radii.ring,
                overflow: "hidden",
                border: `2px solid ${t.ac}`,
                boxShadow: t.modalShadow,
                opacity: interpolate(nowSec, [229.8, 230.5], [1, 0], {
                  extrapolateLeft: "clamp",
                  extrapolateRight: "clamp",
                }),
              }}
            >
              <SpeakerVideoTrack />
            </div>
          )}
        </AbsoluteFill>
      )}

      {/* =================================================================== */}
      {/* SMART CORNER-AVOIDING SPEAKER PiP (Active during all B-Roll Acts)   */}
      {/* =================================================================== */}
      {isBrollPiP && (
        <div
          style={{
            position: "absolute",
            left: 34,
            top: pipTopLeft ? 78 : undefined,
            bottom: pipTopLeft ? undefined : 88,
            width: 252,
            height: 164,
            borderRadius: UI_TOKENS.radii.ring,
            overflow: "hidden",
            border: `2px solid ${t.ac}`,
            backgroundColor: t.sf,
            boxShadow: t.modalShadow,
            zIndex: 68,
          }}
        >
          <SpeakerVideoTrack />
        </div>
      )}

      {/* =================================================================== */}
      {/* EDITORIAL CHAPTER TAG & METRIC CALLOUT PILLS                        */}
      {/* =================================================================== */}
      {chapterLabel && !isOutroCard && <ChapterTag text={chapterLabel} />}

      <CalloutPill
        visible={nowSec >= 36.4 && nowSec <= 44.8}
        label="Indexed Corpus"
        value="64,752 Retraction Watch DOIs"
        variant="ver"
        right={38}
      />
      <CalloutPill
        visible={nowSec >= 57.5 && nowSec <= 65.2}
        label="Lesné 2006"
        value="5.7 / 100 · Compromised"
        variant="comp"
        right={38}
      />
      <CalloutPill
        visible={nowSec >= 117.5 && nowSec <= 130.8}
        label="Live Counterfactual"
        value="EpiGNN · <15 ms CPU"
        variant="comp"
        right={38}
      />
      <CalloutPill
        visible={nowSec >= 141.5 && nowSec <= 148.3}
        label="Live OpenAlex + RW Crawl"
        value="2.5× Speed"
        variant="cobalt"
        right={38}
      />
      <CalloutPill
        visible={nowSec >= 179.4 && nowSec <= 194.2}
        label="Held-Out Validation"
        value="0.887 ROC-AUC · 100% Monotonic"
        variant="ver"
        right={38}
      />
      <CalloutPill
        visible={nowSec >= 195.2 && nowSec <= 205.8}
        label="Responsible AI"
        value="Missing Abstract → Metadata Only"
        variant="watch"
        right={38}
      />

      {/* =================================================================== */}
      {/* WORD-SYNCED EDITORIAL SUBTITLES                                     */}
      {/* =================================================================== */}
      <SubtitleBar liftUp={liftSubs} />
    </AbsoluteFill>
  );
};
