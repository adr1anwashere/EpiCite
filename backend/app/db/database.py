"""SQLite persistence layer for EpiCite (Retraction Watch index, paper cache, audits)."""

from __future__ import annotations

import json
import re
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator, Optional

from app.config import get_settings


DOI_PREFIX_RE = re.compile(r"^(?:https?://(?:dx\.)?doi\.org/|doi:\s*)", re.IGNORECASE)


def normalize_doi(raw: Optional[str]) -> Optional[str]:
    """Normalize a DOI string to bare lowercase form (e.g. '10.1038/nature04533')."""
    if not raw:
        return None
    cleaned = DOI_PREFIX_RE.sub("", raw.strip()).strip().rstrip(".,;")
    # Strip trailing ')' only when unbalanced (preserves Elsevier DOIs like 10.1016/S0140-6736(97)11096-0)
    while cleaned.endswith(")") and cleaned.count(")") > cleaned.count("("):
        cleaned = cleaned[:-1].rstrip(".,;")
    if not cleaned or cleaned.lower() in {"unavailable", "none", "n/a", "null", "0"}:
        return None
    if not cleaned.startswith("10."):
        return None
    return cleaned.lower()


def normalize_openalex_id(raw: str) -> str:
    """Normalize an OpenAlex work URI or ID to compact 'W...' form."""
    val = raw.strip()
    if "/" in val:
        val = val.rsplit("/", 1)[-1]
    return val.upper()


def _db_path(override: Optional[Path] = None) -> Path:
    if override is not None:
        override.parent.mkdir(parents=True, exist_ok=True)
        return override
    return get_settings().resolved_db_path


@contextmanager
def get_connection(db_path: Optional[Path] = None) -> Iterator[sqlite3.Connection]:
    """Open a WAL-enabled SQLite connection with Row factory and auto-commit."""
    path = _db_path(db_path)
    conn = sqlite3.connect(str(path), timeout=30.0)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        conn.execute("PRAGMA temp_store=MEMORY;")
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS retraction_watch (
    doi TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    reason TEXT NOT NULL,
    severity REAL NOT NULL,
    retraction_date TEXT,
    retraction_nature TEXT NOT NULL,
    original_paper_date TEXT
);

