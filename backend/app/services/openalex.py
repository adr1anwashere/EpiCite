"""Risk-aware OpenAlex & CrossRef batch citation crawler for EpiCite."""

from __future__ import annotations

import asyncio
import re
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Optional
from urllib.parse import quote

import httpx

from app.config import get_settings
from app.db.database import (
    get_cached_citing_ids,
    get_cached_paper_by_doi,
    get_cached_papers_batch,
    get_retractions_batch,
    init_db,
    normalize_doi,
    normalize_openalex_id,
    upsert_cached_citing_ids,
    upsert_cached_papers,
)


OPENALEX_BASE = "https://api.openalex.org"
CROSSREF_BASE = "https://api.crossref.org"

OPENALEX_SELECT = (
    "id,doi,title,publication_year,primary_location,authorships,"
    "abstract_inverted_index,is_retracted,cited_by_count,referenced_works,open_access"
)

DOI_EXTRACT_RE = re.compile(r"(10\.\d{4,9}/[^\s\"'<>\]]+)", re.IGNORECASE)
ARXIV_EXTRACT_RE = re.compile(
    r"(?:arxiv\.org/(?:abs|pdf)/|arxiv:\s*)?(\d{4}\.\d{4,5})(?:v\d+)?",
    re.IGNORECASE,
)
OPENALEX_ID_RE = re.compile(r"^(?:https?://openalex\.org/)?(W\d+)$", re.IGNORECASE)


def reconstruct_abstract(
    inverted_index: Optional[dict[str, list[int]]], max_chars: int = 1800
) -> Optional[str]:
    """Reconstruct readable abstract text from OpenAlex abstract_inverted_index."""
    if not inverted_index or not isinstance(inverted_index, dict):
        return None
    max_pos = -1
    for positions in inverted_index.values():
        if positions:
            local_max = max(positions)
            if local_max > max_pos:
                max_pos = local_max
    if max_pos < 0:
        return None
    # Guard against malformed extreme indices
    capped_len = min(max_pos + 1, 2000)
    words = [""] * capped_len
    for token, positions in inverted_index.items():
        for pos in positions:
            if 0 <= pos < capped_len:
                words[pos] = token
    text = " ".join(w for w in words if w).strip()
    if not text:
        return None
    if len(text) > max_chars:
        text = text[:max_chars].rsplit(" ", 1)[0] + "…"
    return text


def make_short_label(
    authors: list[str], year: Optional[int], title: str
) -> str:
    """Format compact node label (e.g. 'Lesné 2006') matching ui.md §5.4."""
    year_str = str(year) if year else "n.d."
    if authors:
        first = authors[0].strip()
        if "," in first:
            surname = first.split(",", 1)[0].strip()
        else:
            parts = first.split()
            surname = parts[-1] if parts else "Unknown"
        surname = re.sub(r"[^\w\-']", "", surname) or "Unknown"
        return f"{surname} {year_str}"
    words = [w for w in re.split(r"\s+", title.strip()) if w]
    prefix = " ".join(words[:2])[:14] if words else "Paper"
    return f"{prefix} {year_str}"


def parse_openalex_work(raw: dict[str, Any]) -> dict[str, Any]:
    """Normalize a raw OpenAlex Work JSON object into our internal paper dict."""
    oa_id = normalize_openalex_id(raw.get("id") or "")
    doi = normalize_doi(raw.get("doi"))
    title = (raw.get("title") or "Untitled work").strip()
    year = raw.get("publication_year")

    authors: list[str] = []
    for auth in raw.get("authorships") or []:
        author_obj = auth.get("author") or {}
        name = author_obj.get("display_name")
        if name:
            authors.append(str(name))
        if len(authors) >= 8:
            break

    venue: Optional[str] = None
    primary_loc = raw.get("primary_location") or {}
    source_obj = primary_loc.get("source") or {}
    if source_obj.get("display_name"):
        venue = str(source_obj["display_name"])

    abstract = reconstruct_abstract(raw.get("abstract_inverted_index"))
    refs_raw = raw.get("referenced_works") or []
    referenced_works = [normalize_openalex_id(r) for r in refs_raw if r]

    oa_obj = raw.get("open_access") or {}
    open_access = bool(oa_obj.get("is_oa", False))

    return {
        "openalex_id": oa_id,
        "doi": doi,
        "title": title,
        "year": int(year) if isinstance(year, int) else None,
        "venue": venue,
        "authors": authors,
        "abstract": abstract,
        "is_retracted": bool(raw.get("is_retracted", False)),
        "cited_by_count": int(raw.get("cited_by_count") or 0),
        "reference_count": len(referenced_works),
        "open_access": open_access,
        "referenced_works": referenced_works,
    }


