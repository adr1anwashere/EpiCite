# DOCUMENTATION — Phase 6: Containerization, Free Cloud Deployment & Live HTTPS Stress-Testing

> **Project:** EpiCite (*Epidemiology for Scientific Citations*)
> **Live Production URL:** https://epi-cite.vercel.app
> **Date:** December 16, 2026
> **Status:** Complete — Checkpoint 6 Gate Passed

---

## 1. Phase 6 Objectives & Architecture Adaptation

Ship EpiCite publicly over HTTPS with zero paid hosting requirements, zero cold-start sleep, and full feature parity across Showcases, Live DOI SSE Auditing, Bibliography (`.pdf`/`.bib`) Upload, Real-Time What-If Retraction Simulation, GNN Hop Playback, and the PyTorch Model Card.

### Cloud Hosting Pivot (Zero-Card Reliability)
1. **Containerized Python/PyTorch Backend Preserved:** Built and verified `backend/Dockerfile`, `backend/requirements-docker.txt`, `backend/scripts/preload_models.py`, `backend/scripts/deploy_hf_space.py`, and `render.yaml` (CPU-only PyTorch + `howey/electra-small-mnli`, measured `338.2 MB` peak RSS for 512 MB containers).
2. **Free-Tier Hosting Gates Encountered:** Hugging Face Spaces Docker builds & Inference Router returned `402 Payment Required` (Pro required), and Render's Stripe \$1 identity authorization declined the student debit card.
3. **All-in-One Vercel Hobby Deployment (`https://epi-cite.vercel.app`):** To eliminate every card/sleep/CORS bottleneck while keeping 100% genuine trained PyTorch `EpiGNN` weights in production:
   - Wrote `ml/export_vercel_assets.py` to export the exact trained PyTorch weights (`ml/artifacts/epignn.pt` → `frontend/src/server/data/epignn_weights.json`, `83.4 KB`), compressed Retraction Watch index (`retraction_watch.json.gz`, `690.3 KB`, all **64,752 DOIs**), 4 frozen showcases, `eval_report.json`, and `sample_bibliography.bib` (`1.1 MB` total bundled via `outputFileTracingIncludes`).
   - Implemented an exact TypeScript forward pass of `EpiGNN` (`frontend/src/server/epignn.ts`) and verified **`max_diff = 0.0000`** (on the `0–100` scale) across all `96` showcase nodes × `4` hops against PyTorch `epignn.pt`.
   - Implemented all 9 same-origin Next.js App Router `/api/*` routes (`health`, `showcase`, `model-card`, `audit/[id]`, `audit/paper`, `audit/paper/stream`, `audit/sample-bib`, `audit/upload`, `simulate`) plus `sessionStorage` backup in `frontend/src/lib/api.ts` so live audits seamlessly survive stateless serverless invocations.
   - Deployed `frontend/` directly to **Vercel Hobby** (`https://epi-cite.vercel.app`) with `GEMINI_API_KEY` set for Production & Preview.

---

## 2. Files Created & Updated

| File | Phase 6 Purpose |
| :--- | :--- |
| `backend/Dockerfile`, `backend/requirements-docker.txt`, `render.yaml` | Production CPU-only PyTorch Docker image & Render Blueprint for standalone container hosting (`338.2 MB` RSS verified). |
| `backend/scripts/preload_models.py`, `deploy_hf_space.py`, `stress_test_live.py` | Build-time model preloader, HF Space deploy helper, and reusable live HTTPS stress-test matrix (supports both split-origin and same-origin deployments). |
| `ml/export_vercel_assets.py` | Exports trained `epignn.pt` weights, 64,752-DOI Retraction Watch gzip index, showcases, eval report, and sample `.bib` into `frontend/src/server/data/`. |
| `frontend/src/server/epignn.ts` | Exact pure-TS forward pass of trained PyTorch `EpiGNN` (`8,059` parameters, `0.0000` max diff vs PyTorch, ~`4–15 ms` live serverless latency). |
| `frontend/src/server/store.ts`, `openalex.ts`, `refParser.ts`, `stanceAndBrief.ts`, `pipeline.ts` | Serverless data loader (with static `src/server/data/` tracing), Risk-Aware OpenAlex batch crawler, `.bib`/`.pdf` reference extractor, Gemini 3.5 Flash-Lite NLI + strictly DOI-grounded Forensic Brief generator (with deterministic fallback), and SSE audit orchestrator. |
| `frontend/src/app/api/**` (9 routes) | Full REST + SSE API surface under `/api/*` with `maxDuration = 60` for live crawls and uploads. |
| `frontend/next.config.ts`, `frontend/vercel.json`, `frontend/src/lib/api.ts` | Enabled `outputFileTracingIncludes` for `src/server/data/**`, same-origin default API base URL, and `sessionStorage` live-audit fallback. |

