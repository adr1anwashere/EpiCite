# Blueprint — EpiCite (*Epidemiology for Scientific Citations*)

> **Tagline:** *See the hidden blast radius of retracted and contradicted science before you cite it.*
> **Event:** SLAY HACKS 2026 | **Deadline:** Dec 26, 2026 @ 5:00 AM GMT+7 | **Mode:** Solo Build
> **Status:** Senior-Reviewed Architecture & Checkpointed Phased Execution Plan

---

## 1. Executive Summary

Researchers, students, and AI summarizers routinely treat scientific papers as standalone truths. Yet when a foundational paper is **retracted for data fabrication** or **refuted by failed replications**, thousands of downstream papers that built on it remain published and cited—creating silent **"citation contagion."**

**EpiCite** treats scientific trust like epidemiology. Given any paper (DOI, arXiv ID, title) or a researcher's own draft bibliography (PDF / `.bib`), EpiCite:
1. **Crawls** a bounded, risk-aware multi-hop citation network (up to 3 hops, batch-fetched in ~2–4s) using **OpenAlex**, **CrossRef**, and the open **Retraction Watch** database.
2. **Classifies citation stance** with a pretrained **PyTorch NLI model** (`Supports`, `Contradicts`, `Neutral`).
3. **Computes multi-hop epistemic contagion** using **EpiGNN**—a custom, pure-PyTorch 3-layer Graph Attention & Message-Passing Network trained on real scientific graphs with non-circular ground-truth labels and monotonic counterfactual constraints. Each GNN layer directly emits a per-hop integrity snapshot (`Hop 0 → Hop 1 → Hop 2 → Hop 3`).
4. **Explains the blast radius** via a strictly grounded **Gemini Forensic Audit Brief**, paired with an interactive graph workbench featuring a live **What-If Retraction Simulator** and **True GNN Layer-by-Layer Contagion Playback**.

---

## 2. Core User Flows

### Flow A: 1-Click Famous Controversy Showcase (Zero-Friction Judge Demo)
Pre-seeded real-world cases load in <300ms from bundled SQLite snapshots (surviving cold restarts):
1. **Alzheimer's Amyloid-Beta Oligomer (`Aβ*56`, Lesné et al. 2006 — Retracted 2024):** High-impact retraction whose multi-hop blast radius spans hundreds of neuroscience papers.
2. **LK-99 Room-Temperature Superconductor (2023):** High-velocity failed-replication & contradiction cluster (not formally retracted, yet strongly refuted across citing replication papers).
3. **Wakefield et al. (1998, *Lancet* — Retracted 2010):** Textbook retracted study with long-tail persistent downstream citations.
4. **Healthy Control Benchmark (*Attention Is All You Need*, Vaswani et al. 2017):** High-integrity green graph demonstrating calibrated specificity (proving the model does not flag everything red).

### Flow B: Live Single-Paper Lookup (With Real SSE Progress)
- User pastes a **DOI**, **arXiv URL/ID**, or **paper title**.
- Real-time Server-Sent Events (SSE) progress bar reports actual backend stages (`1/4 Crawling citation tree → 2/4 Scoring stance with PyTorch NLI → 3/4 Propagating contagion via EpiGNN → 4/4 Writing Forensic Brief`).
- Renders the full interactive graph, overall **Epistemic Integrity Score (0–100)**, risk tier (`Verified`, `Watchlist`, `Contested`, `Compromised`), and the grounded Forensic Brief.

### Flow C: Draft Paper / Bibliography Health Check (PDF or `.bib` Upload)
- Researcher drags & drops their draft **PDF** or **BibTeX (`.bib`)** file — or clicks **"Load Sample Bibliography (.bib)"** for a 1-click test without uploading a local file.
- 3-tier reference extractor pulls DOIs, arXiv IDs, and fallback reference titles (transparently reporting *"Resolved X of Y extracted references"*), builds a unified **Bibliography Risk Graph** checking direct citations + 2-hop upstream ancestors, and highlights exact compromised references.

