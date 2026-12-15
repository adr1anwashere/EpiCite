# AGENT.md — EpiCite Development Playbook

This file defines the working rules, architectural guardrails, quality standards, and hackathon priorities for **EpiCite** (*Epidemiology for Scientific Citations*), built solo for **SLAY HACKS 2026** (deadline: **Dec 26, 2026 @ 5:00 AM GMT+7**).

---

## 1. Mission & Judging North Star

Every technical and UX decision must map directly to the official 100-point rubric:

| Criterion | Weight | Non-Negotiable Standard in This Repo |
| :--- | :---: | :--- |
| **Innovation & Creativity** | 30% | Multi-hop *epistemic contagion* (retraction + contradiction propagation) with live **What-If Retraction Simulation** and **Hop-by-Hop Playback**. Not a generic citation checker or PDF chatbot. |
| **Technical Execution & Complexity** | 30% | Real, reproducible **pure-PyTorch** ML pipeline (pretrained NLI stance scorer + custom-trained pure-PyTorch `EpiGNN` contagion network with real evaluation metrics) + live OpenAlex/Retraction Watch ingestion + SQLite caching + FastAPI + Next.js. |
| **Design & User Experience** | 20% | Interactive, responsive graph workbench with 1-click showcase demos, clear visual hierarchy, smooth transitions, and zero signup friction. **Wait for and strictly apply the user's design `.md` specification when styling the UI.** |
| **Presentation & Impact** | 20% | Deployed live (Vercel + Hugging Face Spaces), pre-seeded instant demos that never crash, exportable Forensic Audit Brief, and crystal-clear documentation + model card. |

---

## 2. Core Engineering Rules

### 2.1 PyTorch & ML Guardrails
- **Pure PyTorch Only (`torch.nn`):** Do **NOT** add `torch-geometric`, `torch-scatter`, or `torch-sparse` (their C++ CUDA/CPU wheel builds break deployments and waste solo time). Implement `EpiGNN` cleanly using standard `torch.nn` + dense/sparse adjacency message passing (~80–120 lines, crystal-clear, fast on CPU).
- **CPU-Safe Inference Everywhere:** All inference code must run smoothly on CPU (`torch.device("cpu")` fallback; auto-use `mps`/`cuda` only during local/Colab training). Pin CPU PyTorch wheels in Docker for Hugging Face Spaces.
- **No Toy/Fake ML:**
  - Stage 1 (`StanceScorer`) uses a real pretrained Hugging Face PyTorch NLI model (`cross-encoder/nli-deberta-v3-small` or `MoritzLaurer/DeBERTa-v3-xsmall-mnli-fever-anli-ling-wanli`).
  - Stage 2 (`EpiGNN`) is genuinely trained on real OpenAlex + Retraction Watch + SciFact-grounded citation subgraphs, saves deterministic checkpoints (`ml/artifacts/epignn.pt`), and exports a `ml/artifacts/eval_report.json` comparing `EpiGNN` against a naive hop-decay baseline.
- **Keep ML Explainable:** Every score returned by `EpiGNN` must include per-edge attention weights and contributing ancestor nodes so the UI and the user can explain *why* a paper's Epistemic Integrity Score dropped.

### 2.2 Responsible AI & Grounding Rules
- **Strict Grounding for Gemini:** Gemini (`google-genai` SDK) NEVER invents citations, DOIs, or retraction claims. Its prompt receives only verified graph JSON (real DOIs, real retraction reasons from Retraction Watch/OpenAlex, real NLI probabilities, real GNN scores) and must cite `[Node ID / DOI]` inline for every factual statement.
- **Graceful Degradation:** If Gemini API hits a rate limit or key is missing in local dev, fall back cleanly to a structured deterministic forensic brief generated from the GNN + NLI outputs—never crash the audit flow.
- **Transparent Uncertainty:** Always label missing abstracts/citation contexts explicitly as `Unverified / Metadata Only` rather than guessing `Supports`.

### 2.3 API, Data & Reliability Rules
- **Respect External API Rate Limits:**
  - Always send a polite `User-Agent` / `mailto` parameter to OpenAlex (`https://api.openalex.org`) and CrossRef.
  - Cache fetched works and completed audits in **SQLite** so repeat queries are instant and never hammer upstream APIs.
  - Bundle **pre-seeded showcase JSON snapshots** in `backend/seed_data/` and auto-load them into SQLite on startup so 1-click demos work in <300ms even right after a Hugging Face Space cold restart.
