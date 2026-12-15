# UI.md — EpiCite Design System

**Direction:** *Archival Paper & Oxford Slate*
**Feel:** archival paper, fountain-pen ink, and a precision lab instrument. Warm tinted neutrals in Light, deep midnight slate in Dark (never pure `#FFFFFF` or `#000000`). Risk is shown with muted editorial inks, not neon traffic lights.

This file is the visual source of truth for the frontend (Phase 5 of `blueprint.md`). Per `agent.md` §2.4, **every value below lives as a CSS variable in `frontend/src/app/globals.css` and is mapped into the Tailwind theme. Never hardcode hex values in components.**

---

## 1. Principles

1. **Risk colors are sacred.** Red → sienna → ochre → viridian mean integrity tier and nothing else. The brand accent (cobalt) never appears on a risk surface, and a risk color is never used for decoration.
2. **Color is never the only signal.** Every tier has a text label. Contradicts is *dashed* and labeled; Supports is *solid*. Colors that must be told apart also differ in lightness.
3. **Numbers are instruments.** Scores, DOIs, `α` weights, and NLI probabilities are always set in the monospace face so they read as measurements.
4. **Serif for scholarship, sans for action, mono for evidence.** See §3.
5. **Calm by default, motion only for meaning.** Animation is reserved for contagion playback, What-If deltas, and loading progress (§9).
6. **Both themes are first-class.** Every token has a Light and a Dark value. No component may be designed in one theme only.

---

## 2. Color Tokens

### 2.1 Surfaces, text, accent

| Token | CSS variable | Light | Dark | Use |
| :--- | :--- | :---: | :---: | :--- |
| Canvas | `--bg` | `#F7F5F0` | `#11141B` | App background, graph canvas |
| Surface | `--sf` | `#FCFBF8` | `#181C26` | Header, drawer, footer, cards, node fill |
| Surface 2 | `--sf2` | `#EFECE4` | `#202635` | Inset rows, bar tracks, theme switch, disabled buttons |
| Border | `--bd` | `#E4DFD4` | `#272E3F` | All 1px dividers and outlines |
| Dot grid | `--grid` | `#DDD6C7` | `#232A3A` | Graph canvas dots |
| Text | `--tx` / `--txT` | `#1B1F26` | `#ECEAE4` | Primary text (charcoal ink / warm off-white) |
| Muted | `--mu` | `#646A73` | `#8E96A8` | Secondary text, labels, Supports edges |
| Accent | `--ac` | `#2B59C3` | `#6B93FF` | Oxford Cobalt: primary buttons, active tab, play button |
| Accent soft | `--acs` | `#E3EAF8` | `#222C4D` | Active tab background, selected-row tint |
| On accent | `--onac` | `#FFFFFF` | `#11141B` | Text/icons on `--ac` fills |
| Highlight | `--hl` | `#2B59C3` | `#6B93FF` | GNN attention (`α`), selected node ring, hottest contagion path |
| Highlight text | `--hlT` | `#2B59C3` | `#6B93FF` | `α` values set as text |

`--hl` equals `--ac` in this direction, but it is a separate token so the highlight can later change without touching buttons.

### 2.2 Contagion ramp (integrity tiers)

| Tier | Score | Ink (`--x`) Light / Dark | Soft fill (`--xS`) Light / Dark | Text on soft fill (`--xT`) Light / Dark |
| :--- | :---: | :---: | :---: | :---: |
| **Compromised** (`comp`) Carmine Ink | `< 25` | `#C23B3B` / `#F06464` | `#F7E4E0` / `#3A1D20` | `#B02F2F` / `#F06464` |
| **Contested** (`cont`) Burnt Sienna | `25–49` | `#C86428` / `#F0904B` | `#F7E8DC` / `#3A2616` | `#A5501B` / `#F0904B` |
| **Watchlist** (`watch`) Archival Ochre | `50–74` | `#A67C1E` / `#E5B84B` | `#F5EDD3` / `#352C14` | `#7F5E10` / `#E5B84B` |
| **Verified** (`ver`) Botanical Viridian | `≥ 75` | `#247A57` / `#45C48E` | `#E1F0E8` / `#14332A` | `#1F6E4E` / `#45C48E` |

