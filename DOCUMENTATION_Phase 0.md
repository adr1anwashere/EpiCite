# DOCUMENTATION — Phase 0: Workspace & Environment Foundation

> **Project:** EpiCite (*Epidemiology for Scientific Citations*)
> **Date:** December 15, 2026
> **Status:** Complete — Checkpoint 0 Gate Passed

---

## 1. Phase 0 Objectives

Establish a clean, reproducible monorepo foundation aligned with `agent.md`, `blueprint.md`, and `ui.md` before writing domain ingestion, ML training, or UI workbench logic:
- Initialize monorepo directory layout (`ml/`, `backend/`, `frontend/`, `docs/`), `.gitignore`, and `.env.example`.
- Provision the Python 3.12 virtual environment with pure-PyTorch (`torch`, `transformers`, `scikit-learn`) and FastAPI dependencies (explicitly excluding `torch-geometric` C++ extensions per `agent.md` §2.1).
- Scaffold the Next.js App Router frontend with `@xyflow/react`, `dagre`, `lucide-react`, and wire the full *Archival Paper & Oxford Slate* design system (`ui.md`) up front.
- Lock down a single shared 1:1 API contract between Pydantic (`backend/app/schemas.py`) and TypeScript (`frontend/src/lib/types.ts`).

---

## 2. Files Created & Architectural Highlights

### Root Configuration
- `.gitignore` — Excludes `.venv/`, `node_modules/`, `.next/`, `.env*`, local SQLite databases, and raw CSV/intermediate dataset files while keeping `ml/artifacts/epignn.pt`, `ml/artifacts/eval_report.json`, and `backend/seed_data/*` tracked.
- `.env.example` — Documents all required/optional backend and frontend environment variables (`OPENALEX_MAILTO`, `GEMINI_API_KEY`, `SEMANTIC_SCHOLAR_API_KEY`, `EPICITE_DB_PATH`, `ALLOWED_ORIGINS`, `NEXT_PUBLIC_API_URL`, and crawl guardrails).
- `pytest.ini` — Configures `pythonpath`, `asyncio_mode = auto`, and `asyncio_default_fixture_loop_scope = function` for zero-warning test runs.

### Backend (`backend/`)
- `backend/requirements.txt` — Pure-PyTorch + FastAPI stack (`torch 2.15.0`, `fastapi 0.168.1`, `transformers 5.27.1`, `google-genai 3.9.0`, `pypdf 7.4.0`, `bibtexparser 2.1.0`, `httpx 0.29.0`, `scikit-learn 1.10.0`, `pytest 9.2.0`).
- `backend/app/config.py` — `pydantic-settings` configuration with crawl/upload guardrails (`MAX_NODES=45`, `MAX_EDGES=90`, `MAX_HOPS=3`, `CRAWL_TIMEOUT_SEC=15.0`, `MAX_UPLOAD_BYTES=10MB`), CORS origin parsing, and path helpers.
- `backend/app/schemas.py` — Complete canonical Pydantic v2 contract:
  - Tier helpers (`tier_of`, `tier_label_of`) matching `ui.md` §2.2 boundaries (`<25` Compromised, `25–49` Contested, `50–74` Watchlist, `≥75` Verified).
  - Graph entities: `PaperNode` (including 4-element `per_hop_scores`, `top_upstream_risks`, and What-If fields), `CitationEdge` (including explicit `citing_id`/`cited_id`, NLI probabilities, `stance_source`, and `attention_weight`), `GraphPayload`.
  - Audit, simulation, streaming, and metadata contracts: `ForensicBrief`, `AuditStats`, `AuditResponse`, `ShowcaseSummary`, `AuditPaperRequest`, `SimulationRequest`, `SimulationResponse`, `ModelCardResponse`, `HealthResponse`, and `SSEStageEvent`.
- `backend/app/main.py` — FastAPI app factory with explicit CORS middleware and live `GET /api/health` endpoint reporting PyTorch version and subsystem readiness.
- `backend/tests/test_schemas.py` — Automated unit/endpoint tests validating tier boundaries, node/edge contracts, query sanitization, and `/api/health`.