### Flow D: Interactive Graph Workbench ("Whoa" Features)
- **What-If Retraction Simulator:** Click *any* paper node and flip **"Simulate Retraction"** → triggers `POST /api/simulate` (<100ms pure-PyTorch `EpiGNN` re-inference) and animates live score deltas across every downstream node (*"If this paper were retracted tomorrow, 14 downstream papers lose >25 integrity points"*).
- **True GNN Hop-by-Hop Contagion Playback:** Slider (`Hop 0 → Hop 1 → Hop 2 → Hop 3`) + Play/Pause directly visualizes **Layer 0 → Layer 3 outputs of `EpiGNN`** as contagion ripples outward from retracted/contradicted nodes.
- **Node & Edge Inspector Drawer:** Click any node to view metadata, Retraction Watch reason/date, Epistemic Integrity breakdown, and top upstream risk contributors (from GNN attention weights $\alpha_{ij}$). Click any edge to inspect PyTorch NLI probability bars (`Supports / Contradicts / Neutral`) and premise/hypothesis text.
- **Exportable Forensic Audit Brief & Model Card:** 1-click download as **Markdown (`.md`)** or **Print/PDF**, shareable permalink (`/audit/[id]`), and an in-app **"PyTorch Model Card"** modal displaying real training/ablation metrics.

---

## 3. System Architecture

```mermaid
flowchart LR
    U["User / Researcher Browser"] --> FE["Next.js App Router (Vercel)"]

    subgraph FE_Modules["Frontend Workbench"]
        G["Interactive Citation Graph (React Flow + Dagre)"]
        S["What-If Simulator & GNN Hop Playback"]
        B["Forensic Brief, PDF/BibTeX Upload & Model Card"]
    end
    FE --- FE_Modules

    FE <-->|"REST JSON + SSE Progress Stream"| API["FastAPI Backend (HF Spaces - 16GB RAM Docker)"]

    subgraph DataLayer["Data & Risk-Aware Ingestion"]
        OA["OpenAlex Batch API (50 works/req) + CrossRef"]
        RW["Retraction Watch CSV (Pre-Indexed in SQLite)"]
        PARSE["3-Tier PDF / BibTeX Reference Extractor"]
        DB[("SQLite Cache + Bundled Showcase Snapshots")]
    end

    subgraph MLLayer["Hybrid Pure-PyTorch + LLM Engine"]
        NLI["Stage 1: PyTorch NLI Stance Model (DeBERTa-v3-xsmall, Baked in Image)"]
        GNN["Stage 2: Custom Pure-PyTorch EpiGNN (3-Layer GAT + Per-Hop Outputs)"]
        GEM["Stage 3: Gemini 2.5 Flash (Grounded Brief + Deterministic Fallback)"]
    end

    API --> DataLayer
    DataLayer --> NLI
    NLI --> GNN
    GNN --> GEM
    GNN <-->|"Fast <100ms Re-Inference (What-If)"| API
    API <--> DB
```

---

## 4. Senior Architectural Review & Hardened Engineering Decisions

Before writing code, the blueprint was audited for real-world solo hackathon traps. These 6 hardened decisions are locked in:

1. **Non-Circular `EpiGNN` Supervision (No Synthetic Formula Mimicking):**
   - Instead of training a neural net on arbitrary hand-made labels, `EpiGNN` is trained with a **dual objective**:
     - **Real Held-Out Masking Loss:** On real OpenAlex + Retraction Watch subgraphs (and SciFact-grounded citation edges), mask target node status (`retracted` / `expression of concern` / `refuted`) and predict epistemic risk purely from citation neighborhood topology + NLI stance signals. This yields **authentic, non-circular ROC-AUC and F1** on real held-out papers.
     - **Monotonic Counterfactual Regularization:** Pairwise hinge loss guaranteeing that flipping an upstream dependency's `is_retracted` from `0 → 1` strictly decreases (or never increases) downstream integrity scores proportionally to citation dependency weight. This makes the **What-If Retraction Simulator** mathematically faithful.
2. **Risk-Aware Priority BFS Crawler (Prevents Citation Explosion):**
   - Popular papers have 10,000+ citing papers. The crawler separates **Upstream Dependencies (`referenced_works`)** from **Downstream Blast Radius (`cited_by`)**, uses OpenAlex's **batch filter (`openalex_id:W1|W2|...|W50`)** to fetch 50 works per single HTTP request (~2–4s total), prioritizes retracted/high-impact nodes, and enforces hard bounds (`max_nodes = 45`, `max_edges = 90`, `15s` crawl budget).
3. **Abstract-First PyTorch NLI (Zero Semantic Scholar Rate-Limit Failures):**
   - OpenAlex reliably returns structured `abstract_inverted_index` (reconstructed cleanly in Python), whereas unauthenticated Semantic Scholar throttles aggressively (`429`). Stage 1 NLI primarily compares `(premise = citing abstract/conclusion, hypothesis = cited title + core claim)` with `max_length=256` under `torch.inference_mode()`. Optional Semantic Scholar context enrichment runs strictly best-effort with a 2s timeout and never blocks.
