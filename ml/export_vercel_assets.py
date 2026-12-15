"""Export trained PyTorch EpiGNN weights & SQLite Retraction Watch index for Vercel serverless runtime.

Usage:
    PYTHONPATH=backend:. .venv/bin/python ml/export_vercel_assets.py
"""

from __future__ import annotations

import gzip
import json
import shutil
from pathlib import Path

import torch

from app.config import BACKEND_ROOT, REPO_ROOT
from app.db.database import get_connection, init_db


OUT_DIR = REPO_ROOT / "frontend" / "src" / "server" / "data"


def export_all() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Export exact trained pure-PyTorch EpiGNN weights (8,059 floats -> JSON)
    ckpt_path = REPO_ROOT / "ml" / "artifacts" / "epignn.pt"
    ckpt = torch.load(ckpt_path, map_location="cpu", weights_only=True)
    weights_json = {
        "config": ckpt["config"],
        "state_dict": {
            k: [[round(float(x), 7) for x in row] for row in v.tolist()]
            if v.ndim == 2
            else [round(float(x), 7) for x in v.tolist()]
            if v.ndim == 1
            else round(float(v.item()), 7)
            for k, v in ckpt["state_dict"].items()
        },
    }
    weights_out = OUT_DIR / "epignn_weights.json"
    weights_out.write_text(json.dumps(weights_json, separators=(",", ":")), encoding="utf-8")
    print(f"[Export] epignn_weights.json: {weights_out.stat().st_size / 1024:.1f} KB")

    # 2. Copy eval_report.json, showcases.json, sample_bibliography.bib
    for src, name in [
        (REPO_ROOT / "ml" / "artifacts" / "eval_report.json", "eval_report.json"),
        (BACKEND_ROOT / "seed_data" / "showcases.json", "showcases.json"),
        (BACKEND_ROOT / "seed_data" / "sample_bibliography.bib", "sample_bibliography.bib"),
    ]:
        dst = OUT_DIR / name
        shutil.copy2(src, dst)
        print(f"[Export] {name}: {dst.stat().st_size / 1024:.1f} KB")

    # 3. Export compact gzipped Retraction Watch index (all 64,752 DOIs, deduplicated reasons)
    init_db()
    reason_to_idx: dict[str, int] = {}
    reasons: list[str] = []
    entries: dict[str, list] = {}

    with get_connection() as conn:
        rows = conn.execute(
            "SELECT doi, reason, severity, retraction_date, retraction_nature FROM retraction_watch"
        ).fetchall()
        for row in rows:
            reason = row["reason"] or "Retracted"
            r_idx = reason_to_idx.get(reason)
            if r_idx is None:
                r_idx = len(reasons)
                reason_to_idx[reason] = r_idx
                reasons.append(reason)
            is_eoc = 1 if "expression of concern" in (row["retraction_nature"] or "").lower() else 0
            entries[row["doi"]] = [
                r_idx,
                round(float(row["severity"]), 2),
                row["retraction_date"] or "",
                is_eoc,
            ]

    rw_payload = json.dumps({"reasons": reasons, "entries": entries}, separators=(",", ":")).encode(
        "utf-8"
    )
    rw_out = OUT_DIR / "retraction_watch.json.gz"
    with gzip.open(rw_out, "wb", compresslevel=9) as gz:
        gz.write(rw_payload)
    print(
        f"[Export] retraction_watch.json.gz: {rw_out.stat().st_size / 1024:.1f} KB "
        f"({len(entries):,} DOIs, {len(reasons):,} unique reasons)"
    )


if __name__ == "__main__":
    export_all()
