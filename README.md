# EpiCite — Epidemiology for Scientific Citations

**Trace the hidden multi-hop blast radius of retracted and contested science using OpenAlex, Retraction Watch, PyTorch NLI, and a custom 3-layer pure-PyTorch Graph Neural Network (`EpiGNN`).**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-epi--cite.vercel.app-1B3A6B?style=flat-square)](https://epi-cite.vercel.app)
[![Demo Video](https://img.shields.io/badge/Demo%20Video-YouTube%201080p-C23B3B?style=flat-square)](https://www.youtube.com/watch?v=ltCGIDY5MxI)
[![PyTorch](https://img.shields.io/badge/PyTorch-2.15%20Pure%20torch.nn-B91C1C?style=flat-square)](ml/model.py)
[![Retraction Watch](https://img.shields.io/badge/Retraction%20Watch-64%2C752%20DOIs-B45309?style=flat-square)](backend/scripts/index_retraction_watch.py)
[![SLAY HACKS 2026](https://img.shields.io/badge/SLAY%20HACKS-2026-15803D?style=flat-square)](https://slayy-hacks.devpost.com/)

> **Live App:** https://epi-cite.vercel.app (zero login, instant showcases + live DOI/PDF/BibTeX auditing)
> **Demo Video:** https://www.youtube.com/watch?v=ltCGIDY5MxI (3m 53s Full HD walkthrough)

---

## The Problem: Hidden Citation Contagion

Existing citation tools (Zotero, Crossref, Retraction Watch plugins) only warn you if **Paper A itself** is retracted. They go completely blind one hop deeper:

> *Paper A isn't retracted — but it builds directly on Paper B, which relies on Paper C, which was quietly retracted for image fabrication years later.*

When a landmark paper is retracted (such as the 2006 *Nature* Alzheimer's Aβ\*56 paper or the 1998 *Lancet* MMR study), hundreds of downstream papers continue citing its findings unchallenged. Researchers, peer reviewers, and students have no fast way to measure **multi-hop epistemic contagion** across a paper's citation lineage or audit their own draft manuscript's bibliography before submission.

---

## What EpiCite Does

1. **Multi-Hop Citation Contagion Audit (Paper Lookup):** Enter any DOI, arXiv ID, or paper title. EpiCite crawls up to 3 citation hops via OpenAlex, checks every DOI in `<1 ms` against **64,752 indexed Retraction Watch records**, classifies citation stances (*Supports*, *Contradicts*, *Neutral*), and propagates epistemic risk through our trained 3-layer PyTorch **`EpiGNN`**.
2. **Interactive GNN Hop Playback (`Hop 0 → Hop 3`):** Scrub across the actual hidden layer snapshots of `EpiGNN` to watch how a single retraction or contradicting cluster ripples outward from Hop 0 to Hop 3.
3. **Real-Time What-If Retraction Simulator:** Click any node in the graph and toggle **"Simulate Retraction"** to trigger live `EpiGNN` counterfactual re-inference (`~4–15 ms` compute, `<400 ms` live HTTPS RTT) — immediately revealing which downstream papers collapse and by how many points.
4. **Draft Manuscript & Bibliography Auditor (`.pdf` / `.bib`):** Drag and drop a draft PDF or BibTeX file (or click **"Try sample bibliography"**) to catch hidden direct and 2-hop upstream retractions in your own citations before submitting to a journal or conference.
5. **Strictly DOI-Grounded Forensic Audit Brief & Print-to-PDF:** Generates a structured forensic report (Verdict, Critical Risk Paths, Contradiction Signals, Recommendation) with clickable `[DOI]` evidence chips that pan and focus the corresponding graph node — plus one-click `.md` export and a clean `@media print` publication stylesheet.
6. **Transparent PyTorch Model Card:** Inspect `EpiGNN`'s architecture, parameter count, training corpus, held-out ROC-AUC / F1 / MAE / monotonicity metrics, and baseline ablation table directly inside the app.

---

## Live Pre-Seeded Real-World Showcases

Open [https://epi-cite.vercel.app](https://epi-cite.vercel.app) and click any card for instant `<1s` loading:

| Showcase | Domain & Real Status | Epistemic Integrity | Risk Tier | Graph Signals |
| :--- | :--- | :---: | :--- | :--- |
| **Lesné et al. 2006 — Aβ\*56** | Alzheimer's oligomer paper (Retracted 2024) | **5.7 / 100** | Compromised | 24 nodes · 5 retracted in blast radius |
| **LK-99 Superconductor (2023)** | Room-temp claim challenged by replications | **67.9 / 100** | Watchlist | 24 nodes · 5 contradicting NLI edges |
| **Wakefield et al. 1998 — Lancet** | Retracted MMR study with long-tail citations | **3.9 / 100** | Compromised | 24 nodes · 3 retracted in blast radius |
| **Attention Is All You Need (2017)** | Vaswani et al. Transformer (Healthy control) | **84.1 / 100** | Verified | 24 nodes · 0 retracted ancestors |

---

## System Architecture

```mermaid
flowchart LR
    U["Researcher Input<br/>DOI / Title / PDF / .bib"] --> C["Risk-Aware OpenAlex<br/>Batch Crawler (≤3 hops)"]
    C --> RW["Retraction Watch Index<br/>64,752 DOIs (<1ms lookup)"]
    RW --> NLI["Stage 1: Citation Stance NLI<br/>DeBERTa-v3-xsmall / Gemini NLI<br/>(Supports / Contradicts / Neutral)"]
    NLI --> GNN["Stage 2: Pure-PyTorch EpiGNN<br/>3-Layer Edge-Conditioned GAT<br/>(8,059 params · Hop 0–3 + α)"]
    GNN --> LLM["Stage 3: Forensic Audit Brief<br/>Gemini 3.5 Flash-Lite<br/>(Strict DOI Whitelist + Fallback)"]
    LLM --> UI["Interactive Workbench<br/>React Flow + Hop Playback<br/>+ Live What-If Simulator"]
    UI -. "Simulate Retraction<br/>(<15ms re-inference)" .-> GNN
```

### Dual Deployment Design (Full PyTorch Local/Docker + Zero-Cold-Start Vercel)
- **Full PyTorch + FastAPI Stack (`ml/` + `backend/`):** Runs end-to-end locally or in Docker (`backend/Dockerfile`) with PyTorch `2.15`, local `cross-encoder/nli-deberta-v3-xsmall` NLI inference, WAL-mode SQLite, and FastAPI SSE streaming.
- **Live Zero-Card Vercel Production (`frontend/src/server/`):** Exports the exact trained `ml/artifacts/epignn.pt` weights (`epignn_weights.json`), compressed 64,752-DOI Retraction Watch index (`retraction_watch.json.gz`), and frozen showcases into Next.js App Router `/api/*` routes. The TypeScript `EpiGNN` forward pass is verified to **`0.0000` maximum absolute difference** (on the `0–100` scale) across all `96` showcase nodes × `4` hops against PyTorch.

---

## PyTorch `EpiGNN` Model Card & Ablation Results

`EpiGNN` (`ml/model.py`) is a custom **pure-`torch.nn` 3-layer Edge-Conditioned Graph Attention Contagion Network** (`8,059` trainable parameters) requiring zero C++ PyG extensions:

- **Channel-Separated Segmented Softmax Attention:** Computes normalized attention weights `α` separately across `+1` dependency edges (retraction/weak-foundation contagion) and `-1` challenge edges (contradicting replication signals) so strong contradictions cannot be diluted by routine neutral citations.
- **Monotonic Excess-Deficit Propagation:** Uses a thresholded deficit gate `relu((1 - s_src) - 0.12)` with non-negative decay weights so retracting an upstream paper strictly degrades or maintains — never artificially boosts — downstream integrity.
- **Real Training Corpus (`ml/build_dataset.py`):** Harvested **198 real OpenAlex + Retraction Watch citation subgraphs** (`149` train / `49` held-out validation; `100` retracted anchors + `98` matched healthy controls; `2,760` NLI-scored edges). Trained with held-out masked-node supervision + counterfactual retraction monotonicity loss (`ml/train.py`).

### Held-Out Evaluation & Baseline Ablation (`ml/artifacts/eval_report.json`)

| Model | Held-Out ROC-AUC | F1 Score | MAE (↓ better) | Counterfactual Monotonicity | CPU Latency (45 nodes) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **EpiGNN (Pure-PyTorch 3-Layer GAT)** | **0.8867** | **0.7917** | **0.0309** | **100.0%** | **1.11 ms** |
| Fixed Exponential Hop-Decay Baseline | 0.5600 | 0.0769 | 0.0975 | 94.0% | 0.13 ms |
| Naive 1-Hop Retraction Lookup | 0.5600 | 0.2143 | 0.1132 | 62.0% | 0.14 ms |

---

## Responsible AI & Epistemic Honesty Guardrails

1. **No Fabricated Citation Stances (`metadata_fallback`):** When OpenAlex lacks an abstract for either paper in a citation pair, EpiCite **never guesses** `"supports"` or `"contradicts"`. It explicitly marks the edge as `Neutral` with `stance_source: "metadata_fallback"` and displays an **"Unverified / Metadata Only"** badge in the Edge Inspector.
2. **Strict DOI Grounding (Zero Hallucinated Citations):** Every `[DOI]` emitted in the Forensic Brief is validated against the exact set of nodes present in the audited graph; any ungrounded identifier is stripped before rendering.
3. **Graceful Quota & Network Fallback:** If `GEMINI_API_KEY` is absent or hits free-tier rate limits, EpiCite seamlessly switches to a deterministic, graph-grounded forensic template with zero crashes.
4. **Transparent Calibration:** Risk tiers (*Compromised* `0–39`, *Contested* `40–54`, *Watchlist* `55–74`, *Verified* `75–100`) are explicitly labeled as algorithmic epistemic risk signals backed by real Retraction Watch records and NLI probabilities — never a replacement for human peer review.

---

## Quick Start (Local Development)

### Prerequisites
- Python `3.11+`
- Node.js `20+`
- Optional: `GEMINI_API_KEY` from [Google AI Studio](https://aistudio.google.com/) (free tier works; deterministic fallback runs if omitted)

### 1. Clone & Configure Environment
```bash
git clone https://github.com/adr1anwashere/EpiCite.git
cd EpiCite
cp .env.example .env
# Optional: add your GEMINI_API_KEY in .env
```

### 2. Run the Standalone Next.js App (Fastest — Zero Python Setup)
```bash
cd frontend
npm install
npm run dev
# Open http://localhost:3000
```

### 3. Run the Full PyTorch + FastAPI Backend + Tests
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt

# Build the local Retraction Watch SQLite index (64,752 DOIs)
PYTHONPATH=backend:. python backend/scripts/index_retraction_watch.py

# Verify EpiGNN held-out evaluation & ablation metrics on CPU
PYTHONPATH=backend:. python ml/train.py --eval-only

# Run the complete pytest suite (ingestion + PyTorch ML + FastAPI API)
pytest backend/tests/

# Start FastAPI backend on :8000
PYTHONPATH=backend:. uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```
To point the frontend at your local FastAPI backend instead of the built-in Next.js API routes:
```bash
NEXT_PUBLIC_API_URL=http://127.0.0.1:8000 npm --prefix frontend run dev
```

### 4. Run the Live Stress-Test Suite
```bash
PYTHONPATH=backend:. python backend/scripts/stress_test_live.py \
  --api-url https://epi-cite.vercel.app \
  --frontend-url https://epi-cite.vercel.app
```

---

## Repository Structure

```text
EpiCite/
├── ml/                         # Pure-PyTorch EpiGNN architecture, real dataset builder & trainer
│   ├── model.py                # 3-layer Edge-Conditioned EpiGNN (8,059 params, pure torch.nn)
│   ├── build_dataset.py        # Real OpenAlex + Retraction Watch + NLI graph harvester
│   ├── train.py                # Masked-node + monotonicity trainer & baseline ablation CLI
│   ├── export_vercel_assets.py # Weight & gzipped RW exporter (0.0000 parity verified)
│   └── artifacts/              # Trained epignn.pt checkpoint & eval_report.json
├── backend/                    # FastAPI + PyTorch NLI + WAL SQLite + Docker packaging
│   ├── app/                    # Routers, schemas, OpenAlex crawler, NLI, GNN & Gemini services
│   ├── scripts/                # Retraction Watch indexer, showcase generator, stress-test matrix
│   ├── seed_data/              # 4 frozen real-world showcases & sample_bibliography.bib
│   ├── tests/                  # Full pytest suite (ingestion, ML, API)
│   └── Dockerfile              # Production CPU-only PyTorch container
├── frontend/                   # Next.js 16 + React Flow + Tailwind v4 ("Archival Paper & Oxford Slate")
│   ├── src/app/                # App Router pages (/, /audit/[id]) & 9 /api/* routes
│   ├── src/components/         # GraphCanvas, PaperNodeCard, RightDrawer, PlaybackBar, ModelCardModal
│   ├── src/server/             # Exact TS EpiGNN forward pass + OpenAlex/PDF/Gemini serverless engine
│   └── src/lib/                # Typed API client, tokens, tier helpers, 60fps tween hook
├── docs/                       # Demo script, screenshot guide & Devpost submission kit
├── blueprint.md                # Full architecture & phase plan
├── ui.md                       # "Archival Paper & Oxford Slate" Light/Dark design system spec
└── DOCUMENTATION_Phase 0..7.md # Engineering phase logs & checkpoint proofs
```

---

## Built For

**SLAY HACKS 2026** (*Build Bold. Think Beyond. Create with AI.*)
Solo build by [@adr1anwashere](https://github.com/adr1anwashere) · Live at [https://epi-cite.vercel.app](https://epi-cite.vercel.app)