4. **True Per-Hop GNN Layer Outputs for Playback Slider:**
   - `EpiGNN.forward()` returns `[scores_hop_0, scores_hop_1, scores_hop_2, scores_hop_3]` directly from its 3 message-passing layers. Moving the Hop Slider literally animates **Layer 0 → Layer 3 of the PyTorch GNN**, not a mock frontend effect.
5. **Real SSE Progress Streaming + Baked Docker Models:**
   - Live audits stream real stage events via SSE (`POST /api/audit/paper/stream`). The HF Spaces `Dockerfile` pre-downloads `DeBERTa-v3-xsmall` weights and pre-builds the Retraction Watch SQLite index at **image build time**, cutting cold start from ~60s to ~5s and eliminating runtime hub failures. The frontend pings `/api/health` on load to warm the Space proactively.
6. **Stateless Fallback on `/api/simulate` + 1-Click Sample `.bib`:**
   - `/api/simulate` resolves graphs by `audit_id` (fast path) *or* accepts an inline `graph_payload` fallback so simulations never break after a container restart. The PDF/BibTeX tab includes a **1-click Sample Bibliography** so judges can test Flow C instantly.

---

## 5. Pure-PyTorch ML Pipeline Design

### Stage 1: Pretrained PyTorch NLI Citation Stance Scorer (`StanceScorer`)
- **Model:** `MoritzLaurer/DeBERTa-v3-xsmall-mnli-fever-anli-ling-wanli` via Hugging Face `transformers` + CPU `torch` (~140MB RAM, baked into Docker image).
- **Outputs per edge:** `[p_support, p_contradict, p_neutral]` + `stance_label` + `stance_source` (`"abstract_nli"`, `"context_nli"`, or `"metadata_fallback"`).
- **Performance:** Batched inference (`batch_size=16`, `max_length=256`, `torch.inference_mode()`) scores ~60 edges in ~1.5–3 seconds on CPU. Missing abstracts explicitly use neutral prior `[0.15, 0.05, 0.80]` with `stance_source = "metadata_fallback"`.

### Stage 2: Custom Pure-PyTorch `EpiGNN` (Epistemic Contagion Network)
- **Implementation:** Self-contained pure `torch.nn` (`ml/model.py`, ~100–120 lines, zero C++ `torch-geometric` dependencies).
- **Node Input Features (`x_i`, dim = 10):**
  1. `is_retracted` (`0` or `1` — directly toggled in What-If Simulator)
  2. `retraction_severity` (`0.0–1.0` mapped from Retraction Watch reason: fabrication/falsification = `1.0`, fake peer review = `0.9`, plagiarism = `0.6`, honest error = `0.5`, editorial/duplicate = `0.25`)
  3. `log_citation_count` (normalized)
  4. `paper_age_years` (normalized)
  5. `direct_contradict_ratio` (share of incoming edges with `p_contradict > 0.5`)
  6. `direct_support_ratio` (share of incoming edges with `p_support > 0.5`)
  7. `reference_count_norm` (dependency fan-out)
  8. `has_expression_of_concern` (`0` or `1`)
  9. `open_access_flag` (`0` or `1`)
  10. `hop_distance_norm` (distance from root paper)
- **Edge Input Features (`e_ij`, dim = 5):**
  1. `p_support` (Stage 1 NLI)
  2. `p_contradict` (Stage 1 NLI)
  3. `p_neutral` (Stage 1 NLI)
  4. `edge_direction` (`+1` = depends-on upstream, `-1` = cited-by downstream)
  5. `citation_weight` (`1 / sqrt(max(out_degree, 1))`)
- **Architecture:**
  - Node encoder (`10 → 32`, `LayerNorm`, `GELU`) + Edge encoder (`5 → 16`, `LayerNorm`, `GELU`).
  - **3 Edge-Conditioned Graph Attention Layers** (Layers 1–3 correspond to Hops 1–3):
    - Attention $\alpha_{ij} = \text{softmax}_j(\text{LeakyReLU}(a^T [h_i \| h_j \| e_{ij}]))$.
    - Residual gated message update preserving intrinsic node reliability while absorbing weighted upstream contagion.
    - Shared Integrity Head (`32 → 16 → 1`, `Sigmoid`) applied after **Layer 0 (intrinsic)**, **Layer 1**, **Layer 2**, and **Layer 3** to emit `per_hop_scores` and `edge_attention_weights`.
- **Evaluation Report (`ml/artifacts/eval_report.json`):**
  - Held-out **ROC-AUC & F1** on masked real retracted/contested papers (OpenAlex + Retraction Watch corpus).
  - **Monotonicity Pass Rate** (% of What-If upstream retractions producing strictly non-increasing downstream scores; target: `>99%`).
  - **Ablation Comparison:** `EpiGNN` vs. (a) Naive 1-Hop Retraction Lookup and (b) Fixed Exponential Hop-Decay Baseline.