**Which variant to use**
- **Ink (`--comp` etc.):** strokes, borders, dots, bar fills, ring gauge arcs. Non-text elements only.
- **Soft (`--compS` etc.):** pill backgrounds, score-badge fills, the "Simulate retraction" button fill.
- **Text (`--compT` etc.):** any *text* colored by tier (scores, pill labels, legend labels, KPI values, "Retracted" tags). In Light mode the ink is too pale for small text, so the darker `T` variant is required. In Dark mode `T` equals the ink.

Tier is derived from the score in one place (`lib/tier.ts`) so the graph, KPI bar, pills, and brief always agree:

```ts
export type Tier = "comp" | "cont" | "watch" | "ver";
export const tierOf = (s: number): Tier =>
  s < 25 ? "comp" : s < 50 ? "cont" : s < 75 ? "watch" : "ver";
export const TIER_LABEL: Record<Tier, string> = {
  comp: "Compromised", cont: "Contested", watch: "Watchlist", ver: "Verified",
};
```

### 2.3 Edge colors

| Stance | Stroke | Width | Dash | Notes |
| :--- | :--- | :---: | :---: | :--- |
| Supports | `--mu` | 1.5 | solid | arrowhead `--mu` |
| Contradicts | `--comp` | 2 | `6 4` | arrowhead `--comp`; pill label "contradicts" (`--sf` fill, `--comp` border, `--compT` text) |
| Neutral / metadata fallback | `--bd` | 1.5 | solid | quietest edge |
| Highest-attention path | `--hl` | 3.5 | solid | with an `α` pill (`--hl` fill, `--onac` text) |

### 2.4 CSS variable block (drop into `globals.css`)

```css
:root,
[data-theme="light"] {
  --bg:#F7F5F0; --sf:#FCFBF8; --sf2:#EFECE4; --bd:#E4DFD4; --grid:#DDD6C7;
  --tx:#1B1F26; --txT:#1B1F26; --mu:#646A73;
  --ac:#2B59C3; --acs:#E3EAF8; --onac:#FFFFFF; --hl:#2B59C3; --hlT:#2B59C3;

  --comp:#C23B3B;  --compS:#F7E4E0;  --compT:#B02F2F;
  --cont:#C86428;  --contS:#F7E8DC;  --contT:#A5501B;
  --watch:#A67C1E; --watchS:#F5EDD3; --watchT:#7F5E10;
  --ver:#247A57;   --verS:#E1F0E8;   --verT:#1F6E4E;
}

[data-theme="dark"] {
  --bg:#11141B; --sf:#181C26; --sf2:#202635; --bd:#272E3F; --grid:#232A3A;
  --tx:#ECEAE4; --txT:#ECEAE4; --mu:#8E96A8;
  --ac:#6B93FF; --acs:#222C4D; --onac:#11141B; --hl:#6B93FF; --hlT:#6B93FF;

  --comp:#F06464;  --compS:#3A1D20;  --compT:#F06464;
  --cont:#F0904B;  --contS:#3A2616;  --contT:#F0904B;
  --watch:#E5B84B; --watchS:#352C14; --watchT:#E5B84B;
  --ver:#45C48E;   --verS:#14332A;   --verT:#45C48E;
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) { /* same values as [data-theme="dark"] */ }
}

html { color-scheme: light; }
[data-theme="dark"] { color-scheme: dark; }
body { background: var(--bg); color: var(--tx); }
```

**Theme behavior:** default to the OS preference, let the user override with the Light/Dark switch in the header, and persist the choice in `localStorage` (wrapped in try/catch). Set `data-theme` on `<html>` before first paint to avoid a flash.

### 2.5 Tailwind mapping

```ts
// tailwind.config.ts (extend.colors) — all values reference the variables
colors: {
  bg: "var(--bg)", sf: "var(--sf)", sf2: "var(--sf2)", bd: "var(--bd)",
  tx: "var(--tx)", mu: "var(--mu)",
  ac: "var(--ac)", acs: "var(--acs)", onac: "var(--onac)", hl: "var(--hl)",
  comp: { DEFAULT: "var(--comp)", soft: "var(--compS)", text: "var(--compT)" },
  cont: { DEFAULT: "var(--cont)", soft: "var(--contS)", text: "var(--contT)" },
  watch:{ DEFAULT: "var(--watch)",soft: "var(--watchS)",text: "var(--watchT)" },
  ver:  { DEFAULT: "var(--ver)",  soft: "var(--verS)",  text: "var(--verT)" },
}
```