@dataclass
class CrawledNode:
    """Enriched node produced by the Phase 1 crawler prior to NLI/GNN scoring."""

    id: str
    doi: Optional[str]
    title: str
    short_label: str
    authors: list[str]
    year: Optional[int]
    venue: Optional[str]
    abstract: Optional[str]
    cited_by_count: int
    reference_count: int
    hop: int
    role: str  # "root" | "draft" | "upstream" | "downstream"
    is_retracted: bool
    has_expression_of_concern: bool
    retraction_reason: Optional[str]
    retraction_date: Optional[str]
    retraction_severity: float
    open_access: bool
    referenced_works: list[str] = field(default_factory=list)


@dataclass
class CrawledEdge:
    """Directed citation edge linking two crawled nodes."""

    id: str
    source: str  # lower-hop node for left-to-right layout
    target: str  # higher-hop node for left-to-right layout
    citing_id: str
    cited_id: str
    direction: str  # "depends_on" | "cited_by"


@dataclass
class CrawledGraph:
    root_id: str
    mode: str  # "paper" | "bibliography"
    crawl_strategy: str  # "blast_radius" | "dependency_hybrid" | "bibliography"
    nodes: dict[str, CrawledNode]
    edges: list[CrawledEdge]
    elapsed_ms: float
    cache_hits: int
    api_calls: int
    resolved_refs: Optional[int] = None
    extracted_refs: Optional[int] = None