### Stage 3: Grounded Gemini Forensic Brief (`ForensicBriefService`)
- **Model:** `gemini-2.5-flash` via `google-genai` SDK.
- **Strict Grounding:** Receives only verified graph JSON (real DOIs, Retraction Watch reasons, `EpiGNN` attention paths, NLI contradiction snippets). Every claim must cite `[DOI / Node ID]` inline.
- **Fallback:** Deterministic template forensic brief if API key is absent or rate-limited.

---

## 6. Data Sources, SQLite Schema & FastAPI Contract

### Free Data Sources
- **OpenAlex API** (`https://api.openalex.org`, polite pool via `mailto`): metadata, DOIs, `is_retracted`, `referenced_works`, `cited_by_count`, `abstract_inverted_index`.
- **Retraction Watch Open CSV** (Crossref Labs GitLab): authoritative retraction reasons, nature, and dates — indexed into SQLite at build time for O(1) DOI lookup.
- **CrossRef API** (`https://api.crossref.org`): fallback DOI/title resolver for PDF/BibTeX uploads.

### SQLite Schema (`epicite.db`)
1. `retraction_watch (doi TEXT PK, title TEXT, reason TEXT, severity REAL, retraction_date TEXT, retraction_nature TEXT, original_paper_date TEXT)`
2. `papers_cache (openalex_id TEXT PK, doi TEXT INDEX, title TEXT, year INT, authors_json TEXT, abstract TEXT, is_retracted INT, cited_by_count INT, referenced_works_json TEXT, fetched_at TEXT)`
3. `audits (audit_id TEXT PK, mode TEXT, root_title TEXT, root_doi TEXT, integrity_score REAL, risk_tier TEXT, graph_json TEXT, brief_json TEXT, is_showcase INT, created_at TEXT)`

### FastAPI Endpoints
| Endpoint | Method | Purpose |
| :--- | :---: | :--- |
| `/api/health` | `GET` | Confirms PyTorch NLI, `EpiGNN` weights, and Retraction Watch SQLite index are ready |
| `/api/showcase` | `GET` | Lists the 4 pre-seeded showcase audits (instant load) |
| `/api/audit/paper` | `POST` | Synchronous JSON audit for DOI / arXiv / Title (great for API tests & docs) |
| `/api/audit/paper/stream` | `POST` | SSE stream emitting live stage progress events + final `AuditResponse` |
| `/api/audit/upload` | `POST` | Multipart `.pdf` or `.bib` upload → 3-tier reference extractor → Bibliography Risk Graph |
| `/api/audit/sample-bib` | `GET` | Returns a realistic sample `.bib` file containing hidden upstream retractions for 1-click testing |
| `/api/audit/{audit_id}` | `GET` | Loads a cached/shared audit by ID |
| `/api/simulate` | `POST` | Input: `{ audit_id?, graph_payload?, toggled_retracted_ids }` → <100ms `EpiGNN` re-inference returning updated per-hop scores & deltas |
| `/api/model-card` | `GET` | Serves `ml/artifacts/eval_report.json` + architecture summary |

---

## 7. Frontend Architecture (Next.js App Router)

- **Stack:** Next.js 15+ (App Router, TypeScript), Tailwind CSS, **`@xyflow/react` (React Flow)** + **`dagre`** auto-layout, `lucide-react`.
- **Design Token Slot:** All visual tokens (colors, fonts, radii, glass/surface tokens, risk palettes) are isolated in `frontend/src/app/globals.css` and `tailwind.config` so the user's upcoming **Design `.md`** plugs in cleanly during **Phase 5** without refactoring business logic.
- **Core Pages & Modules:**
  - `/` — Launcher with Single-Paper Search tab, PDF/BibTeX Upload tab (+ 1-click Sample `.bib`), 4 Famous Controversy Showcase cards, and silent `/api/health` warm-up ping.
  - `/audit/[id]` — Interactive Workbench: Top KPI Bar (Integrity Score, Risk Tier, Retracted Ancestors, Contradictions, Export `.md`/Print, Share Link, PyTorch Model Card button), Center React Flow Canvas (color-coded nodes, animated contagion paths), Bottom GNN Hop Playback & What-If Control Bar, Right Tabbed Drawer (Grounded Forensic Brief with clickable node focus + Node/Edge Inspector with What-If Retraction Toggle & PyTorch NLI probability bars).

---

## 8. Phased Development Plan & Checkpoints (Beginning to End)

*Target completion: **Evening of Dec 25, 2026** (buffer ahead of **Dec 26, 2026 @ 5:00 AM GMT+7**). Do not start the next phase until the current phase's **Checkpoint Gate** passes.*