---

## 3. Typography

Three faces, loaded from Google Fonts with `display=swap` and real fallback stacks.

| Role | Family | Weights | Fallback stack | Used for |
| :--- | :--- | :---: | :--- | :--- |
| **Serif** | Newsreader | 500, 600 | `Georgia, "Times New Roman", serif` | `EpiCite` wordmark, audited paper title, drawer node title, landing headline, paper titles in the brief |
| **Sans** | Inter | 400, 500, 600, 700 | `system-ui, -apple-system, "Segoe UI", sans-serif` | Buttons, tabs, labels, body text, Forensic Brief prose |
| **Mono** | IBM Plex Mono | 500, 600 | `ui-monospace, "SF Mono", Menlo, monospace` | DOIs, integrity scores, `α` weights, NLI probabilities, stance source, node/hop counts |

```css
--font-serif: "Newsreader", Georgia, "Times New Roman", serif;
--font-sans:  "Inter", system-ui, -apple-system, "Segoe UI", sans-serif;
--font-mono:  "IBM Plex Mono", ui-monospace, "SF Mono", Menlo, monospace;
```

### Type scale (as used in the mockup)

| Style | Face / weight / size | Extra |
| :--- | :--- | :--- |
| Wordmark | Serif 600 / 23px | `letter-spacing: -0.01em` |
| Audited paper title (header) | Serif 600 / 17px | |
| Drawer node title | Serif 600 / 21px | |
| KPI value | Mono 600 / 20px | tier-colored with `--xT` |
| Section label (overline) | Sans 700 / 11px | `letter-spacing: .08em`, uppercase, `--mu` |
| Body / UI text | Sans 500–600 / 12.5–13px | |
| Small meta / legend | Sans 500 / 11–11.5px | `--mu` |
| Node label | Sans 600 / 12.5px | in graph SVG |
| Node sub-label | Sans 500 / 11px | `--mu` |
| Node score | Mono 600 / 12px | tier `T` color |
| DOI / stance source | Mono 500 / 11–11.5px | `--mu` |
| Pill label | Sans 600 / 12px | |

**Rules**
- Minimum text size is 11px, and only for uppercase overlines, legend items, and meta.
- Scores, probabilities, `α`, and DOIs are always mono. Never set them in the sans or the serif.
- Typographic punctuation in all UI copy: `’` apostrophes, `“ ”` quotes, `−` for minus, `·` as separator.

---

## 4. Layout, Spacing & Shape

### 4.1 Workbench shell (`/audit/[id]`), design target 1360×820

```
┌──────────────────────────── Header / KPI bar (68px) ───────────────────────────┐
├──────────────────────────────────────────────────┬─────────────────────────────┤
│                                                  │  Right drawer (360px)       │
│        Graph canvas (flex: 1, dot grid)          │  Tabs: Forensic brief /     │
│                                                  │        Inspector            │
├──────────────────────────────────────────────────┴─────────────────────────────┤
└──────────────────────── Playback & What-If bar (76px) ─────────────────────────┘
```

- Header: 68px, `--sf`, bottom border `--bd`, horizontal padding 20px, items vertically centered, 22px gaps, 1px vertical `--bd` dividers (34px tall).
- Drawer: fixed 360px, `--sf`, left border `--bd`; tab row 44px; body padding 16px, 16px vertical gap.
- Footer: 76px, `--sf`, top border `--bd`, padding 0 20px, 20px gaps.
- Must work cleanly at **1280×800** and **1440×900** (Checkpoint 5). Below 1100px the drawer becomes a bottom sheet; below 760px the graph becomes pan/zoom only with a collapsible KPI summary.

### 4.2 Spacing & radii

- Spacing scale: `4 · 6 · 8 · 10 · 12 · 14 · 16 · 20 · 22` (4px base, used as-is).
- Radii: buttons `9px` · large action button `10px` · inset rows `10px` · graph node `11px` · selected-node ring `15px` · pills `999px` · bar tracks `4px` · theme switch `10px` (inner segments `7px`).
- Borders are always 1px `--bd`, except status borders (1.5–2px in tier ink).
- No drop shadows on surfaces. Elevation is expressed with `--sf` vs `--bg` plus a border. Modals may use a single soft shadow `0 12px 40px rgb(0 0 0 / .18)` (Light) / `/ .5` (Dark) over a 40% `--bg` scrim.