CREATE TABLE IF NOT EXISTS papers_cache (
    openalex_id TEXT PRIMARY KEY,
    doi TEXT,
    title TEXT NOT NULL,
    year INTEGER,
    venue TEXT,
    authors_json TEXT NOT NULL,
    abstract TEXT,
    is_retracted INTEGER NOT NULL DEFAULT 0,
    cited_by_count INTEGER NOT NULL DEFAULT 0,
    reference_count INTEGER NOT NULL DEFAULT 0,
    open_access INTEGER NOT NULL DEFAULT 0,
    referenced_works_json TEXT NOT NULL,
    fetched_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_papers_cache_doi ON papers_cache(doi);

CREATE TABLE IF NOT EXISTS citing_cache (
    cited_id TEXT PRIMARY KEY,
    citing_ids_json TEXT NOT NULL,
    fetched_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audits (
    audit_id TEXT PRIMARY KEY,
    mode TEXT NOT NULL,
    root_title TEXT NOT NULL,
    root_doi TEXT,
    integrity_score REAL NOT NULL,
    risk_tier TEXT NOT NULL,
    graph_json TEXT NOT NULL,
    brief_json TEXT NOT NULL,
    is_showcase INTEGER NOT NULL DEFAULT 0,
    showcase_slug TEXT,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audits_showcase ON audits(is_showcase, showcase_slug);
"""


def init_db(db_path: Optional[Path] = None) -> Path:
    """Ensure SQLite database file and all tables/indexes exist."""
    path = _db_path(db_path)
    with get_connection(path) as conn:
        conn.executescript(SCHEMA_SQL)
    return path


# ─── Retraction Watch Queries ────────────────────────────────────────────


def get_retraction_count(db_path: Optional[Path] = None) -> int:
    path = _db_path(db_path)
    if not path.exists():
        return 0
    with get_connection(path) as conn:
        row = conn.execute("SELECT COUNT(*) AS cnt FROM retraction_watch").fetchone()
        return int(row["cnt"]) if row else 0


def get_retraction_by_doi(
    doi: Optional[str], db_path: Optional[Path] = None
) -> Optional[dict[str, Any]]:
    norm = normalize_doi(doi)
    if not norm:
        return None
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT * FROM retraction_watch WHERE doi = ?", (norm,)
        ).fetchone()
        return dict(row) if row else None


def get_retractions_batch(
    dois: list[str], db_path: Optional[Path] = None
) -> dict[str, dict[str, Any]]:
    """Fast O(1)-per-DOI batch lookup against indexed retraction_watch table."""
    normalized = sorted({n for d in dois if (n := normalize_doi(d))})
    if not normalized:
        return {}
    results: dict[str, dict[str, Any]] = {}
    with get_connection(db_path) as conn:
        # Chunk at 500 to stay safely under SQLite's bind-parameter limit
        for i in range(0, len(normalized), 500):
            chunk = normalized[i : i + 500]
            placeholders = ",".join("?" for _ in chunk)
            rows = conn.execute(
                f"SELECT * FROM retraction_watch WHERE doi IN ({placeholders})",
                chunk,
            ).fetchall()
            for row in rows:
                results[row["doi"]] = dict(row)
    return results


# ─── OpenAlex Paper Cache Queries ────────────────────────────────────────


def _row_to_cached_paper(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "openalex_id": row["openalex_id"],
        "doi": row["doi"],
        "title": row["title"],
        "year": row["year"],
        "venue": row["venue"],
        "authors": json.loads(row["authors_json"]),
        "abstract": row["abstract"],
        "is_retracted": bool(row["is_retracted"]),
        "cited_by_count": int(row["cited_by_count"]),
        "reference_count": int(row["reference_count"]),
        "open_access": bool(row["open_access"]),
        "referenced_works": json.loads(row["referenced_works_json"]),
        "fetched_at": row["fetched_at"],
    }


def get_cached_papers_batch(
    openalex_ids: list[str], db_path: Optional[Path] = None
) -> dict[str, dict[str, Any]]:
    ids = sorted({normalize_openalex_id(i) for i in openalex_ids if i})
    if not ids:
        return {}
    out: dict[str, dict[str, Any]] = {}
    with get_connection(db_path) as conn:
        for i in range(0, len(ids), 500):
            chunk = ids[i : i + 500]
            placeholders = ",".join("?" for _ in chunk)
            rows = conn.execute(
                f"SELECT * FROM papers_cache WHERE openalex_id IN ({placeholders})",
                chunk,
            ).fetchall()
            for row in rows:
                out[row["openalex_id"]] = _row_to_cached_paper(row)
    return out


def get_cached_paper_by_doi(
    doi: Optional[str], db_path: Optional[Path] = None
) -> Optional[dict[str, Any]]:
    norm = normalize_doi(doi)
    if not norm:
        return None
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT * FROM papers_cache WHERE doi = ? LIMIT 1", (norm,)
        ).fetchone()
        return _row_to_cached_paper(row) if row else None


def upsert_cached_papers(
    papers: list[dict[str, Any]], db_path: Optional[Path] = None
) -> None:
    if not papers:
        return
    now = datetime.now(timezone.utc).isoformat()
    rows = []
    for p in papers:
        rows.append(
            (
                normalize_openalex_id(p["openalex_id"]),
                normalize_doi(p.get("doi")),
                p.get("title") or "Untitled work",
                p.get("year"),
                p.get("venue"),
                json.dumps(p.get("authors") or []),
                p.get("abstract"),
                int(bool(p.get("is_retracted", False))),
                int(p.get("cited_by_count") or 0),
                int(p.get("reference_count") or len(p.get("referenced_works") or [])),
                int(bool(p.get("open_access", False))),
                json.dumps(p.get("referenced_works") or []),
                now,
            )
        )
    with get_connection(db_path) as conn:
        conn.executemany(
            """
            INSERT INTO papers_cache (
                openalex_id, doi, title, year, venue, authors_json, abstract,
                is_retracted, cited_by_count, reference_count, open_access,
                referenced_works_json, fetched_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(openalex_id) DO UPDATE SET
                doi = excluded.doi,
                title = excluded.title,
                year = excluded.year,
                venue = excluded.venue,
                authors_json = excluded.authors_json,
                abstract = COALESCE(excluded.abstract, papers_cache.abstract),
                is_retracted = excluded.is_retracted,
                cited_by_count = excluded.cited_by_count,
                reference_count = excluded.reference_count,
                open_access = excluded.open_access,
                referenced_works_json = excluded.referenced_works_json,
                fetched_at = excluded.fetched_at
            """,
            rows,
        )


# ─── Audit & Showcase Persistence ────────────────────────────────────────


def get_cached_citing_ids(
    cited_id: str, db_path: Optional[Path] = None
) -> Optional[list[str]]:
    cid = normalize_openalex_id(cited_id)
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT citing_ids_json FROM citing_cache WHERE cited_id = ?", (cid,)
        ).fetchone()
        return json.loads(row["citing_ids_json"]) if row else None


def upsert_cached_citing_ids(
    cited_id: str, citing_ids: list[str], db_path: Optional[Path] = None
) -> None:
    cid = normalize_openalex_id(cited_id)
    now = datetime.now(timezone.utc).isoformat()
    with get_connection(db_path) as conn:
        conn.execute(
            """
            INSERT INTO citing_cache (cited_id, citing_ids_json, fetched_at)
            VALUES (?, ?, ?)
            ON CONFLICT(cited_id) DO UPDATE SET
                citing_ids_json = excluded.citing_ids_json,
                fetched_at = excluded.fetched_at
            """,
            (cid, json.dumps([normalize_openalex_id(i) for i in citing_ids]), now),
        )


def save_audit(
    *,
    audit_id: str,
    mode: str,
    root_title: str,
    root_doi: Optional[str],
    integrity_score: float,
    risk_tier: str,
    graph_json: str,
    brief_json: str,
    is_showcase: bool = False,
    showcase_slug: Optional[str] = None,
    created_at: Optional[str] = None,
    db_path: Optional[Path] = None,
) -> None:
    ts = created_at or datetime.now(timezone.utc).isoformat()
    with get_connection(db_path) as conn:
        conn.execute(
            """
            INSERT INTO audits (
                audit_id, mode, root_title, root_doi, integrity_score, risk_tier,
                graph_json, brief_json, is_showcase, showcase_slug, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(audit_id) DO UPDATE SET
                integrity_score = excluded.integrity_score,
                risk_tier = excluded.risk_tier,
                graph_json = excluded.graph_json,
                brief_json = excluded.brief_json,
                is_showcase = excluded.is_showcase,
                showcase_slug = excluded.showcase_slug
            """,
            (
                audit_id,
                mode,
                root_title,
                normalize_doi(root_doi),
                float(integrity_score),
                risk_tier,
                graph_json,
                brief_json,
                int(bool(is_showcase)),
                showcase_slug,
                ts,
            ),
        )


def get_audit_row(
    audit_id: str, db_path: Optional[Path] = None
) -> Optional[dict[str, Any]]:
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT * FROM audits WHERE audit_id = ?", (audit_id,)
        ).fetchone()
        return dict(row) if row else None


def get_showcase_count(db_path: Optional[Path] = None) -> int:
    path = _db_path(db_path)
    if not path.exists():
        return 0
    with get_connection(path) as conn:
        row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM audits WHERE is_showcase = 1"
        ).fetchone()
        return int(row["cnt"]) if row else 0
