"""Generate and freeze the 4 real pre-seeded showcase snapshots into backend/seed_data/showcases.json.

Usage:
    PYTHONPATH=backend:. .venv/bin/python backend/scripts/generate_showcases.py
"""

from __future__ import annotations

import asyncio
import json
import time
from pathlib import Path

from app.config import get_settings
from app.db.database import init_db
from app.services.audit_pipeline import load_showcases_into_db, run_paper_audit


SHOWCASE_SPECS = [
    {
        "audit_id": "showcase-lesne-2006",
        "slug": "lesne-2006",
        "query": "10.1038/nature04533",
        "max_hops": 3,
        "max_nodes": 24,
        "force_strategy": "blast_radius",
    },
    {
        "audit_id": "showcase-lk-99-2023",
        "slug": "lk-99-2023",
        "query": "2307.12008",
        "max_hops": 3,
        "max_nodes": 24,
        "force_strategy": "blast_radius",
    },
    {
        "audit_id": "showcase-wakefield-1998",
        "slug": "wakefield-1998",
        "query": "10.1016/S0140-6736(97)11096-0",
        "max_hops": 3,
        "max_nodes": 24,
        "force_strategy": "blast_radius",
    },
    {
        "audit_id": "showcase-attention-2017",
        "slug": "attention-2017",
        "query": "10.48550/arXiv.1706.03762",
        "max_hops": 3,
        "max_nodes": 24,
        "force_strategy": "dependency_hybrid",
    },
]


async def generate_all() -> None:
    settings = get_settings()
    init_db()
    t0 = time.perf_counter()

    frozen: list[dict] = []
    for spec in SHOWCASE_SPECS:
        t_case = time.perf_counter()
        print(f"[Showcases] Generating {spec['slug']} ({spec['query']})...")
        audit = await run_paper_audit(
            spec["query"],
            max_hops=spec["max_hops"],
            max_nodes=spec["max_nodes"],
            force_strategy=spec["force_strategy"],
            audit_id=spec["audit_id"],
            is_showcase=True,
            showcase_slug=spec["slug"],
        )
        frozen.append(audit.model_dump())
        print(
            f"  -> {spec['slug']}: score={audit.integrity_score:.1f} ({audit.risk_tier_label}) | "
            f"nodes={audit.stats.node_count} | edges={audit.stats.edge_count} | "
            f"retracted={audit.stats.retracted_ancestors} | "
            f"contradicting={audit.stats.contradicting_edges} | "
            f"brief={audit.brief.generator} | {time.perf_counter() - t_case:.1f}s"
        )

    out_path = Path(settings.seed_data_dir) / "showcases.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(frozen, indent=2, ensure_ascii=False), encoding="utf-8")

    reloaded = load_showcases_into_db()
    print(
        f"[Showcases] Wrote {len(frozen)} showcases to {out_path} "
        f"({out_path.stat().st_size / 1024:.1f} KB), verified SQLite reload={reloaded} "
        f"in {time.perf_counter() - t0:.1f}s."
    )


if __name__ == "__main__":
    asyncio.run(generate_all())