---

## 5. Components

### 5.1 Header / KPI bar
Left to right: logo mark + `EpiCite` wordmark · divider · audited paper title (serif) with mono meta line (`12 nodes · 3 hops · cached`) · flexible spacer · **integrity gauge** + tier pill · divider · KPIs (*Retracted ancestors*, *Contradicting edges*) · divider · actions (*Share*, *Export .md*, *Model card*) · **theme switch**.

- **Logo mark:** three connected dots in `--comp`, `--cont`, `--ver` (the contagion ramp in miniature).
- **Integrity gauge:** 52px ring, 6px stroke, round caps, track `--sf2`, arc in the tier ink, score centered in mono 600 / 15px. Needs `role="img"` and `aria-label="Integrity 6 of 100"`.
- **KPI:** 11px muted label above a 20px mono value; value uses `--xT` (`compT` for retracted ancestors, `contT` for contradicting edges).
- **Theme switch:** a two-segment control in a `--sf2` track with a 1px `--bd` border; the active segment is filled `--ac` with `--onac` text; the inactive segment is transparent with `--mu` text.

### 5.2 Buttons

| Variant | Height | Fill | Border | Text |
| :--- | :---: | :--- | :--- | :--- |
| Secondary (Share, Export, Model card) | 36px | `--sf` | 1px `--bd` | `--tx`, Sans 600 / 12.5px, 15px stroke icon, 6px gap |
| Primary | 44px | `--ac` | none | `--onac` |
| Play button | 44px circle | `--ac` | none | `--onac` icon |
| Destructive-outline (Simulate retraction) | 44px | `--compS` | 1.5px `--comp` | `--compT`, Sans 700 / 13px |
| Disabled (Reset simulation) | 36px | `--sf2` | 1px `--bd` | `--mu` |

- All are real `<button>` elements. Icon-only buttons need `aria-label`. Touch targets are ≥ 44px on touch devices; desktop controls at 36px are acceptable.
- Hover: raise the border to `--mu` for secondary, and shift primary toward `--hl` at 90% opacity. Focus: 2px `--hl` outline with 2px offset (never remove focus rings).

### 5.3 Pills / tier badges
Inline-flex, 6px gap, `padding: 4px 10px`, radius 999. Background `--xS`, text `--xT`, 1px border in `--x`, leading 8px dot in `currentColor`, label from `TIER_LABEL`.

### 5.4 Graph canvas (`GraphCanvas.tsx`, React Flow + dagre)

- Background: `--bg` with radial dot grid, `radial-gradient(var(--grid) 1.2px, transparent 1.2px)` at `22px 22px`.
- Layout: left-to-right dagre columns by hop distance, ~230px column pitch. Column headers (`HOP 0 · SOURCE`, `HOP 1`, `HOP 2`, `HOP 3`) are 11px uppercase, `.08em` tracking, `--mu`.
- **Paper node:** 156×52, radius 11, fill `--sf`, 2px border in tier ink. Left: label (Sans 600 / 12.5px, truncated with ellipsis at ~14 chars, full title in a tooltip) and a sub-label (`Retracted · Root`, `Hop 1`, …). Right: a 30px score badge (circle, fill `--xS`, 1.5px `--x` border, mono score in `--xT`).
- **Selected node:** an extra 2.5px `--hl` ring, offset 5px, radius 15.
- **Simulated-retraction node:** tier becomes `comp`, sub-label reads `Simulated retraction`, and the badge shows a small strike-through marker.
- **Edges:** per §2.3, cubic bezier from source right-middle to target left-middle, 7px arrowheads that inherit the edge color. Contradicts edges carry a centered "contradicts" pill; the highest-attention path carries an `α .71` pill.
- **Legend** (bottom-left card): `--sf`, 1px `--bd`, radius 10, 8×12 padding; tier dots with `T` colors, plus line samples for Supports (solid) and Contradicts (dashed).
- **Zoom controls** (top-right): stacked 36px square buttons, `--sf` fill.

