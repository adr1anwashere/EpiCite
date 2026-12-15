# DOCUMENTATION — Phase 1: Retraction Watch Index, Risk-Aware OpenAlex Crawler & Reference Parser

> **Project:** EpiCite (*Epidemiology for Scientific Citations*)
> **Date:** December 15, 2026
> **Status:** Complete — Checkpoint 1 Gate Passed

---

## 1. Phase 1 Objectives

Deliver the complete real-world scientific data ingestion and caching layer behind EpiCite:
1. Build the SQLite persistence layer (`retraction_watch`, `papers_cache`, `citing_cache`, `audits`) with WAL mode and O(1) DOI lookups.
2. Download and index the official open **Crossref Labs Retraction Watch CSV** into SQLite with principled severity scoring in `[0.25, 1.0]`.
3. Build the async **Risk-Aware OpenAlex & CrossRef Batch Crawler** supporting DOI, arXiv ID/URL, OpenAlex ID, title queries, and bibliography graph crawling—with strict node/edge/timeout guardrails and SQLite caching.
4. Build the **3-Tier PDF & BibTeX Reference Extractor** plus a realistic 1-click `sample_bibliography.bib`.
5. Pass all Checkpoint 1 automated unit and live integration tests.

---

## 2. Files Created & Updated

### Persistence & Retraction Watch Indexing
- `backend/app/db/database.py` — WAL-mode SQLite database module:
  - Tables: `retraction_watch`, `papers_cache` (indexed on `doi`), `citing_cache` (caches downstream `cites:` adjacency lists for sub-second repeat blast-radius crawls), and `audits`.
  - Balanced-parenthesis `normalize_doi()` helper (preserves Elsevier/Lancet DOIs like `10.1016/s0140-6736(97)11096-0` while stripping unbalanced enclosing punctuation).
  - Batch lookup/upsert helpers (`get_retractions_batch`, `get_cached_papers_batch`, `upsert_cached_papers`, `get_cached_citing_ids`, `upsert_cached_citing_ids`, `save_audit`, `get_audit_row`).
- `backend/scripts/index_retraction_watch.py` — Downloads the official Crossref Labs Retraction Watch CSV (`68.8 MB`), deduplicates multiple notices per DOI by priority (`Retraction > Expression of concern`), maps Retraction Watch reasons to `severity ∈ [0.25, 1.0]`, and bulk-indexes into SQLite in a single transaction (**64,752 unique DOIs** indexed in `0.21s` insert time).
- `backend/app/main.py` — Updated `/api/health` to initialize SQLite on startup and report live `retraction_watch_count` and `showcases_loaded`.

### Risk-Aware Citation Crawler
- `backend/app/services/openalex.py` — `OpenAlexCrawler`:
  - Polite-pool `mailto` + `User-Agent` headers, automatic retry on transient HTTP `429/5xx`/timeouts, and `select=` field pruning to cut payload sizes.
  - Query resolver supporting OpenAlex IDs, bare/URL DOIs, arXiv IDs/URLs (via OpenAlex `10.48550/arxiv.<id>` + search fallback), title search, and CrossRef fallback.
  - Clean `reconstruct_abstract()` from OpenAlex `abstract_inverted_index` and compact `make_short_label()` (`"Lesné 2006"`) tailored to `ui.md` §5.4 node dimensions.
  - Batch fetcher (`25` works per HTTP call) backed by SQLite `papers_cache`.
  - Dual crawl strategies:
    - **`blast_radius` (Downstream-Primary):** Triggered for retracted roots, Expressions of Concern, or recent high-velocity arXiv preprints (e.g., LK-99), probing retracted + top-cited citing works across Hops `1 → 3`.
    - **`dependency_hybrid` (Upstream-Primary):** Crawls `referenced_works` across Hops `1 → 3` with Retraction Watch prioritization and intra-graph cross-citation edges.
  - **`crawl_bibliography()`:** Creates a `Hop 0` `"Your Draft"` node connected to resolved direct references (`Hop 1`) and traces upstream ancestors (`Hop 2–3`) to catch hidden upstream retractions.
- `backend/app/config.py` — Tuned `crawl_timeout_sec` to `20.0s` (with `14s` per-request budget) to accommodate slower OpenAlex `cites:` queries on heavily cited historical papers.

