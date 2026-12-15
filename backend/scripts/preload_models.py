"""Docker build-time preload script for Hugging Face Spaces (~5s cold starts).

Pre-bakes:
  1. PyTorch NLI weights (`cross-encoder/nli-deberta-v3-xsmall`) into HF_HOME
  2. Crossref Labs Retraction Watch Open CSV indexed into SQLite (`epicite.db`)
  3. 4 frozen real-world showcase snapshots loaded into SQLite
  4. Trained pure-PyTorch `EpiGNN` checkpoint verification
"""

from __future__ import annotations

import time

from app.db.database import get_retraction_count, init_db
from app.services.audit_pipeline import get_stance_scorer, load_showcases_into_db
from app.services.gnn_service import get_gnn_service
from scripts.index_retraction_watch import index_retraction_watch


def preload_all() -> None:
    t0 = time.perf_counter()
    init_db()

    # 1. Verify EpiGNN checkpoint loads cleanly on CPU
    gnn = get_gnn_service()
    gnn.load()
    print(f"[Preload] EpiGNN weights verified ({gnn.weights_path}).")

    # 2. Download & cache Hugging Face PyTorch NLI model weights
    scorer = get_stance_scorer()
    scorer.load()
    print(f"[Preload] PyTorch NLI weights cached ({scorer.model_name}).")

    # 3. Index Retraction Watch Open CSV into SQLite if not already indexed
    existing_rw = get_retraction_count()
    if existing_rw < 10_000:
        indexed = index_retraction_watch(keep_csv=False)
        print(f"[Preload] Indexed {indexed:,} Retraction Watch DOIs into SQLite.")
    else:
        print(f"[Preload] Retraction Watch already indexed ({existing_rw:,} DOIs).")

    # 4. Load the 4 frozen showcase snapshots into SQLite
    showcases = load_showcases_into_db()
    print(f"[Preload] Loaded {showcases} frozen showcases into SQLite.")
    print(f"[Preload] All assets baked cleanly in {time.perf_counter() - t0:.1f}s.")


if __name__ == "__main__":
    preload_all()