### 5.4a Graph accessibility
The SVG/React Flow canvas has an `aria-label` summarizing it (e.g. "Citation contagion graph, 12 papers across 4 hops"). Nodes are focusable with arrow-key traversal, Enter opens the Inspector, and the same data is available as a sortable table in the Brief tab for screen-reader and print use.

### 5.5 Right drawer

**Tabs:** two equal-width tab buttons, 44px tall. Active: `--acs` fill, 2px `--ac` bottom border, `--tx` text, weight 700. Inactive: transparent, `--mu`, weight 600.

**Inspector tab** (top to bottom):
1. **Header row:** serif node title (21px) + tier pill; mono line `doi: … · Hop N` in `--mu`.
2. **Integrity by GNN layer:** four horizontal bars (Hop 0 · own, Hop 1, Hop 2, Hop 3 · final). Each row is a 78px label, a flexible 8px track (`--sf2`, radius 4) with a fill in the tier ink for that value, and a 34px right-aligned mono value. These are the real per-hop `EpiGNN` outputs.
3. **Top upstream risk (attention α):** rows in `--sf2` with a 1px `--bd` border, radius 10, padding 9×11: paper name (+ `· Retracted` in `--compT`) and the `α` value in mono, `--hlT` for the top contributor and `--mu` for the others.
4. **Edge · A → B (NLI):** three probability bars (Supports in `--ver`, Contradicts in `--comp`, Neutral in `--mu`), mono values (`.74`), and a mono `stance_source:` line (`abstract_nli`, `context_nli`, or `metadata_fallback`). When the source is `metadata_fallback`, show an **Unverified / Metadata Only** tag, never "Supports" (`agent.md` §2.2).
5. **Simulate retraction** button (§5.2), which becomes a filled "Retraction simulated · Undo" state once active.

**Forensic Brief tab** *(to design; follows the same tokens)*:
- Body in Sans 400 / 14px with 1.6 line-height; paper names in Serif.
- Inline `[DOI]` chips: mono 500 / 11.5px, `--acs` fill, `--hlT` text, radius 6; clicking one pans the graph to that node and selects it.
- A grounded-by line at the top: `Grounded in 12 verified nodes · gemini-2.5-flash` or `Deterministic fallback brief` when Gemini is unavailable.

### 5.6 Playback & What-If bar

- **Play/pause** (44px circle, `--ac`).
- **Hop slider** (380px): label overline `GNN HOP PLAYBACK`; a 4px `--sf2` track with the filled portion in `--ac`; four 22px stops (filled `--ac` for reached hops, the current hop is a `--sf` disc with a 4px `--ac` ring); tick labels `Hop 0 … Hop 3` in 11px `--mu`. Must be keyboard operable as a real range input or `role="slider"` with arrow-key support.
- **What-If summary** (flexible): overline `WHAT-IF SIMULATION` + one 13px line. Idle: *"No simulation active. Tip: click any node, then toggle Simulate retraction."* Active: *"If this paper were retracted: N downstream papers lose > 25 integrity points,"* with the number in mono `--compT`.
- **Reset simulation** (36px secondary; disabled when idle).

### 5.7 Launcher page `/` *(to design; follows the same tokens)*
- Hero headline in Serif 600 (clamp 36–56px): *"See the hidden blast radius of retracted science."* with a Sans sub-line.
- One large search field (`--sf`, 1px `--bd`, radius 12, 52px tall) with tabs **Paper lookup** / **Upload PDF or .bib**, quick-fill example chips, and a **Try sample bibliography** link.
- Four showcase cards in a 4-up grid: serif title, mono year/status, the integrity gauge, tier pill, and a mini thumbnail of the graph in tier inks. The *Attention Is All You Need* card should visibly read as Verified.
- **Live progress stepper** (SSE): four steps `Crawling citation tree → Scoring stance with PyTorch NLI → Propagating contagion via EpiGNN → Writing Forensic Brief`. Completed steps get a `--ver` check, the active step gets a `--hl` pulse, pending steps are `--mu`.

### 5.8 Model Card modal *(to design; follows the same tokens)*
- Centered, 720px max width, `--sf`, 1px `--bd`, radius 14, scrim `--bg` at 40%.
- Metrics table (ROC-AUC, F1, MAE, monotonicity pass rate, CPU latency) with mono values and a three-row ablation comparison (*EpiGNN* vs *Naive 1-hop lookup* vs *Hop-decay baseline*) with the winner row tinted `--verS`.