---

## 3. Checkpoint 6 Live HTTPS Stress-Test Matrix (`https://epi-cite.vercel.app`)

| Verification Check | Live Production Result |
| :--- | :--- |
| **SSR Pages** (`/`, all 4 `/audit/showcase-*`) | **PASS** — `200 OK` across all 5 routes (`286ms–482ms`) |
| **`GET /api/health`** | **PASS** — `200 OK` (`125ms`), `retraction_watch_count: 64,752`, `showcases_loaded: 4`, `epignn_loaded: true`, `nli_loaded: true` |
| **All 4 Frozen Showcases** (`GET /api/showcase` + `/api/audit/*`) | **PASS** — `lesne-2006` (`5.7` Compromised, 5 ret.), `lk-99-2023` (`67.9` Watchlist, 5 contr.), `wakefield-1998` (`3.9` Compromised, 3 ret.), `attention-2017` (`84.1` Verified, 0 ret.) — all with live `gemini-3.5-flash-lite` briefs (`7–9` cited DOIs) |
| **5× Rapid What-If Simulations** (`POST /api/simulate`) | **PASS** — Avg RTT **`393ms`** (Max `426ms`, under `<500ms` gate), `EpiGNN` forward pass **`4.17ms–15.23ms`**; stateless inline `graph_payload` verified (`5.12ms` EpiGNN, `6` affected nodes) |
| **PyTorch Model Card** (`GET /api/model-card`) | **PASS** — `EpiGNN v1.0`, held-out **ROC-AUC `0.8867`**, **F1 `0.7917`**, **Monotonicity `100.0%`** |
| **Sample `.bib` & Upload** (`GET /api/audit/sample-bib` + `POST /api/audit/upload`) | **PASS** — `.bib` (`10.6s`): `8/8` refs resolved, `2` retracted ancestors caught, `gemini-3.5-flash-lite` brief; `.pdf` (`5.7s`): `4/4` refs resolved, `1` retracted ancestor caught (`55.1` Watchlist) |
| **3 Brand-New Live DOIs via SSE** (`POST /api/audit/paper/stream`) | **PASS** — `10.1038/nature04533` (`5.3s`, `5.7` Compromised, `8` `metadata_fallback` edges, Gemini brief); `10.1126/science.aac4716` (`12.0s`, `91.1` Verified, `17` NLI edges, Gemini brief); `10.1038/nature14539` (`2.2s`, `81.5` Verified, `11` `metadata_fallback` edges) |
| **Gemini Rate-Limit Graceful Fallback** | **PASS** — Organically verified on rapid 5th live call within 30s (`10.1038/nature14539`), falling back cleanly to `deterministic_fallback` (`6` verified cited DOIs, `0` errors) |
| **Same-Origin HTTPS & CORS** | **PASS** — Zero cross-origin preflights or CORS failures (`https://epi-cite.vercel.app/api/*`) |

---

## 4. Readiness for Phase 7

EpiCite is live, fast, and stress-tested at **https://epi-cite.vercel.app**. Next up is **Phase 7: Publication-Grade `README.md`, High-Res Screenshots, Timed Demo Video Script (2.5–3.5 min) & Early Devpost Submission** (ahead of the Dec 26, 2026 @ 5:00 AM GMT+7 deadline).
