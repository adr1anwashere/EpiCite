# DOCUMENTATION — Phase 2: Pure-PyTorch ML Engine (`StanceScorer` + Real-Data `EpiGNN`)

> **Project:** EpiCite (*Epidemiology for Scientific Citations*)
> **Date:** December 15, 2026
> **Status:** Complete — Checkpoint 2 Gate Passed

---

## 1. Phase 2 Objectives

Build, train, evaluate, and benchmark EpiCite's complete pure-PyTorch two-stage ML engine—zero `torch-geometric` C++ build dependencies, 100% real scientific training data, non-circular held-out evaluation metrics, and `<50ms` CPU inference:
1. **Stage 1 (`StanceScorer`):** Pretrained Hugging Face PyTorch NLI classifier scoring citation edges into calibrated `[Supports, Contradicts, Neutral]` probabilities with honest `metadata_fallback` when abstracts are missing.
2. **Real Scientific Corpus (`ml/build_dataset.py`):** Harvest a balanced corpus of real OpenAlex + Retraction Watch multi-hop citation subgraphs and score every edge with Stage 1 PyTorch NLI.
3. **Stage 2 (`EpiGNN`):** Pure `torch.nn` 3-layer Edge-Conditioned Graph Attention Contagion Network emitting true per-hop layer scores (`Hop 0..3`) and per-edge attention weights (`α`).
4. **Reproducible Training & Ablation (`ml/train.py`):** Train with non-circular held-out masked-node supervision + counterfactual monotonicity loss, benchmark against Naive 1-Hop Lookup and Fixed Hop-Decay baselines, and export `ml/artifacts/epignn.pt` + `ml/artifacts/eval_report.json`.

---

## 2. Plain-English Guide (For Your 3-Minute Demo Video)

If you want to explain EpiCite's PyTorch stack clearly to Dr. Aliza without getting bogged down in jargon:
- **Stage 1 (PyTorch NLI — *Reading the Relationship*):** *"When Paper A cites Paper B, an ordinary citation graph only knows a link exists—not whether Paper A is **supporting** Paper B or **refuting** it. We run a compact pretrained PyTorch DeBERTa NLI model over the abstracts to score every edge as Supports, Contradicts, or Neutral—and if an abstract is missing, we honestly label it `Unverified / Metadata Only` instead of guessing."*
- **Stage 2 (Pure-PyTorch `EpiGNN` — *Simulating the Epidemic*):** *"Next, we feed those stance probabilities and Retraction Watch severity scores into **EpiGNN**, an 8,059-parameter pure-PyTorch 3-layer Graph Attention Network we wrote from scratch using standard `torch.nn`. Each layer passes risk one hop further—so a paper that **builds on** a retracted study loses integrity across Hops 1–3, while a paper that **refutes** a retracted study is shielded. Because it runs in **1.1 milliseconds on CPU**, users can click any node and simulate its retraction live."*
- **Why It's Scientifically Honest:** *"We trained and tested EpiGNN on 198 real OpenAlex + Retraction Watch citation subgraphs. On held-out papers with their own retraction labels completely hidden (masked), EpiGNN achieved **0.887 ROC-AUC** vs. **0.560** for both simple hop-decay and 1-hop lookup baselines—with **100% counterfactual monotonicity**."*

---

## 3. Files Created & Artifacts Exported

| File | Purpose |
| :--- | :--- |
| `backend/app/services/stance_scorer.py` | Stage 1 batched PyTorch NLI scorer (`cross-encoder/nli-deberta-v3-xsmall`), dynamic `id2label` mapping, cue-aware sentence extraction, optional best-effort S2 context hook (2s timeout), and strict `metadata_fallback` neutral prior `[0.15, 0.05, 0.80]`. |
| `ml/model.py` | Pure-`torch.nn` `EpiGNN` (8,059 params, 3 `EpiGATLayer` blocks, per-channel `segmented_softmax` so downstream citations never dilute upstream attention `α`, thresholded excess-deficit monotonic contagion) + shared `build_graph_tensors()` used identically in training and serving. |
| `ml/build_dataset.py` | Async OpenAlex + Retraction Watch corpus builder. Harvested **198 real citation subgraphs** (`100` retracted, `98` matched healthy controls, **2,760** NLI-scored edges on Apple Silicon MPS) saved to `ml/data/dataset.pt`. |
| `ml/train.py` | Stratified 75/25 training & held-out evaluation script (`--eval-only` supported). Benchmarks `EpiGNN` against Naive 1-Hop Lookup and Fixed Exponential Hop-Decay baselines + 45-node CPU latency. |
| `ml/artifacts/epignn.pt` | Trained `EpiGNN` checkpoint (`~36 KB`, tracked in Git for Hugging Face Spaces). |
| `ml/artifacts/eval_report.json` | Structured Model Card metrics & ablation table directly matching `ModelCardResponse` (`backend/app/schemas.py`). |
| `backend/tests/test_ml.py` | Automated Checkpoint 2 tests verifying metadata fallback honesty, real NLI contradiction/support discrimination, monotonic 3-hop What-If propagation, `<50ms` CPU latency, and baseline dominance. |

