# EpiCite — Devpost Submission Copy (SLAY HACKS 2026)

> **Submission Deadline:** Dec 26, 2026 @ 5:00 AM GMT+7
> **Live Demo URL:** https://epi-cite.vercel.app
> **GitHub Repository:** https://github.com/adr1anwashere/EpiCite

---

## Project Name
**EpiCite**

## Tagline (≤ 60 chars)
Epidemiology for scientific citations — powered by PyTorch GNNs.

---

## Inspiration (Problem Statement)
Every year, thousands of scientific papers are retracted for data fabrication, statistical errors, or irreproducible results. Yet existing research tools (reference managers, DOI plugins, and Retraction Watch alerts) only warn you if a **single paper you directly open** is retracted.

They are completely blind to **multi-hop citation contagion**:
> *Paper A is not retracted — but its core methodology builds on Paper B, which relies on Paper C, which was quietly retracted years later.*

When a high-impact study like the 2006 *Nature* Alzheimer's Aβ\*56 paper or the 1998 *Lancet* MMR paper is retracted, its epistemic fallout lingers across hundreds of downstream citations for decades. As someone who has done paper-based research, I wanted a forensic instrument that treats citation networks the way epidemiologists treat disease transmission — tracing **how deep a retraction or failed replication propagates**, quantifying downstream integrity, and letting researchers audit their own draft bibliographies before submitting.

---

## What It Does (Solution)
**EpiCite** is a full-stack scientific citation forensics workbench that transforms any paper or draft bibliography into an interactive, multi-hop epistemic risk graph:

1. **Multi-Hop Paper Lookup (DOI / arXiv / Title):** Crawls up to 3 hops of upstream dependencies and downstream citations via OpenAlex, checks every DOI in `<1 ms` against **64,752 indexed Retraction Watch records**, classifies citation stances (*Supports*, *Contradicts*, *Neutral*), and runs our trained pure-PyTorch **`EpiGNN`** to compute every paper's **Epistemic Integrity Score (0–100)**.
2. **GNN Hop Playback (`Hop 0 → Hop 3`):** Scrub or play through the actual layer-by-layer score snapshots emitted by `EpiGNN` to visually watch risk propagate from Hop 0 to Hop 3.
3. **Real-Time What-If Retraction Simulator:** Click any node in the graph and toggle **"Simulate Retraction"** to trigger live counterfactual `EpiGNN` re-inference (`~4–15 ms` compute, `<400 ms` live HTTPS RTT) and watch the blast radius ripple across downstream papers with per-node `−Δ` badges.
4. **Draft Manuscript & Bibliography Auditor (`.pdf` / `.bib`):** Upload a draft manuscript PDF or BibTeX file (or try the 1-click sample bibliography) to flag direct and 2-hop upstream retractions in your own citations before submission.
5. **Strictly DOI-Grounded Forensic Audit Brief & Export:** Generates a structured Verdict, Critical Risk Paths, Contradiction Signals, and Recommendation with clickable `[DOI]` evidence chips that pan to the matching graph node — plus one-click `.md` download and print-to-PDF publication layout.
6. **4 Instant Real-World Showcases:** Explore **Lesné et al. 2006 (Aβ\*56)** (`5.7` Compromised), **LK-99 Superconductor (2023)** (`67.9` Watchlist — caught via contradicting replications despite 0 retractions), **Wakefield et al. 1998** (`3.9` Compromised), and **Attention Is All You Need (2017)** (`84.1` Verified healthy control).

---

## How We Built It & AI Implementation

EpiCite uses a transparent **three-stage AI pipeline** grounded entirely in real bibliographic data:

- **Data Ingestion & Indexing:**
  - Built a local Retraction Watch indexer (`64,752` unique DOIs from the Crossref Labs open dataset, `<1 ms` lookup).
  - Built a Risk-Aware OpenAlex batch crawler (1-to-50 batched work lookups, WAL SQLite caching locally, graceful timeout handling) and a 3-tier `.bib` / `.pdf` reference extractor.
- **Stage 1 — Citation Stance Classification (PyTorch NLI):**
  - Uses `cross-encoder/nli-deberta-v3-xsmall` (PyTorch `transformers`, batched `torch.inference_mode()`) locally — and Gemini structured NLI in serverless mode — to classify `(citing_abstract, cited_abstract)` pairs into `(p_support, p_contradict, p_neutral)`.
- **Stage 2 — Custom Pure-PyTorch `EpiGNN` (`ml/model.py`, `8,059` parameters):**
  - Implemented a 3-layer **Edge-Conditioned Graph Attention Contagion Network** directly in pure `torch.nn` (zero C++ PyG extension fragility).
  - Uses **channel-separated segmented softmax attention** across `+1` dependency edges and `-1` challenge/contradiction edges plus a **thresholded monotonic excess-deficit propagation gate**, returning final scores, true `[4, N]` Hop 0–3 layer snapshots, and normalized edge attention weights `α` for UI explainability.
  - Trained on **198 real OpenAlex + Retraction Watch citation subgraphs** (`149` train / `49` held-out validation; `100` retracted + `98` healthy controls; `2,760` NLI-scored edges) using held-out masked-node supervision + counterfactual retraction monotonicity loss.
  - **Held-Out Evaluation & Ablation (`ml/artifacts/eval_report.json`):**
    - **`EpiGNN` (3-Layer Pure-PyTorch GAT):** **ROC-AUC `0.8867`**, **F1 `0.7917`**, **MAE `0.0309`**, **Counterfactual Monotonicity `100.0%`**, **CPU Latency `1.11 ms`** (45-node graph).
    - *Fixed Exponential Hop-Decay Baseline:* ROC-AUC `0.5600`, F1 `0.0769`, MAE `0.0975`, Monotonicity `94.0%`.
    - *Naive 1-Hop Retraction Lookup:* ROC-AUC `0.5600`, F1 `0.2143`, MAE `0.1132`, Monotonicity `62.0%`.
