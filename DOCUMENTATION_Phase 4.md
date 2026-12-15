# DOCUMENTATION — Phase 4: Frontend Core Workbench (Next.js App Router + React Flow)

> **Project:** EpiCite (*Epidemiology for Scientific Citations*)
> **Date:** December 15, 2026
> **Status:** Complete — Checkpoint 4 Build, Token Audit & Live Server Verification Passed

---

## 1. Phase 4 Objectives

Build the complete interactive Next.js web application wired to the live FastAPI + PyTorch backend, implementing every screen and component specified in `blueprint.md` §7 and `ui.md` §2–§11 with **zero hardcoded hex colors outside `globals.css`**:
1. Typed REST + SSE client (`frontend/src/lib/api.ts`) and Markdown export generator (`epicite-audit-<slug>.md`).
2. Tool-first **Landing / Audit Launcher (`/`)** with Paper Lookup (DOI / arXiv / title + Hop selector + quick-fill chips), PDF/BibTeX dropzone (+ 1-click **Try sample bibliography**), live 4-stage SSE progress stepper, 4 Famous Controversy Showcase cards, and silent `/api/health` warm-up ping.
3. Full **Audit Workbench (`/audit/[id]`)** matching the Light & Dark mockups:
   - `68px` Top KPI Bar (`EpiCite` mark, paper title + mono meta, `52px` `IntegrityGauge`, `TierPill`, Retracted ancestors & Contradicting edges KPIs, Share, Export `.md`, Print/PDF, Model card, Light/Dark `ThemeSwitch`).
   - Interactive **React Flow Graph Canvas** with left-to-right hop columns (`HOP 0 · SOURCE` / `HOP 0 · YOUR DRAFT` → `HOP 3`), custom tier-colored `PaperNodeCard`s with outer selection rings & What-If `−Δ` delta chips, custom `CitationEdgeLine`s (cobalt `α` attention flow + dashed carmine `contradicts` pills), top-right `+ / − / Fit` controls, bottom-left Legend, and an `All / Risk paths` filter for dense graphs.
   - `360px` **Right Docked Drawer** (`Forensic brief` tab with clickable `[DOI]` chips that pan/select graph nodes + accessible node summary table; `Inspector` tab with `INTEGRITY BY GNN LAYER` 4-bar breakdown, clickable `TOP UPSTREAM RISK (ATTENTION α)`, `EDGE NLI` probability bars with explicit `Unverified / Metadata Only` guard, and the `Simulate retraction of this paper` button).
   - `76px` **Playback & What-If Bar** with Play/Pause + keyboard-operable `GNN HOP PLAYBACK` slider (`Hop 0 → Hop 3`) reading real `EpiGNN` per-hop layer scores, live What-If impact summary, and `Reset simulation`.
4. Accessible **PyTorch Model Card Modal** displaying real held-out ROC-AUC, F1, MAE, Monotonicity rate, CPU latency, and the 3-row ablation table.

---

## 2. Files Created & Updated