---

### Phase 0: Workspace & Environment Foundation
**Target:** Day 1 Morning (Dec 15–16)
**Goal:** Establish a clean monorepo, Python & Node toolchains, environment templates, and shared API schemas so ML, backend, and frontend speak one exact contract.

- [x] Initialize monorepo directories: `ml/`, `backend/`, `frontend/`, `docs/`, `.gitignore`, `.env.example`.
- [x] Set up Python 3.11+ virtual environment with CPU-compatible PyTorch, FastAPI, `httpx`, `transformers`, `pypdf`, `pytest`.
- [x] Initialize Next.js (App Router + TypeScript + Tailwind + `@xyflow/react` + `dagre` + `lucide-react`) in `frontend/`.
- [x] Define shared Pydantic schemas in `backend/app/schemas.py` (`PaperNode`, `CitationEdge`, `AuditResponse`, `SimulationRequest`, `SimulationResponse`, `ModelCardResponse`) and mirror them in `frontend/src/lib/types.ts`.

> **CHECKPOINT 0 (Gate):**
> - `python -c "import torch, fastapi, transformers; print(torch.__version__)"` succeeds cleanly.
> - `uvicorn app.main:app` serves `GET /api/health` → `200 OK`.
> - `cd frontend && npm run build` passes with zero TypeScript errors.

---

### Phase 1: Retraction Watch Index, Risk-Aware Crawler & PDF/BibTeX Parser
**Target:** Day 1 Afternoon–Evening (Dec 16)
**Goal:** Prove live, fast, bounded multi-hop citation graph ingestion from real scientific APIs plus reference extraction from uploaded `.pdf` and `.bib` files.

- [x] Build `backend/app/db/database.py` (SQLite schema for `retraction_watch`, `papers_cache`, `audits`) and `backend/scripts/index_retraction_watch.py` (downloads Crossref Labs Retraction Watch CSV, maps retraction reasons → `severity` in `[0.25, 1.0]`, bulk-inserts indexed by normalized DOI).
- [x] Build `backend/app/services/openalex.py`:
  - Resolves DOI, arXiv ID, or title query to an OpenAlex work.
  - Reconstructs clean abstracts from `abstract_inverted_index`.
  - Implements **Risk-Aware Priority BFS Crawler** using OpenAlex batch filters (`50 works/request`), separating upstream dependencies & top downstream blast radius, capped at `max_nodes=45`, `max_edges=90`, `15s` timeout, backed by SQLite `papers_cache`.
- [x] Build `backend/app/services/reference_parser.py`: 3-tier `.bib` + `.pdf` extractor (handles wrapped DOIs, arXiv IDs, and fallback title resolution via OpenAlex/CrossRef) + create `backend/seed_data/sample_bibliography.bib`.
- [x] Write unit + integration tests in `backend/tests/test_ingestion.py`.

> **CHECKPOINT 1 (Gate):**
> - SQLite `retraction_watch` table contains indexed DOIs and resolves Lesné 2006 & Wakefield 1998 in `<5ms` with real retraction reasons.
> - CLI smoke test crawls a real 3-hop citation graph for **Alzheimer's 2006** and **LK-99** in `<10s` (first run) and `<1s` (cached), returning 20–45 valid nodes & edges.
> - `sample_bibliography.bib` and a real academic PDF parse cleanly and resolve references without errors. `pytest backend/tests/test_ingestion.py` passes 100%.

---

### Phase 2: Pure-PyTorch ML Engine (`StanceScorer` + Real-Data `EpiGNN`)
**Target:** Days 2–3 (Dec 17–18)
**Goal:** Build, train, evaluate, and benchmark the complete pure-PyTorch two-stage ML pipeline—with real non-circular metrics you can proudly show Dr. Aliza.

- [x] **Stage 1 (`backend/app/services/stance_scorer.py`):** Implement batched PyTorch NLI inference with `MoritzLaurer/DeBERTa-v3-xsmall-mnli-fever-anli-ling-wanli` (`max_length=256`, `torch.inference_mode()`), explicit `metadata_fallback` when abstracts are absent, and optional best-effort Semantic Scholar context enrichment (2s timeout).
- [x] **Training Dataset (`ml/build_dataset.py`):** Harvest ~300–400 real OpenAlex citation subgraphs anchored on real retracted papers from Retraction Watch + matched healthy controls, run Stage 1 NLI edge scoring, and save compact processed graph tensors (`ml/data/dataset.pt`).
- [x] **Stage 2 (`ml/model.py`):** Implement pure-`torch.nn` 3-layer **Edge-Conditioned `EpiGNN`** returning:
  - `final_scores` (`[N]`)
  - `per_hop_scores` (`[4, N]` for Hop 0, 1, 2, 3)
  - `edge_attention` (`[E]` normalized importance weights for UI explainability)