---

## 4. Checkpoint 2 Verification Results

### Held-Out Validation Ablation Table (`49` Held-Out Real Subgraphs, Target Label Masked)

| Model | Held-Out ROC-AUC | Held-Out F1 | Calibration MAE | Monotonicity Rate | CPU Inference (45 nodes) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **★ EpiGNN (Pure-PyTorch 3-Layer GAT)** | **0.8867** | **0.7917** | **0.0309** | **100.0%** | **1.10 ms** |
| Fixed Exponential Hop-Decay Baseline | 0.5600 | 0.0769 | 0.0975 | 94.0% | 0.13 ms |
| Naive 1-Hop Retraction Lookup | 0.5600 | 0.2143 | 0.1132 | 62.0% | 0.14 ms |

### Real What-If Contagion Wave Verification (4-Node Chain `N0 ← N1 ← N2 ← N3`)
- **Clean chain (Hop 3 final):** `[90.9, 90.7, 90.5, 82.8]` (all `Verified`, zero artificial drift)
- **After toggling `N0` Retracted (`What-If`):**
  - **Layer 0 (Own):** `[5.7, 90.7, 90.5, 82.8]`
  - **Layer 1 (Hop 1):** `[5.7, 67.0, 90.5, 82.8]`
  - **Layer 2 (Hop 2):** `[5.7, 25.0, 78.7, 82.8]`
  - **Layer 3 (Final):** `[5.7,  9.7, 45.5, 79.8]`

### Stage 1 NLI Sanity Check (`cross-encoder/nli-deberta-v3-xsmall`, CPU)
- LK-99 failed-replication refutation pair: `contradict = 0.986`, `support = 0.001`, `neutral = 0.013` (`121ms` for 2 pairs on CPU).
- Missing-abstract edge: strictly returns `stance_source = "metadata_fallback"`, `stance_label = "neutral"`, `[0.15, 0.05, 0.80]`.

### Automated Tests & `--eval-only` Gate
- `PYTHONPATH=backend:. .venv/bin/python ml/train.py --eval-only` → **PASS** (loads `epignn.pt` on CPU, confirms `AUC=0.8867`, `Mono=100.0%`, `1.10ms`).
- `.venv/bin/pytest -v` → **20 passed in 17.79s** (0 failures, 0 warnings).

---

## 5. Engineering Issues Caught & Fixed During Phase 2

1. **Public HF NLI Checkpoint ID:** Switched from an unavailable repo slug to the public `cross-encoder/nli-deberta-v3-xsmall` (283 MB safetensors, `id2label = {0: contradiction, 1: entailment, 2: neutral}`) with dynamic label-index detection.
2. **OpenAlex Range Filter Syntax in `ml/build_dataset.py`:** Replaced `cited_by_count:10..600` with `cited_by_count:>10,cited_by_count:<600`, yielding a balanced `100` retracted / `98` healthy real-world corpus (`2,760` NLI-scored edges).
3. **Channel-Separated Graph Attention Softmax:** Initial unified softmax pooled upstream dependency edges (`cited → citing`) and downstream challenge edges (`citing → cited`), allowing neutral downstream citations to dilute upstream attention `α` and stall Hop-3 propagation. Separating `segmented_softmax` per channel fixed 3-hop contagion cleanly and made upstream attention `α` mathematically faithful to the Inspector UI (`ui.md` §5.5).
4. **Thresholded Excess Deficit:** Added `relu((1 - s_src) - 0.12)` so healthy papers (`s ≥ 0.88`) experience zero artificial decay across 3 hops while retracted/contested papers ripple strongly.

---

## 6. Readiness for Phase 3

Checkpoint 2 is green. Trained weights (`ml/artifacts/epignn.pt`), evaluation metrics (`ml/artifacts/eval_report.json`), and `StanceScorer` are ready to wire into **Phase 3: Backend Orchestrator, SSE Streaming, Fast What-If `/api/simulate`, Grounded Gemini Brief & 4 Frozen Showcases**.