- **Stage 3 — Strictly DOI-Grounded Forensic Brief:**
  - Powered by **Gemini 3.5 Flash-Lite** with structured JSON schema output and a strict post-generation DOI whitelist validator (every `[DOI]` must exist in the audited graph) plus an automatic deterministic fallback if API quotas spike.
- **Frontend & Exact-Parity Zero-Cold-Start Deployment:**
  - Built in **Next.js 16 (App Router)**, **React Flow (`@xyflow/react`) + Dagre**, and **Tailwind CSS v4** following a custom *Archival Paper & Oxford Slate* Light/Dark design system (`ui.md`, zero hardcoded hex colors outside tokens, `prefers-reduced-motion` compliant, `@media print` report stylesheet).
  - Exported the exact trained `epignn.pt` weights and compressed 64,752-DOI Retraction Watch index into Next.js `/api/*` routes on **Vercel** (`https://epi-cite.vercel.app`), verified to **`0.0000` max parity difference** against PyTorch across all 96 showcase nodes × 4 hops, while keeping the full PyTorch + FastAPI + Docker stack reproducible in GitHub.

---

## Responsible AI & Epistemic Honesty
- **Never Fabricate Stance (`metadata_fallback`):** When OpenAlex lacks an abstract for a paper pair, EpiCite refuses to guess `"supports"` or `"contradicts"` — it explicitly marks the edge `Neutral` (`metadata_fallback`) and displays an **"Unverified / Metadata Only"** badge in the Edge Inspector.
- **Zero Hallucinated Citations:** Every `[DOI]` in the Forensic Brief is programmatically checked against the audited graph's verified node set.
- **Transparent Model Card:** Full architecture, dataset provenance, and baseline ablation benchmarks are inspectable inside the app via the **Model Card** modal.

---

## Challenges We Ran Into
1. **Attention Dilution Across Supporting vs. Contradicting Edges:** Our first GNN prototype ran a single softmax across all incoming edges, letting dozens of routine neutral citations drown out a strong contradicting replication (like LK-99). Splitting segmented softmax into dedicated `+1` dependency and `-1` challenge channels with thresholded excess-deficit propagation immediately boosted held-out ROC-AUC to **`0.8867`** and locked counterfactual monotonicity at **`100.0%`**.
2. **Real-World Bibliographic Edge Cases:** Historical DOIs like Elsevier's Wakefield 1998 Lancet paper (`10.1016/S0140-6736(97)11096-0`) contain balanced parentheses that standard regex extractors truncate. Fixing balanced-parenthesis DOI normalization and guarding OpenAlex cache writes against partial timeouts made live crawls rock-solid.
3. **Free-Tier Cloud Hosting Constraints:** When third-party container hosts introduced paid/card gates mid-hackathon, we engineered an exact weight-export + TypeScript `EpiGNN` forward pass verified to `0.0000` diff against PyTorch — turning a potential deployment blocker into a faster, zero-cold-start, zero-CORS all-in-one Vercel deployment.

---

## Accomplishments That We're Proud Of
- Designing, training, and benchmarking a **custom pure-PyTorch Graph Neural Network from scratch** on **198 real scientific citation graphs** — beating analytical baselines by **+0.327 ROC-AUC** (`0.8867` vs `0.5600`) with **100% counterfactual monotonicity**.
- Making **What-If Retraction Simulation** feel instantaneous (`<15 ms` GNN compute, `~354 ms` live HTTPS RTT) with real hop-staggered contagion visuals.
- Shipping a calm, publication-grade *Archival Paper & Oxford Slate* UI with full Light/Dark mode, keyboard navigation, print-to-PDF audit reports, and 100% passing unit, ML, API, and live HTTPS stress tests.

---

## What We Learned & What's Next
- **What we learned:** Graph Neural Networks shine when domain physics — like monotonic contagion and separate dependency vs. contradiction channels — are baked directly into the message-passing equations rather than treated as a black box.
- **What's next:**
  - Integrating full-text citation-context extraction (via PubMed Central / Semantic Scholar) alongside abstract NLI.
  - Adding a Zotero / browser extension that overlays a live EpiCite multi-hop integrity badge directly on Google Scholar, arXiv, and PubMed pages.
  - Tracking temporal contagion trajectories to flag papers whose risk scores spike after newly published retractions.

---

## Built With (Devpost Tags)
`pytorch`, `python`, `fastapi`, `nextjs`, `typescript`, `react-flow`, `tailwindcss`, `google-gemini`, `openalex`, `retraction-watch`, `graph-neural-networks`, `sqlite`, `docker`, `vercel`

---

## Pre-Submission Checklist (Before Clicking Submit on Devpost)
- [ ] Verify Live Demo link opens cleanly in incognito: `https://epi-cite.vercel.app`
- [ ] Verify GitHub Repo is Public: `https://github.com/adr1anwashere/EpiCite`
- [ ] Upload 5–6 screenshots from `docs/DEMO_VIDEO_AND_SCREENSHOTS.md`
- [ ] Upload 2.5–3.5 min Demo Video (YouTube Unlisted/Public or Vimeo) and paste link
- [ ] Double-check SLAY HACKS 2026 submission deadline: **Dec 26, 2026 @ 5:00 AM GMT+7**
