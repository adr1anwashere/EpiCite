"""Download and index the Crossref Labs Retraction Watch Open CSV into SQLite.

Usage:
    PYTHONPATH=backend .venv/bin/python backend/scripts/index_retraction_watch.py
"""

from __future__ import annotations

import argparse
import csv
import io
import time
from pathlib import Path
from typing import Optional

import httpx

from app.config import get_settings
from app.db.database import get_connection, init_db, normalize_doi


RETRACTION_WATCH_CSV_URL = (
    "https://gitlab.com/crossref/retraction-watch-data/-/raw/main/retraction_watch.csv"
)

# Priority when multiple Retraction Watch records exist for the same DOI
NATURE_PRIORITY: dict[str, int] = {
    "retraction": 4,
    "expression of concern": 3,
    "correction": 2,
    "reinstatement": 1,
}


def compute_retraction_severity(reason: str, nature: str) -> float:
    """Map Retraction Watch reason taxonomy & nature to severity in [0.25, 1.0]."""
    r = (reason or "").lower()
    n = (nature or "").strip().lower()

    if n == "reinstatement":
        return 0.0

    # Tier 1: Fabricated / falsified / manipulated data or images
    if any(
        kw in r
        for kw in (
            "falsification",
            "fabrication",
            "manipulation of images",
            "manipulation of data",
            "manipulation of results",
            "duplication of image",
            "hoax",
            "fake data",
            "misconduct",
            "forged",
        )
    ):
        base = 1.0
    # Tier 2: Compromised peer review / paper mill / AI-generated fraud
    elif any(
        kw in r
        for kw in (
            "paper mill",
            "compromised peer review",
            "fake peer review",
            "peer review",
            "computer-generated",
            "rogue editor",
            "third party",
        )
    ):
        base = 0.9
    # Tier 3: Plagiarism or major unresolved data/results concerns
    elif any(
        kw in r
        for kw in (
            "plagiarism",
            "duplication of article",
            "duplication of text",
            "unreliable results",
            "unreliable data",
            "concerns/issues about data",
            "concerns/issues about results",
            "concerns/issues about image",
            "original data",
            "ethical violations",
            "irb",
        )
    ):
        base = 0.65
    # Tier 4: Methodological / analytical / honest errors
    elif any(
        kw in r
        for kw in (
            "error in",
            "honest error",
            "contamination",
            "statistical",
            "results not reproducible",
            "lack of reproducibility",
            "method",
        )
    ):
        base = 0.5
    # Tier 5: Editorial / administrative / publisher duplicate
    else:
        base = 0.25

    if n == "expression of concern":
        return round(max(0.25, base * 0.65), 2)
    if n == "correction":
        return round(max(0.2, base * 0.4), 2)
    return base


def clean_reason_text(raw: str) -> str:
    parts = [p.strip() for p in (raw or "").split(";") if p.strip()]
    return "; ".join(parts) if parts else "Retracted (reason unspecified)"


def clean_date_text(raw: str) -> Optional[str]:
    val = (raw or "").strip()
    if not val:
        return None
    # Strip trailing ' 0:00' timestamp common in Retraction Watch CSV
    return val.split(" ")[0]


def parse_retraction_watch_stream(text_stream: io.TextIOBase) -> dict[str, tuple]:
    """Parse Retraction Watch CSV stream, keeping highest-severity record per DOI."""
    reader = csv.DictReader(text_stream)
    best_by_doi: dict[str, tuple[int, float, tuple]] = {}

    for row in reader:
        doi = normalize_doi(row.get("OriginalPaperDOI"))
        if not doi:
            continue

        nature_raw = (row.get("RetractionNature") or "Retraction").strip()
        nature_key = nature_raw.lower()
        priority = NATURE_PRIORITY.get(nature_key, 2)

        # Skip pure corrections / reinstatements unless we only track retractions & EoCs
        if nature_key not in {"retraction", "expression of concern"}:
            continue

        reason = clean_reason_text(row.get("Reason") or "")
        severity = compute_retraction_severity(reason, nature_raw)
        record = (
            doi,
            (row.get("Title") or "Untitled retracted work").strip(),
            reason,
            severity,
            clean_date_text(row.get("RetractionDate") or ""),
            nature_raw,
            clean_date_text(row.get("OriginalPaperDate") or ""),
        )

        existing = best_by_doi.get(doi)
        if existing is None or (priority, severity) > (existing[0], existing[1]):
            best_by_doi[doi] = (priority, severity, record)

    return {doi: payload[2] for doi, payload in best_by_doi.items()}


def index_retraction_watch(
    *,
    csv_path: Optional[Path] = None,
    db_path: Optional[Path] = None,
    keep_csv: bool = False,
) -> int:
    """Download (or read local) Retraction Watch CSV and bulk-index into SQLite."""
    settings = get_settings()
    target_db = init_db(db_path)
    t0 = time.perf_counter()

    if csv_path and csv_path.exists():
        print(f"[RetractionWatch] Reading local CSV: {csv_path}")
        with csv_path.open("r", encoding="utf-8", errors="replace", newline="") as f:
            records = parse_retraction_watch_stream(f)
    else:
        download_path = target_db.parent / "retraction_watch.csv"
        print(f"[RetractionWatch] Downloading CSV from {RETRACTION_WATCH_CSV_URL} ...")
        headers = {
            "User-Agent": f"EpiCite/0.1 (mailto:{settings.openalex_mailto})",
        }
        with httpx.Client(timeout=120.0, follow_redirects=True, headers=headers) as client:
            with client.stream("GET", RETRACTION_WATCH_CSV_URL) as resp:
                resp.raise_for_status()
                with download_path.open("wb") as out:
                    for chunk in resp.iter_bytes(chunk_size=1024 * 256):
                        out.write(chunk)
        print(
            f"[RetractionWatch] Downloaded {download_path.stat().st_size / 1e6:.1f} MB "
            f"in {time.perf_counter() - t0:.1f}s. Parsing..."
        )
        with download_path.open("r", encoding="utf-8", errors="replace", newline="") as f:
            records = parse_retraction_watch_stream(f)
        if not keep_csv:
            download_path.unlink(missing_ok=True)

    t_insert = time.perf_counter()
    with get_connection(target_db) as conn:
        conn.execute("DELETE FROM retraction_watch;")
        conn.executemany(
            """
            INSERT INTO retraction_watch (
                doi, title, reason, severity, retraction_date,
                retraction_nature, original_paper_date
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            list(records.values()),
        )

    elapsed = time.perf_counter() - t0
    print(
        f"[RetractionWatch] Indexed {len(records):,} unique DOIs into {target_db} "
        f"(insert {time.perf_counter() - t_insert:.2f}s, total {elapsed:.1f}s)."
    )
    return len(records)


def main() -> None:
    parser = argparse.ArgumentParser(description="Index Retraction Watch CSV into SQLite.")
    parser.add_argument("--csv", type=Path, default=None, help="Optional local CSV path")
    parser.add_argument("--db", type=Path, default=None, help="Optional SQLite DB path")
    parser.add_argument(
        "--keep-csv",
        action="store_true",
        help="Keep downloaded CSV on disk after indexing",
    )
    args = parser.parse_args()
    index_retraction_watch(csv_path=args.csv, db_path=args.db, keep_csv=args.keep_csv)


if __name__ == "__main__":
    main()