### 3-Tier Reference Extractor & Sample Data
- `backend/app/services/reference_parser.py`:
  - **Tier 1 (`.bib`):** Deterministic parsing via `bibtexparser 2.1.0` (`parse_string`) with regex DOI fallback for malformed files.
  - **Tier 2 (`.pdf` Identifiers):** Extracts text via `pypdf`, heals line-wrapped DOIs (`10.1038/\nnature04533`) and hyphenated wraps, isolates the `References` section, and extracts DOIs + arXiv IDs.
  - **Tier 3 (`.pdf` Title Fallback):** When fewer than 3 identifiers are found, extracts numbered reference titles (`[1] ...`, `1. ...`) capped at 25 refs.
- `backend/seed_data/sample_bibliography.bib` — Curated 8-reference bibliography mixing directly retracted papers (Lesné 2006, Wakefield 1998), a paper citing retracted work (2-hop upstream contagion), a contested preprint (LK-99), and verified landmarks (*Attention Is All You Need*, ResNet, AlphaFold).

### Automated Tests
- `backend/tests/test_ingestion.py` — 12 tests covering DOI/OpenAlex normalization, abstract reconstruction, Retraction Watch severity taxonomy, `.bib` parsing, wrapped-DOI & title-fallback PDF parsing, O(1) Retraction Watch lookup, live 3-hop crawls (Lesné 2006 + cache speedup, LK-99 arXiv), and live bibliography crawling.

---

## 3. Checkpoint 1 Verification Results

### Indexed Retraction Watch Performance
- **Total unique DOIs indexed:** `64,752` (downloaded `68.8 MB` CSV in `35.9s`, bulk SQLite insert in `0.21s`).
- **Lookup latency:**
  - Lesné 2006 (`10.1038/nature04533`): **`0.65 ms`** — `severity=1.0`, `retraction_date=6/24/2024`, real reason (`Concerns/Issues about Image; Duplication of/in Image; Manipulation of Images; ...`).
  - Wakefield 1998 (`10.1016/s0140-6736(97)11096-0`): **`0.70 ms`** — `severity=1.0`, `retraction_date=2/6/2010`, real reason (`Falsification/Fabrication of Data; ...`).

### Live 4-Showcase Crawl Benchmark (`max_hops=3`, `max_nodes=40`)

| Showcase Paper | Strategy | Nodes | Edges | Hops | Retracted | Abstracts | Cached Run |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Alzheimer's 2006 (Lesné)** | `blast_radius` | 40 | 42 | `0, 1, 2, 3` | 5 | 17 | `32 ms` (0 API calls) |
| **LK-99 (2023)** | `blast_radius` | 27 | 40 | `0, 1, 2, 3` | 0 | 23 | `54 ms` (0 API calls) |
| **Wakefield 1998** | `blast_radius` | 40 | 39 | `0, 1, 2, 3` | 3 | 30 | `52 ms` (0 API calls) |
| **Attention Is All You Need** | `dependency_hybrid` | 40 | 68 | `0, 1, 2, 3` | 0 | 40 | cached batch hits |

### Automated Test Suite
- Command: `.venv/bin/pytest -v`
- Result: **`16 passed in 1.74s`** (0 failures, 0 warnings — 12 Phase 1 ingestion tests + 4 Phase 0 schema/health tests).

---

## 4. Real-World Bugs Caught & Fixed During Phase 1

1. **`bibtexparser 2.1.0` API change:** Verified up front that v2 uses `bibtexparser.parse_string()` rather than v1's `loads()`.
2. **Parenthesized Elsevier/Lancet DOIs:** Initial `DOI_EXTRACT_RE` excluded `)`, truncating Wakefield's DOI `10.1016/S0140-6736(97)11096-0`. Fixed with balanced-parenthesis trimming in `normalize_doi()` and updated `DOI_EXTRACT_RE`.
3. **Cache Poisoning on Slow OpenAlex `cites:` Queries:** Wakefield's initial `cites:` request took `10.8s`, exceeding our initial `7s` timeout and writing an empty list `[]` to `citing_cache`. Guarded `upsert_cached_citing_ids` behind `primary_succeeded == True` and raised per-request timeout to `14s`.
4. **LK-99 Controversy Coverage:** Routing recent high-citation arXiv preprints (`year >= 2022`, `cited_by_count >= 20`) to `blast_radius` ensures LK-99 pulls its 2023–2024 failed-replication citing papers (23/27 with abstracts) ready for Stage 1 PyTorch NLI contradiction scoring.

---

## 5. Readiness for Phase 2

Checkpoint 1 is green. We now have 64,752 indexed retractions and a fast, cached, real-world citation graph crawler ready to feed **Phase 2: Pure-PyTorch ML Engine (`StanceScorer` + Real-Data `EpiGNN` Training & Ablation Evaluation)**.
