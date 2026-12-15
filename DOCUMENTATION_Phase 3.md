# DOCUMENTATION — Phase 3: Backend Orchestrator, SSE Streaming, What-If API, Gemini Brief & Showcases

> **Project:** EpiCite (*Epidemiology for Scientific Citations*)
> **Date:** December 15, 2026
> **Status:** Complete — Checkpoint 3 Gate Passed

---

## 1. Phase 3 Objectives

Wire the entire FastAPI backend end-to-end so every API endpoint, real-time SSE progress stream, `<100ms` What-If Retraction Simulator, strictly grounded Forensic Brief generator, and pre-seeded showcase snapshot is production-ready for the Next.js frontend:
1. Build `GNNService` (CPU `EpiGNN` scoring, attention `α` extraction, upstream risk attribution, `<100ms` What-If simulation, and Model Card loader).
2. Build `ForensicBriefService` (strictly grounded `gemini-2.5-flash` brief citing only verified graph `[DOI]`s + zero-failure deterministic forensic fallback).
3. Build `audit_pipeline.py` (4-stage async orchestrator with SSE progress callbacks, SQLite persistence, and startup showcase seeder).
4. Expose all 9 FastAPI endpoints in `backend/app/routers/audits.py` + `backend/app/main.py`.
5. Generate and freeze the 4 real showcase snapshots into `backend/seed_data/showcases.json`.
6. Pass all Checkpoint 3 API integration tests.

---

## 2. Files Created & Updated

| File | Purpose |
| :--- | :--- |
| `backend/app/services/gnn_service.py` | Singleton CPU inference service loading `ml/artifacts/epignn.pt` once at startup. Computes per-hop scores (`Hop 0..3`), canonical tiers (`tier_of`), `top_upstream_risks` ranked by `EpiGNN` attention `α`, hottest-attention edge flag, fast `<100ms` What-If re-inference (`simulate_retraction`), and `get_model_card()`. |
| `backend/app/services/forensic_brief.py` | Strictly grounded `gemini-2.5-flash` forensic brief synthesizer (`google-genai` SDK) with post-generation DOI whitelist filtering against actual graph DOIs (making fabricated citations impossible), plus a structured `deterministic_fallback` brief when `GEMINI_API_KEY` is absent or rate-limited. |
| `backend/app/services/audit_pipeline.py` | End-to-end 4-stage orchestrator for `run_paper_audit` and `run_bibliography_audit`, emitting typed `SSEStageEvent` progress updates (`crawling → nli_scoring → gnn_propagation → forensic_brief → complete`), persisting audits to SQLite, and auto-loading `showcases.json` on startup. |
| `backend/app/routers/audits.py` | Complete FastAPI router exposing `/api/showcase`, `/api/model-card`, `/api/audit/paper`, `/api/audit/paper/stream` (SSE `text/event-stream`), `/api/audit/sample-bib`, `/api/audit/upload` (with `.pdf`/`.bib` & 10 MB validation), `/api/audit/{audit_id}`, and stateless-capable `/api/simulate`. |
| `backend/app/main.py` | Added FastAPI `lifespan` hook initializing SQLite, seeding the 4 frozen showcases, and loading `EpiGNN` weights on startup; updated `/api/health` to report live `epignn_loaded`, `nli_loaded`, `retraction_watch_count`, and `showcases_loaded`. |
| `backend/scripts/generate_showcases.py` | Reproducible script that ran the full OpenAlex + Retraction Watch + PyTorch NLI + `EpiGNN` + Forensic Brief pipeline on all 4 showcase papers and froze them into `backend/seed_data/showcases.json`. |
| `backend/seed_data/showcases.json` | Bundled `355.2 KB` real-data snapshots surviving Hugging Face Space cold restarts. |
| `backend/tests/test_api.py` | 6 end-to-end FastAPI integration tests covering health, showcase speed/calibration, audit lookup, model card, stateful & stateless `/api/simulate`, SSE streaming, and `.bib` upload + validation. |

---

## 3. Frozen Showcase Snapshots (`backend/seed_data/showcases.json`)

All 4 showcases were built from live OpenAlex citation networks, our 64,752-DOI Retraction Watch SQLite index, PyTorch `cross-encoder/nli-deberta-v3-xsmall`, and trained `EpiGNN` weights:

| Showcase Slug | Paper | Integrity Score | Risk Tier | Nodes / Edges | Retracted | NLI Contradicting |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `lesne-2006` | Lesné et al. 2006 (`Aβ*56`, Retracted 2024) | **5.7** | **Compromised** | 24 / 25 | **5** | 0 |
| `lk-99-2023` | LK-99 Room-Temp Superconductor (2023) | **67.9** | **Watchlist** | 24 / 37 | 0 | **5** |
| `wakefield-1998` | Wakefield et al. 1998 (*Lancet*, Retracted 2010) | **3.9** | **Compromised** | 24 / 23 | **3** | 2 |
| `attention-2017` | *Attention Is All You Need* (Vaswani 2017 Control) | **84.1** | **Verified** | 24 / 39 | 0 | — |

*(All 4 frozen showcase briefs were generated live with **`gemini-3.5-flash-lite`** via structured JSON `response_schema` with strict DOI-whitelist grounding: `lesne-2006` = 8 cited DOIs, `lk-99-2023` = 9 cited DOIs, `wakefield-1998` = 8 cited DOIs, `attention-2017` = 7 cited DOIs.)*

---

## 4. Checkpoint 3 Verification Results

| Gate Check | Result |
| :--- | :--- |
| Full `pytest` suite (`backend/tests/`) | **PASS — 26 passed in 13.91s** (0 warnings, 0 failures) |
| `GET /api/health` | **PASS** — `epignn_loaded=True`, `retraction_watch_count=64,752`, `showcases_loaded=4` |
| `GET /api/showcase` latency & calibration | **PASS** — `<200ms`, all 4 showcases returned in order (`lesne-2006`/`wakefield-1998` Compromised, `attention-2017` Verified) |
| `POST /api/simulate` (stateful `audit_id` & stateless `graph_payload`) | **PASS** — `<100ms` total HTTP RTT, `<50ms` `EpiGNN` CPU inference, root & downstream scores drop identically on both modes |
| `POST /api/audit/paper/stream` (SSE) | **PASS** — streamed exact 5-event sequence (`crawling → nli_scoring → gnn_propagation → forensic_brief → complete`) with full `AuditResponse` |
| `POST /api/audit/upload` & `GET /api/audit/sample-bib` | **PASS** — rejected invalid `.txt` (`400`), parsed & audited `sample_bibliography.bib` (`>=6` refs resolved, `>=2` retracted flagged) |
| `GET /api/model-card` | **PASS** — returns validated `ModelCardResponse` (`ROC-AUC=0.8867`, `Monotonicity=100%`, 3-row ablation) |

---

## 5. Readiness for Phase 4

The entire Python + PyTorch + FastAPI backend is now complete, tested, and verified. We are ready to build **Phase 4: Frontend Core Workbench (Next.js App Router, Launcher `/`, Audit Workbench `/audit/[id]`, React Flow Graph Canvas, What-If Simulator, GNN Hop Playback, and Model Card Modal)** wired directly to our live local API.