- [x] **Training & Evaluation (`ml/train.py`):** Train `EpiGNN` using real held-out masked-node supervision + monotonic counterfactual retraction loss. Benchmark against:
  1. Naive 1-hop retraction lookup baseline
  2. Fixed exponential hop-decay baseline
- [x] Save trained checkpoint to `ml/artifacts/epignn.pt` and structured metrics to `ml/artifacts/eval_report.json` (ROC-AUC, F1, MAE, monotonicity pass rate, CPU inference latency).

> **CHECKPOINT 2 (Gate):**
> - `python ml/train.py --eval-only` runs cleanly on CPU and outputs `ml/artifacts/eval_report.json`.
> - `EpiGNN` beats both baselines on held-out ROC-AUC / F1, achieves `>=98%` counterfactual monotonicity pass rate, and runs forward inference on a 45-node graph in `<50ms` on CPU.
> - Flipping `is_retracted` from `0 → 1` on a root paper visibly lowers downstream nodes' integrity scores across Hops 1–3.

---

### Phase 3: Backend Orchestrator, SSE Streaming, What-If API, Gemini Brief & Showcases
**Target:** Day 4 (Dec 19)
**Goal:** Wire the entire backend end-to-end—making every API endpoint, real-time progress stream, What-If simulator, and pre-seeded showcase rock solid.