### Frontend (`frontend/`)
- Scaffolded with Next.js `16.5.1` (App Router, Turbopack, TypeScript, Tailwind CSS `4.3.3`) plus `@xyflow/react`, `dagre`, `@types/dagre`, and `lucide-react`. Removed nested `frontend/.git` created by `create-next-app` to keep a clean monorepo.
- `frontend/src/app/globals.css` — Full Light & Dark CSS custom property block (`ui.md` §2.4), Tailwind v4 `@theme inline` token mapping (`ui.md` §2.5 & §3), `.dot-grid-canvas`, accessible focus rings (`2px solid var(--hl)`), `prefers-reduced-motion` guard (`ui.md` §7), and `@media print` Light-token override (`ui.md` §9). Zero hardcoded hex values in components.
- `frontend/src/app/layout.tsx` — Loads `Newsreader` (500, 600), `Inter` (400, 500, 600, 700), and `IBM_Plex_Mono` (500, 600) via `next/font/google` (`display: "swap"`) plus a pre-hydration inline script setting `data-theme` on `<html>` to eliminate theme flash.
- `frontend/src/lib/tier.ts` — Single-source `Tier`, `tierOf()`, `TIER_LABEL`, and `TIER_CSS_VARS` helpers (`ui.md` §2.2).
- `frontend/src/lib/types.ts` — Strict 1:1 TypeScript mirror of `backend/app/schemas.py`.
- `frontend/src/components/ThemeSwitch.tsx` — Accessible two-segment Light/Dark theme switch (`ui.md` §5.1) backed by React 19 `useSyncExternalStore` + `MutationObserver` (zero hydration mismatch, zero `setState`-in-effect warnings).
- `frontend/src/app/page.tsx` — Phase 0 foundation screen showcasing the 3-dot `EpiCite` mark, Newsreader/Inter/IBM Plex Mono typography, Light/Dark switch, and all 4 contagion tier pills derived via `tierOf()`.

---

## 3. Environment & Toolchain Snapshot

| Component | Installed Version / Details |
| :--- | :--- |
| Python | `3.12.6` (`.venv/` on macOS `arm64`) |
| PyTorch | `2.15.0` (`mps` available locally for training; CPU inference default) |
| FastAPI | `0.168.1` + `uvicorn 0.57.0` |
| Hugging Face Transformers | `5.27.1` + `sentencepiece 0.2.3` |
| Google GenAI SDK | `google-genai 3.9.0` |
| Node / npm | `v26.12.1` / `12.2.2` |
| Next.js / React / Tailwind | `16.5.1` / `19.3.1` / `4.3.3` |
| Graph & Icons | `@xyflow/react 13.1.0`, `dagre 0.8.5`, `lucide-react 1.92.0` |

---

## 4. Checkpoint 0 Verification Results

| Gate Check | Command | Result |
| :--- | :--- | :--- |
| PyTorch + FastAPI + Transformers import | `.venv/bin/python -c "import torch, fastapi, transformers; ..."` | **PASS** — `torch: 2.15.0 \| mps: True \| fastapi: 0.168.1 \| transformers: 5.27.1` |
| Live FastAPI `/api/health` | `uvicorn app.main:app` + `curl -sf http://127.0.0.1:8000/api/health` | **PASS** — HTTP `200 OK`, valid `HealthResponse` JSON |
| Backend unit tests | `.venv/bin/pytest -v` | **PASS** — `4 passed in 1.19s` (0 warnings) |
| Frontend ESLint | `cd frontend && npm run lint` | **PASS** — 0 errors, 0 warnings |
| Frontend production build & TypeScript | `cd frontend && npm run build` | **PASS** — compiled cleanly in `522ms`, TypeScript passed in `1038ms` |

---

## 5. Issues Caught & Resolved During Phase 0

1. **Nested Git Repository from `create-next-app`:** Removed `frontend/.git` immediately so version control stays cleanly at the monorepo root.
2. **React 19 Strict ESLint (`react-hooks/set-state-in-effect`) in `ThemeSwitch.tsx`:** Refactored initial theme sync from `useEffect` + `setState` to `useSyncExternalStore` + `MutationObserver`, eliminating lint errors and keeping multiple switches automatically synchronized.
3. **`pytest-asyncio` Loop Scope Deprecation Warning:** Added `pytest.ini` with `asyncio_default_fixture_loop_scope = function`, achieving a completely clean zero-warning test run.

---

## 6. Readiness for Phase 1

All Checkpoint 0 gates are green. The workspace is ready to proceed to **Phase 1: Retraction Watch Index, Risk-Aware OpenAlex Batch Crawler & 3-Tier PDF/BibTeX Reference Parser** upon approval.