- **Bounded Graph Crawling:** Cap live crawls cleanly (default: max depth `3` hops, max `40–60` nodes per audit) with async parallel fetching and hard timeouts (e.g., 15s crawl budget) so live user inputs feel snappy and never hang.

### 2.4 Frontend & Design Handoff Rules
- **Design System Slot:** The user will provide a visual design `.md` file before UI polish. Until then, keep all colors, fonts, radii, and surface styles strictly tokenized in CSS variables (`frontend/src/app/globals.css`) and Tailwind config—never hardcode ad-hoc hex colors across components.
- **Zero-Friction UX:** No login wall, no required user API keys, and clear progressive loading status (e.g., *"1/4 Crawling citation tree → 2/4 Scoring stance with PyTorch NLI → 3/4 Running EpiGNN contagion → 4/4 Writing Forensic Brief"*).
- **Interactive Speed:** The **What-If Retraction Simulator** calls a dedicated fast endpoint (`POST /api/simulate`) that runs `EpiGNN` directly on the already-fetched graph without re-crawling OpenAlex or re-running NLI (<100ms response).

### 2.5 Security & Hygiene
- Never commit `.env` files, API keys, or large raw datasets (>25MB) to Git. Keep `.env.example` up to date.
- Validate all file uploads (PDF/BibTeX max 10MB, strict MIME/extension checks, parsed safely in memory without shell execution).
- Keep CORS explicitly configured for local dev (`http://localhost:3000`) and the deployed Vercel domain.

---

## 3. Repository Layout Convention

```text
Slay Hacks/
├── agent.md                 # This file (rules & workflow)
├── blueprint.md             # Full technical & product architecture
├── README.md                # Public GitHub overview, setup, model card, screenshots
├── ml/                      # PyTorch training, dataset builder, evaluation & weights
│   ├── build_dataset.py     # Builds real OpenAlex + Retraction Watch subgraph dataset
│   ├── model.py             # Shared pure-PyTorch EpiGNN architecture
│   ├── train.py             # Reproducible training & baseline comparison script
│   └── artifacts/           # Saved epignn.pt weights + eval_report.json
├── backend/                 # Python FastAPI + PyTorch inference + SQLite
│   ├── Dockerfile           # Hugging Face Spaces (port 7860, CPU PyTorch wheel)
│   ├── requirements.txt
│   ├── app/
│   │   ├── main.py          # FastAPI entrypoint & CORS
│   │   ├── config.py        # Env vars & limits
│   │   ├── db/              # SQLite models, schema, cache helpers
│   │   ├── services/        # OpenAlex, Retraction Watch, PDF/BibTeX, NLI, EpiGNN, Gemini
│   │   └── routers/         # /audit, /simulate, /showcase, /upload, /health
│   └── seed_data/           # Bundled famous controversy graph snapshots
└── frontend/                # Next.js (App Router, TS, Tailwind) for Vercel
    ├── src/
    │   ├── app/             # Pages, layout, globals.css (design tokens)
    │   ├── components/      # GraphCanvas, InspectorPanel, ContagionSlider, BriefPanel, etc.
    │   └── lib/             # API client, TypeScript types, export helpers
    └── package.json
```

---

## 4. Development & Verification Workflow

Before marking any milestone complete:
1. **ML Verification:** Run `python ml/train.py --eval-only` and confirm `epignn.pt` loads cleanly on CPU and beats the naive hop-decay baseline in `eval_report.json`.
2. **Backend Verification:** Run `pytest` on ingestion, PDF/BibTeX parsing, `EpiGNN` inference, `/api/simulate`, and SQLite caching; verify `uvicorn` boots cleanly with zero warnings.
3. **Frontend Verification:** Run `npm run build` (TypeScript + Next.js production build) and test all core flows in the browser: 1-click showcase, live DOI lookup, BibTeX/PDF upload, What-If toggle, Hop slider, and Markdown report export.
4. **Deployment Verification:** Confirm Hugging Face Space `/api/health` returns `200 OK` (with models loaded) and the live Vercel frontend communicates smoothly with it with zero CORS errors.

---

## 5. Collaboration Style With the User

- The user is running **solo** and is **new to PyTorch**: explain ML concepts clearly in plain English whenever introducing models, metrics, or training runs so they can confidently present them in their 2–4 minute demo video.
- Build incrementally in vertical slices so there is always a working, demo-able prototype well before the Dec 26 deadline.
- Do **not** start writing application code until the user gives explicit approval on `agent.md` and `blueprint.md`.