| File | Purpose |
| :--- | :--- |
| `frontend/src/lib/api.ts` | Typed REST client (`pingHealth`, `fetchShowcases`, `fetchAudit`, `fetchModelCard`, `fetchSampleBib`, `uploadBibliographyFile`, `runWhatIfSimulation`), streaming SSE reader (`streamPaperAudit`), and `.md` Forensic Audit Report generator (`buildAuditMarkdown`, `downloadAuditMarkdown`). |
| `frontend/src/components/EpiCiteMark.tsx` | Reusable 3-dot contagion logo mark (`--comp`, `--cont`, `--ver`) + Newsreader wordmark (`ui.md` §5.1). |
| `frontend/src/components/IntegrityGauge.tsx` | Accessible `52px` SVG ring gauge (`role="img"`, `aria-label`) + `TierPill` using canonical `tierOf()` (`ui.md` §5.1, §5.3). |
| `frontend/src/components/ModelCardModal.tsx` | Centered `720px` modal (`role="dialog"`, Escape/scrim dismiss) showing `EpiGNN v1.0` metrics, dataset sources, and the 3-row ablation table with `--verS` winner row tint (`ui.md` §5.8). |
| `frontend/src/components/PaperNodeCard.tsx` | Custom React Flow paper node (`172×54`, `11px` radius, tier ink border, `30px` mono score badge, `2.5px` `--hl` outer selection ring, What-If `−Δ` badge, simulated strike-through state) + `HopHeaderNodeCard`. |
| `frontend/src/components/CitationEdgeLine.tsx` | Custom cubic bezier edge with CSS-variable SVG arrowheads, cobalt animated `α` attention pill, dashed carmine `contradicts` pill, and solid `Supports`/`Neutral` styling (`ui.md` §2.3, §5.4). |
| `frontend/src/components/GraphCanvas.tsx` | React Flow canvas with barycenter hop-column layout (`248px` pitch), `setCenter` focus panning, `+ / − / Fit` controls, Legend, and `All / Risk paths` filter. |
| `frontend/src/components/RightDrawer.tsx` | Tabbed `Forensic brief` (clickable `[DOI]` chips + accessible paper table) and `Inspector` (`INTEGRITY BY GNN LAYER`, clickable `TOP UPSTREAM RISK`, `EDGE NLI` + `Unverified / Metadata Only` guard, `Simulate retraction` CTA). |
| `frontend/src/components/PlaybackBar.tsx` | Bottom `76px` `GNN HOP PLAYBACK` (Play/Pause + 4-stop keyboard `role="slider"`) + `WHAT-IF SIMULATION` impact readout + `Reset simulation`. |
| `frontend/src/components/AuditWorkbench.tsx` | Orchestrates `/audit/[id]`: audit fetch, live What-If simulation state merging, 750ms hop playback timer, share clipboard copy, Markdown & Print export, and Model Card modal. |
| `frontend/src/components/LauncherClient.tsx` | Tool-first `/` landing page with Paper lookup / PDF-BibTeX upload tabs, 1-click Sample `.bib`, live 4-step SSE progress stepper, 4 Famous Controversy Showcase cards, and 3-step explainer strip. |
| `frontend/src/app/page.tsx` & `frontend/src/app/audit/[id]/page.tsx` | Next.js App Router pages (`audit/[id]` wrapped in `<Suspense>` for Next.js 16.5 Partial Prerendering). |
| `frontend/src/app/globals.css` | Added `epicite-attn-flow` keyframe animation and React Flow focus ring cleanup (honoring `prefers-reduced-motion`). |

---

## 3. Checkpoint 4 Verification Results

| Gate Check | Command / Action | Result |
| :--- | :--- | :--- |
| Frontend ESLint | `cd frontend && npm run lint` | **PASS** — 0 errors, 0 warnings |
| Frontend Production Build & TypeScript | `cd frontend && npm run build` | **PASS** — compiled in `649ms`, TypeScript passed in `1252ms`, `/` static + `/audit/[id]` partial prerender |
| `ui.md` §10 Token Hygiene Audit | `grep -rnE '#[0-9a-fA-F]{3,6}\b' frontend/src/...` | **PASS** — **ZERO** hardcoded hex colors outside `globals.css` |
| Live Local Servers (`:8000` & `:3000`) | `GET /`, `GET /audit/showcase-lesne-2006`, `GET /api/health` | **PASS** — all `200 OK` (`epignn_loaded=true`, `64,752` retractions, `4` showcases) |
| Full Backend Regression Suite | `.venv/bin/pytest -q` | **PASS** — **26 passed** (0 warnings) |
| Automated Chrome DevTools QA | `browser` subagent | *Blocked locally* (`chrome://inspect/#remote-debugging` not enabled on host Chrome); live servers left running at `http://localhost:3000` for direct visual inspection and Phase 5 QA. |

---

## 4. Issues Caught & Fixed During Phase 4

1. **React 19 `react-hooks/set-state-in-effect` in `AuditWorkbench` & `ModelCardModal`:** Eliminated synchronous `setLoading(true)` calls inside `useEffect` by deriving loading state (`!data && !error`) and keying `<AuditWorkbench key={decoded} />` by route ID.
2. **Next.js 16.5 Partial Prerendering (`cacheComponents`) on `/audit/[id]`:** Wrapped `await params` inside an async child component under `<Suspense>` so `npm run build` cleanly partial-prerenders `/audit/[id]`.

---

## 5. Readiness for Phase 5

Both local servers are live (`http://localhost:3000` and `http://127.0.0.1:8000`) and the full functional vertical slice is built strictly on the `ui.md` token system. Next up is **Phase 5: Visual Design System Polish, Print Stylesheet QA, Accessibility & Responsive Testing (`1280×800` & `1440×900` in Light & Dark modes)**.