- [x] Build `backend/app/services/gnn_service.py` (loads `epignn.pt` once at startup, constructs node/edge tensors, runs inference & fast What-If counterfactual re-inference).
- [x] Build `backend/app/services/forensic_brief.py` (strictly grounded `gemini-2.5-flash` brief citing exact `[DOI]` nodes + deterministic template fallback if API key is missing/throttled).
- [x] Build `backend/app/services/audit_pipeline.py` (orchestrates crawl → Retraction Watch enrich → PyTorch NLI → `EpiGNN` → Gemini Brief → SQLite save, emitting progress events for SSE).
- [x] Wire all FastAPI routers: `/api/health`, `/api/showcase`, `/api/audit/paper`, `/api/audit/paper/stream`, `/api/audit/upload`, `/api/audit/sample-bib`, `/api/audit/{audit_id}`, `/api/simulate`, `/api/model-card`.
- [x] Run `backend/scripts/generate_showcases.py` to generate and freeze the **4 real pre-seeded showcase snapshots** (Alzheimer's 2006, LK-99, Wakefield 1998, *Attention Is All You Need*) into `backend/seed_data/showcases.json` and auto-load them into SQLite on startup.
- [x] Write API integration tests (`backend/tests/test_api.py`).

> **CHECKPOINT 3 (Gate):**
> - `pytest backend/tests/` passes 100% (including mocked & live smoke tests).
> - `GET /api/showcase` returns all 4 frozen real-world cases in `<200ms`.
> - `POST /api/simulate` recomputes a 45-node graph's What-If retraction blast radius in `<100ms` (both via `audit_id` and stateless `graph_payload`).
> - `POST /api/audit/paper/stream` streams real SSE progress events and completes a live audit with a grounded Gemini Forensic Brief.

---

### Phase 4: Frontend Core Workbench (Functional Vertical Slice)
**Target:** Days 5–6 (Dec 20–21)
**Goal:** Build the complete interactive web application connected to the live local backend, using cleanly tokenized styles ready for the upcoming Design `.md`.

- [x] Build `frontend/src/lib/api.ts` (typed REST client + SSE stream reader + Markdown/Print export utilities).
- [x] Build Landing / Audit Launcher (`/`):
  - Single-Paper DOI / arXiv / Title search bar + example quick-fills.
  - Drag-and-drop PDF / `.bib` upload tab + **1-click "Try Sample Bibliography"** button.
  - 4 Famous Controversy Showcase cards showing live integrity badges.
  - Live SSE progress stepper during active audits + silent `/api/health` warm-up call.
- [x] Build Audit Workbench (`/audit/[id]`):
  - **Top KPI Bar:** Epistemic Integrity Gauge (0–100), Risk Tier badge, Retracted Ancestors, Contradicting Edges, Share Link, Export `.md` / Print PDF, and **"PyTorch Model Card"** modal button.
  - **Interactive Graph Canvas (`GraphCanvas.tsx`):** React Flow + `dagre` layout, custom paper nodes (color-coded by integrity score, badges for Retracted / Simulated-Retracted / Root), weighted edges (red dashed for `Contradicts`, green for `Supports`, pulsing contagion highlight along high-attention risk paths).
  - **Right Docked Drawer:**
    - *Forensic Brief Tab:* Renders Gemini brief with clickable `[DOI]` chips that pan & focus the matching graph node.
    - *Node / Edge Inspector Tab:* Full metadata, Retraction Watch reason/date, `EpiGNN` top upstream contributors, PyTorch NLI probability bars (`Supports / Contradicts / Neutral`), and **"Simulate Retraction" toggle**.
  - **Bottom Playback & Simulation Bar:** Hop Slider (`Hop 0 → Hop 3`) with Play/Pause reading true `EpiGNN` layer snapshots + active What-If delta summary & "Reset Simulation" button.

> **CHECKPOINT 4 (Gate):**
> - Full end-to-end walkthrough works cleanly in the browser against local FastAPI:
>   1. Click **Alzheimer's 2006** showcase → loads in `<1s`.
>   2. Scrub **Hop 0 → Hop 3** slider → node colors & scores visibly evolve from `EpiGNN` layers.
>   3. Click a healthy node → flip **"Simulate Retraction"** → downstream scores drop live in `<300ms` end-to-end.
>   4. Run a **live DOI search** → SSE stepper advances through all 4 real stages and renders the graph.
>   5. Click **"Try Sample Bibliography"** → renders the Bibliography Risk Graph.
>   6. Export Markdown brief & open PyTorch Model Card modal.
> - `npm run build` succeeds with zero TypeScript/lint errors.

---

### Phase 5: Visual Design System Application & UX Polish
**Target:** Day 7 (Dec 22)
**Goal:** Apply the user's visual **Design `.md`** specification across every surface, typography token, graph node, animation, and responsive breakpoint so the UI hits 20/20 on Design & UX.

- [x] Ingest user's Design `.md` and map all tokens into `frontend/src/app/globals.css` and Tailwind theme config.
- [x] Polish custom React Flow nodes, edge animations, contagion glow states, hover tooltips, skeleton loaders, and empty/error states.
- [x] Verify print stylesheet (`@media print`) produces a clean, publication-grade Forensic Audit Report PDF.
- [x] Verify responsive usability on 1280px–1440px laptop screens (common judge screen size) as well as wider monitors.
- [x] Add subtle, unobtrusive onboarding hints (e.g., *"Tip: Click any node to simulate its retraction"*).

> **CHECKPOINT 5 (Gate):**
> - Visual QA pass across Home, Workbench, What-If active state, Model Card modal, and Print Preview confirms full alignment with the user's Design `.md` and zero overlapping/clipped text at `1280x800` and `1440x900`.
> - Zero console errors or uncaught React warnings during full user journey.

---

### Phase 6: Containerization, Free Cloud Deployment & Live Stress-Testing
**Target:** Day 8 (Dec 23)
**Goal:** Ship both backend and frontend live to production URLs early so there is zero last-minute deployment panic.

- [x] Write production `backend/Dockerfile` + `render.yaml` (CPU-only PyTorch wheel, build-time NLI preload, Retraction Watch SQLite index + seed showcases) for self-hosted / container deployments.
- [x] Export trained PyTorch `EpiGNN` weights (`epignn_weights.json`, verified `0.0000` max parity diff vs PyTorch), compressed 64,752-DOI Retraction Watch index (`retraction_watch.json.gz`), showcases, and eval report into `frontend/src/server/data/` and implement all 9 `/api/*` Next.js serverless routes for zero-card, zero-cold-start **Vercel Hobby** production deployment (pivoted from HF Spaces 402 Pro / Render card verification gates while keeping the full Python/PyTorch backend in-repo).
- [x] Deploy `frontend/` live to **Vercel** (`https://epi-cite.vercel.app`) with `GEMINI_API_KEY` configured on Production & Preview (same-origin `/api/*`, zero CORS issues).
- [x] Run live production stress-test matrix against `https://epi-cite.vercel.app`:
  - Cold-start & SSR load time check (`/` + all 4 `/audit/showcase-*` → `200 OK`, `286–482ms`)
  - All 4 showcase cases (`lesne-2006`, `lk-99-2023`, `wakefield-1998`, `attention-2017`)
  - 3 brand-new live DOIs via SSE (`10.1038/nature04533`, `10.1126/science.aac4716`, `10.1038/nature14539` — verified `19` `metadata_fallback` edges when abstracts are absent)
  - Real `.pdf` upload + Sample `.bib` upload (`8/8` refs resolved, `2` retracted ancestors caught)
  - 5× rapid What-If simulation toggles (avg RTT `393ms < 500ms`, EpiGNN forward pass `4.17–15.23ms`, both stateful & stateless `graph_payload`)
  - Verified Gemini graceful `deterministic_fallback` under free-tier RPM spike (zero crashes, grounded 6-DOI brief returned in `2.2s`).

> **CHECKPOINT 6 (Gate):**
> - Live Vercel URL and HF Space `/api/health` both return `200 OK` over HTTPS with zero CORS errors.
> - Every flow (Showcase, Live DOI, PDF/BibTeX upload, What-If Simulator, Hop Playback, Model Card, Export) passes end-to-end on the **public deployed URL** in an incognito browser window.

---

### Phase 7: Demo Video, Repo Documentation & Early Devpost Submission
**Target:** Days 9–10 (Dec 24–25 — Submit well before Dec 26 @ 5:00 AM GMT+7)
**Goal:** Nail **Presentation & Impact (20%)** with a memorable 3-minute demo video, crisp screenshots, reproducible GitHub repo, and compelling Devpost writeup.

- [x] Write publication-grade `README.md` (problem statement, architecture Mermaid diagram, PyTorch `EpiGNN` model card & ablation table, local setup instructions, live demo link).
- [x] Author 6-shot high-res screenshot guide & timed **3:00 Demo Video script** (`docs/DEMO_VIDEO_AND_SCREENSHOTS.md`) — *ready for solo creator screen recording & screenshot capture on `https://epi-cite.vercel.app`*:
  - `0:00–0:28` Hook: The hidden "citation contagion" problem (*paper isn't retracted, yet built on retracted foundations*).
  - `0:28–1:12` Live Showcase: Alzheimer's 2006 blast radius + **Hop 0 → Hop 3 GNN playback** + grounded Forensic Brief.
  - `1:12–1:55` **"Whoa" Moment:** Live **What-If Retraction Simulator** + clicking an edge to inspect PyTorch NLI probabilities & `EpiGNN` attention attribution.
  - `1:55–2:30` Practical Researcher Value: Drag-and-drop Bibliography audit catching a hidden 2-hop upstream retraction.
  - `2:30–3:05` Under the Hood: Real pure-PyTorch `EpiGNN` Model Card (held-out ROC-AUC & ablation vs. baselines) + Responsible AI guardrails.
- [x] Draft complete Devpost submission kit (`docs/DEVPOST_SUBMISSION.md`: Problem, Solution, AI Implementation, Evaluation Metrics, Challenges, Built With tags, Live Demo URL, GitHub URL) — *ready to paste & publish on Devpost once video/screenshots are attached*.
- [x] Final verification pass (`pytest backend/tests/` 26/26 passing, `npm run lint` 0 errors, zero leaked secrets in tracked files, live HTTPS stress-test passing on `https://epi-cite.vercel.app`).

> **CHECKPOINT 7 (Final Submission Gate):**
> - Live URL loads cleanly in incognito, GitHub repo is public with clean `README.md` and zero leaked secrets, demo video audio/visuals are sharp (<4 min), and Devpost submission is locked in **at least 6 hours before Dec 26 @ 5:00 AM GMT+7**.

---

## 9. Risk Register & Mitigations

| Risk | Severity | Mitigation |
| :--- | :---: | :--- |
| **Circular ML labels weakening judge credibility** | High | Real held-out masked-node supervision on Retraction Watch + OpenAlex subgraphs, paired with counterfactual monotonicity loss and honest baseline ablations in `eval_report.json`. |
| **OpenAlex citation explosion / slow crawls** | High | Risk-aware priority BFS + OpenAlex batch endpoint (`50 works/request`) + hard cap (`45 nodes / 90 edges / 15s`) + SQLite cache + 4 instant frozen showcase snapshots. |
| **Semantic Scholar 429 rate-limiting** | Medium | Abstract-first PyTorch NLI using OpenAlex `abstract_inverted_index`; Semantic Scholar contexts strictly optional with 2s timeout and zero blocking. |
| **HF Spaces cold-start timeout / PyTorch OOM** | High | CPU-only PyTorch wheel + compact `DeBERTa-v3-xsmall` (~140MB) + tiny `EpiGNN` (~200KB) baked into Docker image on free 16GB RAM HF Space + frontend `/api/health` warm-up ping. |
| **Gemini API quota limit during judging** | Medium | Cached briefs in SQLite + deterministic forensic brief fallback so an audit never errors out. |
| **Solo scope creep before Dec 26** | High | Strict Checkpoint Gates (Phases 0–7): no auth/accounts, no full-text ancestor PDF OCR, no C++ `torch-geometric`, early live deployment on Day 8. |