---

## 6. Iconography
- Lucide (`lucide-react`), 15–16px in controls, 2px stroke, round caps and joins, `currentColor`.
- Decorative icons get `aria-hidden="true"`. Icon-only buttons get an `aria-label`.
- No emoji anywhere in the UI.

---

## 7. Motion

| Interaction | Behavior | Duration / easing |
| :--- | :--- | :--- |
| Theme switch | Cross-fade colors on `background-color, border-color, color` | 200ms ease-out |
| Hop playback | Each hop step re-tints nodes and animates scores to the new `EpiGNN` layer snapshot; the active ripple pulses outward from retracted/contradicted nodes | ~700ms per hop, ease-in-out |
| What-If toggle | Affected nodes tween score and ring color; a `−Δ` delta chip appears briefly above each node whose score drops > 25 | 400ms, staggered by hop (60ms) |
| Highest-attention path | Subtle moving dash along the `--hl` edge | 1.6s linear, infinite |
| Drawer tab change | Fade only | 120ms |
| Loading | Skeleton blocks in `--sf2` with a slow shimmer; stepper pulse for the active stage | 1.4s |

**Respect `prefers-reduced-motion`:** disable the path dash, ripple, and shimmer; keep value changes instant with the delta chips still shown.

---

## 8. Accessibility Checklist
- Text contrast ≥ 4.5:1 (≥ 3:1 for 24px+ text and non-text UI like borders and graph strokes). Check every `--xT` against its `--xS` and `--sf` backgrounds in both themes before shipping.
- Never rely on color alone: tier labels in text, dashed vs solid edges, `Retracted` / `Simulated` badges on nodes.
- Real semantic elements: `<button>`, `<a href>`, `<input>` with `<label>`, `role="tablist"` for the drawer tabs, `role="slider"` for the hop control.
- Visible focus ring on every interactive element (2px `--hl`, offset 2px).
- Graph and gauge have text alternatives (see §5.1 and §5.4a).
- All motion is optional (§7).

---

## 9. Print Stylesheet (Forensic Audit Report)
`@media print`: force the Light tokens regardless of theme; hide the header actions, zoom controls, playback bar, and theme switch; show the integrity gauge, KPI values, the graph as a static figure, the Brief text in Serif/Sans, and the node table. Body ≥ 12pt, `break-inside: avoid` on figures and node rows. Set the page background to none so the printer uses plain paper, and keep the same ink colors for tiers.

---

## 10. Do / Don't

| Do | Don't |
| :--- | :--- |
| Use `--xT` for any tier-colored text | Put `--comp`/`--cont`/`--watch` ink on small Light-mode text |
| Reserve cobalt (`--ac`/`--hl`) for attention, selection, and primary actions | Use cobalt for anything that means risk or integrity |
| Set every number, DOI, and probability in IBM Plex Mono | Mix numeric formats or fonts in one readout |
| Mark missing abstracts `Unverified / Metadata Only` | Show a guessed `Supports` for metadata-only edges |
| Keep surfaces flat with 1px borders | Add heavy shadows, gradients, or glassmorphism |
| Test every screen in both themes | Ship a component that was only checked in one theme |
| Keep hex values only in `globals.css` | Hardcode colors in components or inline styles |

---

## 11. Implementation Notes for the Build
1. Add the variable block (§2.4) and font variables (§3) to `frontend/src/app/globals.css`; map them in `tailwind.config.ts` (§2.5).
2. Load Newsreader, Inter, and IBM Plex Mono via `next/font/google` with `display: "swap"` and expose them as `--font-serif`, `--font-sans`, `--font-mono`.
3. Implement `tierOf()` once (§2.2) and use it for node borders, badges, the KPI gauge, pills, and the exported Markdown brief.
4. Build the React Flow custom node and edge types to the specs in §5.4 using only CSS variables (SVG `style="stroke:var(--comp)"` works; avoid `fill="var(…)"` attributes for broad compatibility).
5. Gate theme on `data-theme` on `<html>`; apply it in an inline script in `layout.tsx` before hydration.
6. Visual QA at `1280×800` and `1440×900` in both themes, including the What-If active state, Model Card modal, and Print Preview (Checkpoint 5).