class OpenAlexCrawler:
    """Async risk-aware batch crawler backed by SQLite paper cache & Retraction Watch."""

    def __init__(
        self,
        *,
        db_path: Optional[Path] = None,
        mailto: Optional[str] = None,
        timeout_sec: Optional[float] = None,
    ) -> None:
        settings = get_settings()
        self.db_path = db_path or settings.resolved_db_path
        init_db(self.db_path)
        self.mailto = mailto or settings.openalex_mailto
        self.timeout_sec = timeout_sec or settings.crawl_timeout_sec
        self.headers = {
            "User-Agent": f"EpiCite/0.1 (mailto:{self.mailto})",
            "Accept": "application/json",
        }

    def _params(self, extra: Optional[dict[str, Any]] = None) -> dict[str, Any]:
        params: dict[str, Any] = {"mailto": self.mailto}
        if extra:
            params.update(extra)
        return params

    async def _get_json(
        self,
        client: httpx.AsyncClient,
        url: str,
        params: Optional[dict[str, Any]] = None,
        timeout: float = 14.0,
    ) -> Optional[dict[str, Any]]:
        for attempt in range(2):
            try:
                resp = await client.get(url, params=params, timeout=timeout)
                if resp.status_code == 200:
                    return resp.json()
                if resp.status_code in {429, 500, 502, 503, 504} and attempt == 0:
                    await asyncio.sleep(0.5)
                    continue
                return None
            except (httpx.HTTPError, asyncio.TimeoutError):
                if attempt == 0:
                    await asyncio.sleep(0.3)
                    continue
                return None
        return None

    async def resolve_query(
        self, query: str, client: httpx.AsyncClient
    ) -> tuple[Optional[dict[str, Any]], bool, int]:
        """Resolve a DOI, arXiv ID/URL, OpenAlex ID, or title into a normalized work dict.

        Returns: (work_dict, was_cache_hit, api_calls_used)
        """
        q = query.strip()
        api_calls = 0

        # 1. Direct OpenAlex ID
        oa_match = OPENALEX_ID_RE.match(q)
        if oa_match:
            oa_id = normalize_openalex_id(oa_match.group(1))
            cached = get_cached_papers_batch([oa_id], self.db_path).get(oa_id)
            if cached:
                return cached, True, 0
            api_calls += 1
            data = await self._get_json(
                client,
                f"{OPENALEX_BASE}/works/{oa_id}",
                self._params({"select": OPENALEX_SELECT}),
            )
            if data and data.get("id"):
                work = parse_openalex_work(data)
                upsert_cached_papers([work], self.db_path)
                return work, False, api_calls
            return None, False, api_calls

        # 2. DOI lookup (bare DOI or doi.org URL)
        doi_match = DOI_EXTRACT_RE.search(q)
        if doi_match:
            doi = normalize_doi(doi_match.group(1))
            if doi:
                cached = get_cached_paper_by_doi(doi, self.db_path)
                if cached:
                    return cached, True, 0
                api_calls += 1
                encoded = quote(f"https://doi.org/{doi}", safe="")
                data = await self._get_json(
                    client,
                    f"{OPENALEX_BASE}/works/{encoded}",
                    self._params({"select": OPENALEX_SELECT}),
                )
                if data and data.get("id"):
                    work = parse_openalex_work(data)
                    upsert_cached_papers([work], self.db_path)
                    return work, False, api_calls

        # 3. arXiv ID / URL -> OpenAlex arXiv DOI (10.48550/arXiv.<id>) + search fallback
        arxiv_match = ARXIV_EXTRACT_RE.search(q)
        if arxiv_match and (
            "arxiv" in q.lower() or re.fullmatch(r"\d{4}\.\d{4,5}(?:v\d+)?", q)
        ):
            arxiv_id = arxiv_match.group(1)
            arxiv_doi = f"10.48550/arxiv.{arxiv_id}"
            cached = get_cached_paper_by_doi(arxiv_doi, self.db_path)
            if cached:
                return cached, True, 0

            api_calls += 1
            encoded = quote(f"https://doi.org/{arxiv_doi}", safe="")
            data = await self._get_json(
                client,
                f"{OPENALEX_BASE}/works/{encoded}",
                self._params({"select": OPENALEX_SELECT}),
            )
            if data and data.get("id"):
                work = parse_openalex_work(data)
                upsert_cached_papers([work], self.db_path)
                return work, False, api_calls

            # Fallback: search by arXiv ID string
            api_calls += 1
            search_data = await self._get_json(
                client,
                f"{OPENALEX_BASE}/works",
                self._params(
                    {"search": arxiv_id, "per-page": 3, "select": OPENALEX_SELECT}
                ),
            )
            results = (search_data or {}).get("results") or []
            if results:
                work = parse_openalex_work(results[0])
                upsert_cached_papers([work], self.db_path)
                return work, False, api_calls

        # 4. Title / keyword search via OpenAlex
        api_calls += 1
        search_data = await self._get_json(
            client,
            f"{OPENALEX_BASE}/works",
            self._params({"search": q, "per-page": 5, "select": OPENALEX_SELECT}),
        )
        results = (search_data or {}).get("results") or []
        if results:
            # Prefer exact normalized title match; otherwise OpenAlex top relevance result
            q_lower = re.sub(r"\W+", " ", q.lower()).strip()
            best = results[0]
            for item in results:
                t_lower = re.sub(r"\W+", " ", (item.get("title") or "").lower()).strip()
                if t_lower == q_lower:
                    best = item
                    break
            work = parse_openalex_work(best)
            upsert_cached_papers([work], self.db_path)
            return work, False, api_calls

        # 5. CrossRef fallback to discover a DOI for tricky titles
        api_calls += 1
        cr_data = await self._get_json(
            client,
            f"{CROSSREF_BASE}/works",
            {"query.bibliographic": q, "rows": 1, "mailto": self.mailto},
            timeout=6.0,
        )
        items = ((cr_data or {}).get("message") or {}).get("items") or []
        if items and items[0].get("DOI"):
            found_doi = normalize_doi(items[0]["DOI"])
            if found_doi:
                api_calls += 1
                encoded = quote(f"https://doi.org/{found_doi}", safe="")
                data = await self._get_json(
                    client,
                    f"{OPENALEX_BASE}/works/{encoded}",
                    self._params({"select": OPENALEX_SELECT}),
                )
                if data and data.get("id"):
                    work = parse_openalex_work(data)
                    upsert_cached_papers([work], self.db_path)
                    return work, False, api_calls

        return None, False, api_calls

    async def fetch_works_batch(
        self, openalex_ids: list[str], client: httpx.AsyncClient
    ) -> tuple[dict[str, dict[str, Any]], int, int]:
        """Batch-fetch OpenAlex works (50 per HTTP request) with SQLite cache-first lookup."""
        unique_ids = list(dict.fromkeys(normalize_openalex_id(i) for i in openalex_ids if i))
        if not unique_ids:
            return {}, 0, 0

        cached = get_cached_papers_batch(unique_ids, self.db_path)
        missing = [i for i in unique_ids if i not in cached]
        cache_hits = len(cached)
        api_calls = 0

        if not missing:
            return cached, cache_hits, 0

        fetched: dict[str, dict[str, Any]] = {}
        chunks = [missing[i : i + 25] for i in range(0, len(missing), 25)]

        async def _fetch_chunk(chunk: list[str]) -> list[dict[str, Any]]:
            filter_val = "|".join(chunk)
            data = await self._get_json(
                client,
                f"{OPENALEX_BASE}/works",
                self._params(
                    {
                        "filter": f"openalex:{filter_val}",
                        "per-page": len(chunk),
                        "select": OPENALEX_SELECT,
                    }
                ),
                timeout=12.0,
            )
            return [parse_openalex_work(r) for r in (data or {}).get("results") or []]

        api_calls += len(chunks)
        chunk_results = await asyncio.gather(*(_fetch_chunk(c) for c in chunks))
        to_upsert: list[dict[str, Any]] = []
        for batch in chunk_results:
            for work in batch:
                fetched[work["openalex_id"]] = work
                to_upsert.append(work)

        if to_upsert:
            upsert_cached_papers(to_upsert, self.db_path)

        merged = {**cached, **fetched}
        return merged, cache_hits, api_calls

    async def fetch_citing_works(
        self,
        openalex_id: str,
        client: httpx.AsyncClient,
        *,
        limit: int = 8,
        include_retracted_probe: bool = True,
    ) -> tuple[list[dict[str, Any]], int, int]:
        """Fetch top influential + retracted downstream papers citing `openalex_id`.

        Returns: (works, cache_hits, api_calls)
        """
        oa_id = normalize_openalex_id(openalex_id)
        cached_ids = get_cached_citing_ids(oa_id, self.db_path)
        if cached_ids is not None:
            cached_map = get_cached_papers_batch(cached_ids[: limit + 4], self.db_path)
            ordered = [cached_map[cid] for cid in cached_ids if cid in cached_map]
            if ordered or len(cached_ids) == 0:
                return ordered[: limit + 4], max(len(ordered), 1), 0

        tasks = [
            self._get_json(
                client,
                f"{OPENALEX_BASE}/works",
                self._params(
                    {
                        "filter": f"cites:{oa_id}",
                        "sort": "cited_by_count:desc",
                        "per-page": limit,
                        "select": OPENALEX_SELECT,
                    }
                ),
                timeout=14.0,
            )
        ]
        if include_retracted_probe:
            tasks.append(
                self._get_json(
                    client,
                    f"{OPENALEX_BASE}/works",
                    self._params(
                        {
                            "filter": f"cites:{oa_id},is_retracted:true",
                            "sort": "cited_by_count:desc",
                            "per-page": 4,
                            "select": OPENALEX_SELECT,
                        }
                    ),
                    timeout=10.0,
                )
            )

        responses = await asyncio.gather(*tasks)
        api_calls = len(tasks)
        primary_succeeded = responses[0] is not None
        seen: set[str] = set()
        works: list[dict[str, Any]] = []
        # Retracted citing papers first for risk prioritization
        ordered_responses = list(reversed(responses)) if include_retracted_probe else responses
        for resp in ordered_responses:
            for raw in (resp or {}).get("results") or []:
                work = parse_openalex_work(raw)
                wid = work["openalex_id"]
                if wid not in seen and wid != oa_id:
                    seen.add(wid)
                    works.append(work)

        if works:
            upsert_cached_papers(works, self.db_path)
        # Only cache citing list when primary OpenAlex query actually succeeded
        if primary_succeeded:
            upsert_cached_citing_ids(oa_id, [w["openalex_id"] for w in works], self.db_path)
        return works, 0, api_calls

    def _enrich_with_retraction_watch(
        self, work: dict[str, Any], rw_map: dict[str, dict[str, Any]]
    ) -> dict[str, Any]:
        doi = normalize_doi(work.get("doi"))
        rw = rw_map.get(doi) if doi else None
        is_retracted = bool(work.get("is_retracted", False))
        has_eoc = False
        reason: Optional[str] = None
        ret_date: Optional[str] = None
        severity = 0.0

        if rw:
            nature = (rw.get("retraction_nature") or "").lower()
            reason = rw.get("reason")
            ret_date = rw.get("retraction_date")
            severity = float(rw.get("severity") or 0.5)
            if "expression of concern" in nature:
                has_eoc = True
            else:
                is_retracted = True
        elif is_retracted:
            reason = "Flagged as retracted in OpenAlex metadata"
            severity = 0.7

        return {
            **work,
            "is_retracted": is_retracted,
            "has_expression_of_concern": has_eoc,
            "retraction_reason": reason,
            "retraction_date": ret_date,
            "retraction_severity": severity,
        }

    def _to_crawled_node(
        self, enriched: dict[str, Any], *, hop: int, role: str
    ) -> CrawledNode:
        return CrawledNode(
            id=enriched["openalex_id"],
            doi=enriched.get("doi"),
            title=enriched.get("title") or "Untitled work",
            short_label=make_short_label(
                enriched.get("authors") or [],
                enriched.get("year"),
                enriched.get("title") or "Paper",
            ),
            authors=enriched.get("authors") or [],
            year=enriched.get("year"),
            venue=enriched.get("venue"),
            abstract=enriched.get("abstract"),
            cited_by_count=int(enriched.get("cited_by_count") or 0),
            reference_count=int(enriched.get("reference_count") or 0),
            hop=hop,
            role=role,
            is_retracted=bool(enriched.get("is_retracted", False)),
            has_expression_of_concern=bool(enriched.get("has_expression_of_concern", False)),
            retraction_reason=enriched.get("retraction_reason"),
            retraction_date=enriched.get("retraction_date"),
            retraction_severity=float(enriched.get("retraction_severity") or 0.0),
            open_access=bool(enriched.get("open_access", False)),
            referenced_works=enriched.get("referenced_works") or [],
        )

    def _prioritize_works(
        self, works: list[dict[str, Any]], rw_map: dict[str, dict[str, Any]], limit: int
    ) -> list[dict[str, Any]]:
        """Rank candidate works: retracted/RW hits first, then abstract availability & citations."""

        def _score(w: dict[str, Any]) -> tuple[int, int, int]:
            doi = normalize_doi(w.get("doi"))
            is_ret = int(bool(w.get("is_retracted")) or bool(doi and doi in rw_map))
            has_abs = int(bool(w.get("abstract")))
            cites = int(w.get("cited_by_count") or 0)
            return (is_ret, has_abs, cites)

        return sorted(works, key=_score, reverse=True)[:limit]

    async def crawl_paper(
        self,
        query: str,
        *,
        max_hops: int = 3,
        max_nodes: int = 45,
        max_edges: int = 90,
        force_strategy: Optional[str] = None,
        progress_cb: Optional[Callable[[str], None]] = None,
    ) -> CrawledGraph:
        """Execute a bounded, risk-aware multi-hop citation crawl for a single paper."""
        t0 = time.perf_counter()
        deadline = t0 + self.timeout_sec
        cache_hits = 0
        api_calls = 0

        async with httpx.AsyncClient(headers=self.headers, follow_redirects=True) as client:
            root_work, was_hit, calls = await self.resolve_query(query, client)
            api_calls += calls
            if was_hit:
                cache_hits += 1
            if root_work is None:
                raise ValueError(f"Could not resolve paper for query: {query!r}")

            root_id = root_work["openalex_id"]
            root_rw = get_retractions_batch(
                [root_work["doi"]] if root_work.get("doi") else [], self.db_path
            )
            root_enriched = self._enrich_with_retraction_watch(root_work, root_rw)

            # Decide crawl strategy:
            # Blast-radius (downstream) when root is retracted, has EoC, or is a
            # recent high-velocity arXiv preprint with active citing discussion (e.g. LK-99).
            root_doi_str = root_enriched.get("doi") or ""
            root_year = root_enriched.get("year") or 0
            is_recent_arxiv_preprint = (
                "10.48550/arxiv." in root_doi_str
                and root_year >= 2022
                and root_enriched["cited_by_count"] >= 20
            )
            is_blast_radius = (
                root_enriched["is_retracted"]
                or root_enriched["has_expression_of_concern"]
                or is_recent_arxiv_preprint
                or (
                    root_enriched["reference_count"] < 15
                    and root_enriched["cited_by_count"] >= 10
                )
            )
            if force_strategy in {"blast_radius", "dependency_hybrid"}:
                strategy = force_strategy
            else:
                strategy = "blast_radius" if is_blast_radius else "dependency_hybrid"

            nodes: dict[str, CrawledNode] = {
                root_id: self._to_crawled_node(root_enriched, hop=0, role="root")
            }
            edge_map: dict[tuple[str, str], CrawledEdge] = {}

            def _add_edge(
                src: str, dst: str, citing_id: str, cited_id: str, direction: str
            ) -> None:
                if src == dst or len(edge_map) >= max_edges:
                    return
                key = (src, dst)
                if key in edge_map:
                    return
                edge_map[key] = CrawledEdge(
                    id=f"e-{len(edge_map) + 1}",
                    source=src,
                    target=dst,
                    citing_id=citing_id,
                    cited_id=cited_id,
                    direction=direction,
                )

            if strategy == "blast_radius":
                # Downstream Blast Radius across Hops 1 -> 2 -> 3
                frontier = [root_id]
                per_hop_branching = {1: 9, 2: 4, 3: 3}
                per_hop_expand = {1: 5, 2: 5}

                for hop in range(1, max_hops + 1):
                    if not frontier or len(nodes) >= max_nodes or time.perf_counter() >= deadline:
                        break
                    branch = per_hop_branching.get(hop, 3)
                    probe_ret = hop == 1
                    citing_tasks = [
                        self.fetch_citing_works(
                            nid, client, limit=branch, include_retracted_probe=probe_ret
                        )
                        for nid in frontier
                    ]
                    results = await asyncio.gather(*citing_tasks)

                    next_candidates: list[tuple[str, dict[str, Any]]] = []
                    all_dois: list[str] = []
                    for parent_id, (works, hits, calls_used) in zip(frontier, results):
                        cache_hits += hits
                        api_calls += calls_used
                        for w in works:
                            if w.get("doi"):
                                all_dois.append(w["doi"])
                            next_candidates.append((parent_id, w))

                    rw_map = get_retractions_batch(all_dois, self.db_path)

                    # Prioritize risky & impactful children while respecting max_nodes
                    grouped: dict[str, list[dict[str, Any]]] = {}
                    for pid, w in next_candidates:
                        grouped.setdefault(pid, []).append(w)

                    next_frontier_works: list[dict[str, Any]] = []
                    for pid in frontier:
                        ranked = self._prioritize_works(
                            grouped.get(pid, []), rw_map, limit=branch
                        )
                        for w in ranked:
                            wid = w["openalex_id"]
                            if wid in nodes:
                                if nodes[wid].hop >= nodes[pid].hop:
                                    _add_edge(pid, wid, wid, pid, "cited_by")
                                continue
                            if len(nodes) >= max_nodes:
                                break
                            enriched = self._enrich_with_retraction_watch(w, rw_map)
                            nodes[wid] = self._to_crawled_node(
                                enriched, hop=hop, role="downstream"
                            )
                            _add_edge(pid, wid, wid, pid, "cited_by")
                            next_frontier_works.append(enriched)

                    # Pick top nodes to expand at next hop (prioritize retracted + cited)
                    expand_cap = per_hop_expand.get(hop, 4)
                    ranked_next = sorted(
                        next_frontier_works,
                        key=lambda w: (
                            int(bool(w["is_retracted"])),
                            int(w["cited_by_count"] > 0),
                            w["cited_by_count"],
                        ),
                        reverse=True,
                    )
                    frontier = [w["openalex_id"] for w in ranked_next[:expand_cap]]
                    if progress_cb:
                        progress_cb(
                            f"Hop {hop}/{max_hops}: {len(nodes)} papers, {len(edge_map)} edges"
                        )

            else:
                # Dependency-Primary Hybrid Crawl (Upstream referenced_works Hops 1 -> 3)
                frontier_ids = [root_id]
                per_hop_ref_budget = {1: 14, 2: 6, 3: 4}
                per_hop_expand = {1: 5, 2: 4}

                for hop in range(1, max_hops + 1):
                    if not frontier_ids or len(nodes) >= max_nodes or time.perf_counter() >= deadline:
                        break

                    # Gather referenced_works across frontier (cap batch to 50 IDs/hop)
                    parent_to_refs: dict[str, list[str]] = {}
                    candidate_ids: list[str] = []
                    for pid in frontier_ids:
                        refs = nodes[pid].referenced_works[:35]
                        parent_to_refs[pid] = refs
                        for rid in refs:
                            if rid not in nodes and rid not in candidate_ids:
                                candidate_ids.append(rid)
                            if len(candidate_ids) >= 50:
                                break
                        if len(candidate_ids) >= 50:
                            break

                    fetched_map, hits, calls_used = await self.fetch_works_batch(
                        candidate_ids, client
                    )
                    cache_hits += hits
                    api_calls += calls_used

                    dois = [w["doi"] for w in fetched_map.values() if w.get("doi")]
                    rw_map = get_retractions_batch(dois, self.db_path)

                    next_hop_enriched: list[dict[str, Any]] = []
                    branch_limit = per_hop_ref_budget.get(hop, 4)
                    for pid in frontier_ids:
                        ref_works = [
                            fetched_map[rid]
                            for rid in parent_to_refs.get(pid, [])
                            if rid in fetched_map
                        ]
                        ranked = self._prioritize_works(ref_works, rw_map, limit=branch_limit)
                        for w in ranked:
                            wid = w["openalex_id"]
                            if wid in nodes:
                                if nodes[wid].hop >= nodes[pid].hop:
                                    _add_edge(pid, wid, pid, wid, "depends_on")
                                continue
                            if len(nodes) >= max_nodes:
                                break
                            enriched = self._enrich_with_retraction_watch(w, rw_map)
                            nodes[wid] = self._to_crawled_node(
                                enriched, hop=hop, role="upstream"
                            )
                            _add_edge(pid, wid, pid, wid, "depends_on")
                            next_hop_enriched.append(enriched)

                    # Expand retracted/high-reference nodes to trace deeper contagion
                    expand_cap = per_hop_expand.get(hop, 4)
                    ranked_next = sorted(
                        next_hop_enriched,
                        key=lambda w: (
                            int(bool(w["is_retracted"])),
                            int(w["reference_count"] > 0),
                            w["cited_by_count"],
                        ),
                        reverse=True,
                    )
                    frontier_ids = [w["openalex_id"] for w in ranked_next[:expand_cap]]
                    if progress_cb:
                        progress_cb(
                            f"Hop {hop}/{max_hops}: {len(nodes)} papers, {len(edge_map)} edges"
                        )

                # Also add cross-citation edges among already-discovered nodes for rich GNN topology
                node_ids_set = set(nodes.keys())
                for nid, node in nodes.items():
                    for rid in node.referenced_works:
                        if rid in node_ids_set and rid != nid:
                            if nodes[nid].hop <= nodes[rid].hop:
                                _add_edge(nid, rid, nid, rid, "depends_on")

        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        return CrawledGraph(
            root_id=root_id,
            mode="paper",
            crawl_strategy=strategy,
            nodes=nodes,
            edges=list(edge_map.values()),
            elapsed_ms=round(elapsed_ms, 1),
            cache_hits=cache_hits,
            api_calls=api_calls,
        )

    async def crawl_bibliography(
        self,
        queries: list[str],
        *,
        draft_title: str = "Your Draft Manuscript",
        max_hops: int = 2,
        max_nodes: int = 45,
        max_edges: int = 90,
    ) -> CrawledGraph:
        """Resolve extracted bibliography references and crawl 1–2 hops upstream."""
        t0 = time.perf_counter()
        deadline = t0 + self.timeout_sec
        cache_hits = 0
        api_calls = 0

        extracted_count = len(queries)
        capped_queries = queries[:25]

        draft_id = "DRAFT_ROOT"
        nodes: dict[str, CrawledNode] = {
            draft_id: CrawledNode(
                id=draft_id,
                doi=None,
                title=draft_title,
                short_label="Your Draft",
                authors=[],
                year=None,
                venue="Uploaded Bibliography",
                abstract=None,
                cited_by_count=0,
                reference_count=extracted_count,
                hop=0,
                role="draft",
                is_retracted=False,
                has_expression_of_concern=False,
                retraction_reason=None,
                retraction_date=None,
                retraction_severity=0.0,
                open_access=True,
                referenced_works=[],
            )
        }
        edge_map: dict[tuple[str, str], CrawledEdge] = {}

        def _add_edge(src: str, dst: str, citing_id: str, cited_id: str) -> None:
            if src == dst or len(edge_map) >= max_edges:
                return
            key = (src, dst)
            if key not in edge_map:
                edge_map[key] = CrawledEdge(
                    id=f"e-{len(edge_map) + 1}",
                    source=src,
                    target=dst,
                    citing_id=citing_id,
                    cited_id=cited_id,
                    direction="depends_on",
                )

        async with httpx.AsyncClient(headers=self.headers, follow_redirects=True) as client:
            # Resolve all extracted refs concurrently (bounded semaphore = 6)
            sem = asyncio.Semaphore(6)

            async def _resolve_one(q: str) -> tuple[Optional[dict[str, Any]], bool, int]:
                async with sem:
                    if time.perf_counter() >= deadline:
                        return None, False, 0
                    return await self.resolve_query(q, client)

            resolved_results = await asyncio.gather(*(_resolve_one(q) for q in capped_queries))
            hop1_works: list[dict[str, Any]] = []
            seen_hop1: set[str] = set()
            for work, was_hit, calls in resolved_results:
                api_calls += calls
                if was_hit:
                    cache_hits += 1
                if work and work["openalex_id"] not in seen_hop1:
                    seen_hop1.add(work["openalex_id"])
                    hop1_works.append(work)

            resolved_count = len(hop1_works)
            dois = [w["doi"] for w in hop1_works if w.get("doi")]
            rw_map = get_retractions_batch(dois, self.db_path)

            for w in hop1_works:
                if len(nodes) >= max_nodes:
                    break
                enriched = self._enrich_with_retraction_watch(w, rw_map)
                wid = enriched["openalex_id"]
                nodes[wid] = self._to_crawled_node(enriched, hop=1, role="upstream")
                _add_edge(draft_id, wid, draft_id, wid)

            # Crawl Hop 2 (+ optional Hop 3) upstream dependencies to catch hidden retractions
            frontier_ids = [w["openalex_id"] for w in hop1_works if w["openalex_id"] in nodes]
            for hop in range(2, min(max_hops, 3) + 1):
                if not frontier_ids or len(nodes) >= max_nodes or time.perf_counter() >= deadline:
                    break
                parent_to_refs: dict[str, list[str]] = {}
                candidate_ids: list[str] = []
                for pid in frontier_ids:
                    refs = nodes[pid].referenced_works[:25]
                    parent_to_refs[pid] = refs
                    for rid in refs:
                        if rid not in nodes and rid not in candidate_ids:
                            candidate_ids.append(rid)
                        if len(candidate_ids) >= 50:
                            break
                    if len(candidate_ids) >= 50:
                        break

                fetched_map, hits, calls_used = await self.fetch_works_batch(
                    candidate_ids, client
                )
                cache_hits += hits
                api_calls += calls_used

                up_dois = [w["doi"] for w in fetched_map.values() if w.get("doi")]
                up_rw = get_retractions_batch(up_dois, self.db_path)

                next_frontier: list[str] = []
                for pid in frontier_ids:
                    ref_works = [
                        fetched_map[rid]
                        for rid in parent_to_refs.get(pid, [])
                        if rid in fetched_map
                    ]
                    ranked = self._prioritize_works(ref_works, up_rw, limit=4)
                    for w in ranked:
                        wid = w["openalex_id"]
                        if wid in nodes:
                            if nodes[wid].hop >= nodes[pid].hop:
                                _add_edge(pid, wid, pid, wid)
                            continue
                        if len(nodes) >= max_nodes:
                            break
                        enriched = self._enrich_with_retraction_watch(w, up_rw)
                        nodes[wid] = self._to_crawled_node(enriched, hop=hop, role="upstream")
                        _add_edge(pid, wid, pid, wid)
                        next_frontier.append(wid)

                frontier_ids = next_frontier[:6]

        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        return CrawledGraph(
            root_id=draft_id,
            mode="bibliography",
            crawl_strategy="bibliography",
            nodes=nodes,
            edges=list(edge_map.values()),
            elapsed_ms=round(elapsed_ms, 1),
            cache_hits=cache_hits,
            api_calls=api_calls,
            resolved_refs=resolved_count,
            extracted_refs=extracted_count,
        )
