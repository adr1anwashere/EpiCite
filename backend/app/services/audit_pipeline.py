"""End-to-end 4-stage audit orchestrator, SQLite audit serialization, and showcase loader."""

from __future__ import annotations

import asyncio
import json
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Awaitable, Callable, Optional

from app.config import get_settings
from app.db.database import get_audit_row, get_connection, init_db, save_audit
from app.schemas import (
    AuditResponse,
    AuditStats,
    ForensicBrief,
    GraphPayload,
    SSEStageEvent,
    ShowcaseSummary,
    tier_label_of,
    tier_of,
)
from app.services.forensic_brief import generate_forensic_brief
from app.services.gnn_service import get_gnn_service
from app.services.openalex import CrawledGraph, OpenAlexCrawler
from app.services.reference_parser import extract_references_from_upload
from app.services.stance_scorer import StanceScorer


_stance_singleton: Optional[StanceScorer] = None


def get_stance_scorer() -> StanceScorer:
    global _stance_singleton
    if _stance_singleton is None:
        _stance_singleton = StanceScorer(device="cpu", batch_size=16, max_length=256)
    return _stance_singleton


ProgressEmitter = Callable[[SSEStageEvent], Awaitable[None]]


def _assemble_audit_response(
    *,
    audit_id: str,
    crawled: CrawledGraph,
    graph: GraphPayload,
    brief: ForensicBrief,
    cached: bool = False,
    is_showcase: bool = False,
    showcase_slug: Optional[str] = None,
    created_at: Optional[str] = None,
) -> AuditResponse:
    root_node = next(
        (n for n in graph.nodes if n.id == crawled.root_id),
        graph.nodes[0],
    )
    max_hop_seen = max((n.hop for n in graph.nodes), default=0)
    retracted_count = sum(1 for n in graph.nodes if n.is_retracted)
    contradicting_count = sum(
        1 for e in graph.edges if e.stance_label == "contradicts" or e.p_contradict >= 0.42
    )
    score = root_node.integrity_score
    tier = tier_of(score)

    return AuditResponse(
        audit_id=audit_id,
        mode=crawled.mode,  # type: ignore[arg-type]
        root_node_id=root_node.id,
        root_title=root_node.title,
        root_doi=root_node.doi,
        integrity_score=score,
        tier=tier,
        risk_tier_label=tier_label_of(score),
        cached=cached,
        is_showcase=is_showcase,
        showcase_slug=showcase_slug,
        stats=AuditStats(
            node_count=len(graph.nodes),
            edge_count=len(graph.edges),
            max_hops=max_hop_seen,
            retracted_ancestors=retracted_count,
            contradicting_edges=contradicting_count,
            resolved_refs=crawled.resolved_refs,
            extracted_refs=crawled.extracted_refs,
        ),
        graph=graph,
        brief=brief,
        created_at=created_at or datetime.now(timezone.utc).isoformat(),
    )


def _persist_audit_response(audit: AuditResponse, db_path: Optional[Path] = None) -> None:
    # Store full AuditResponse JSON in graph_json? Keep clean separation:
    # graph_json holds GraphPayload + stats + root_node_id, brief_json holds ForensicBrief
    graph_envelope = {
        "root_node_id": audit.root_node_id,
        "stats": audit.stats.model_dump(),
        "graph": audit.graph.model_dump(),
    }
    save_audit(
        audit_id=audit.audit_id,
        mode=audit.mode,
        root_title=audit.root_title,
        root_doi=audit.root_doi,
        integrity_score=audit.integrity_score,
        risk_tier=audit.tier,
        graph_json=json.dumps(graph_envelope, ensure_ascii=False),
        brief_json=audit.brief.model_dump_json(),
        is_showcase=audit.is_showcase,
        showcase_slug=audit.showcase_slug,
        created_at=audit.created_at,
        db_path=db_path,
    )


def load_audit_by_id(
    audit_id: str, db_path: Optional[Path] = None
) -> Optional[AuditResponse]:
    row = get_audit_row(audit_id, db_path=db_path)
    if not row:
        return None
    envelope = json.loads(row["graph_json"])
    brief = ForensicBrief.model_validate_json(row["brief_json"])
    graph = GraphPayload.model_validate(envelope["graph"])
    stats = AuditStats.model_validate(envelope["stats"])
    score = float(row["integrity_score"])
    tier = tier_of(score)
    return AuditResponse(
        audit_id=row["audit_id"],
        mode=row["mode"],
        root_node_id=envelope["root_node_id"],
        root_title=row["root_title"],
        root_doi=row["root_doi"],
        integrity_score=score,
        tier=tier,
        risk_tier_label=tier_label_of(score),
        cached=True,
        is_showcase=bool(row["is_showcase"]),
        showcase_slug=row["showcase_slug"],
        stats=stats,
        graph=graph,
        brief=brief,
        created_at=row["created_at"],
    )


async def _run_scoring_stages(
    crawled: CrawledGraph,
    *,
    audit_id: Optional[str] = None,
    is_showcase: bool = False,
    showcase_slug: Optional[str] = None,
    emit: Optional[ProgressEmitter] = None,
) -> AuditResponse:
    """Shared Stages 2–4 (PyTorch NLI -> EpiGNN -> Gemini Brief -> SQLite save)."""
    scorer = get_stance_scorer()
    gnn = get_gnn_service()

    # Stage 2: PyTorch NLI stance scoring (run in worker thread so event loop stays responsive)
    if emit:
        await emit(
            SSEStageEvent(
                stage="nli_scoring",
                step=2,
                message="Scoring citation stance with PyTorch NLI",
                detail=f"Analyzing {len(crawled.edges)} citation edges across {len(crawled.nodes)} papers",
            )
        )
    root_doi = crawled.nodes[crawled.root_id].doi if crawled.root_id in crawled.nodes else None
    stances = await asyncio.to_thread(
        scorer.score_edges, crawled.nodes, crawled.edges, root_doi=root_doi
    )
    abstract_edges = sum(1 for st in stances.values() if st.stance_source != "metadata_fallback")

    # Stage 3: Pure-PyTorch EpiGNN 3-layer contagion propagation
    if emit:
        await emit(
            SSEStageEvent(
                stage="gnn_propagation",
                step=3,
                message="Propagating contagion via EpiGNN",
                detail=f"Scored {abstract_edges}/{len(crawled.edges)} edges with NLI; running 3-layer GAT",
            )
        )
    graph = await asyncio.to_thread(
        gnn.score_crawled_graph, crawled.nodes, crawled.edges, stances
    )
    root_node = next((n for n in graph.nodes if n.id == crawled.root_id), graph.nodes[0])

    # Stage 4: Grounded Gemini Forensic Brief (or deterministic fallback)
    if emit:
        await emit(
            SSEStageEvent(
                stage="forensic_brief",
                step=4,
                message="Writing grounded Forensic Brief",
                detail=f"Root integrity {root_node.integrity_score:.0f}/100 ({tier_label_of(root_node.integrity_score)})",
            )
        )
    brief = await asyncio.to_thread(
        generate_forensic_brief, root_node, graph, mode=crawled.mode
    )

    aid = audit_id or f"aud-{uuid.uuid4().hex[:10]}"
    response = _assemble_audit_response(
        audit_id=aid,
        crawled=crawled,
        graph=graph,
        brief=brief,
        cached=(crawled.api_calls == 0),
        is_showcase=is_showcase,
        showcase_slug=showcase_slug,
    )
    _persist_audit_response(response)

    if emit:
        await emit(
            SSEStageEvent(
                stage="complete",
                step=4,
                message="Audit complete",
                detail=f"{len(graph.nodes)} papers analyzed",
                audit=response,
            )
        )
    return response


async def run_paper_audit(
    query: str,
    *,
    max_hops: int = 3,
    max_nodes: int = 45,
    force_strategy: Optional[str] = None,
    audit_id: Optional[str] = None,
    is_showcase: bool = False,
    showcase_slug: Optional[str] = None,
    emit: Optional[ProgressEmitter] = None,
) -> AuditResponse:
    """Run full 4-stage audit for a DOI, arXiv ID, or paper title."""
    settings = get_settings()
    if emit:
        await emit(
            SSEStageEvent(
                stage="crawling",
                step=1,
                message="Crawling citation tree (OpenAlex + Retraction Watch)",
                detail=f"Resolving '{query[:80]}'",
            )
        )
    crawler = OpenAlexCrawler()
    crawled = await crawler.crawl_paper(
        query,
        max_hops=min(max_hops, settings.max_hops),
        max_nodes=min(max_nodes, settings.max_nodes),
        max_edges=settings.max_edges,
        force_strategy=force_strategy,
    )
    return await _run_scoring_stages(
        crawled,
        audit_id=audit_id,
        is_showcase=is_showcase,
        showcase_slug=showcase_slug,
        emit=emit,
    )


async def run_bibliography_audit(
    content: bytes,
    filename: str,
    *,
    max_hops: int = 2,
    max_nodes: int = 45,
    emit: Optional[ProgressEmitter] = None,
) -> AuditResponse:
    """Extract references from uploaded .pdf or .bib and run full Bibliography Risk Audit."""
    settings = get_settings()
    if len(content) > settings.max_upload_bytes:
        raise ValueError("Uploaded file exceeds the 10 MB size limit.")

    extracted = extract_references_from_upload(content, filename)
    if not extracted.lookup_queries:
        raise ValueError(
            extracted.warnings[0]
            if extracted.warnings
            else "No valid references could be extracted from the uploaded file."
        )

    if emit:
        await emit(
            SSEStageEvent(
                stage="crawling",
                step=1,
                message="Resolving bibliography & crawling upstream ancestors",
                detail=f"Extracted {extracted.extracted_count} references from {filename}",
            )
        )

    crawler = OpenAlexCrawler()
    crawled = await crawler.crawl_bibliography(
        extracted.lookup_queries,
        draft_title=f"Bibliography Audit · {filename}",
        max_hops=min(max_hops, 3),
        max_nodes=min(max_nodes, settings.max_nodes),
        max_edges=settings.max_edges,
    )
    if len(crawled.nodes) <= 1:
        raise ValueError(
            f"Extracted {extracted.extracted_count} references, but none could be resolved in OpenAlex."
        )

    return await _run_scoring_stages(crawled, emit=emit)


# ─── Pre-Seeded Showcase Loader ──────────────────────────────────────────


SHOWCASE_DISPLAY_META: dict[str, dict[str, str]] = {
    "lesne-2006": {
        "title": "Lesné et al. 2006 · Aβ*56",
        "subtitle": "Alzheimer's amyloid-beta oligomer study · Retracted 2024",
        "status_label": "Retracted 2024",
    },
    "lk-99-2023": {
        "title": "LK-99 Superconductor · 2023",
        "subtitle": "Room-temperature claim challenged by failed replications",
        "status_label": "Failed Replications",
    },
    "wakefield-1998": {
        "title": "Wakefield et al. 1998 · Lancet",
        "subtitle": "Retracted MMR study with long-tail citation persistence",
        "status_label": "Retracted 2010",
    },
    "attention-2017": {
        "title": "Attention Is All You Need · 2017",
        "subtitle": "Vaswani et al. Transformer landmark · Healthy control",
        "status_label": "Healthy Control",
    },
}

SHOWCASE_ORDER = ["lesne-2006", "lk-99-2023", "wakefield-1998", "attention-2017"]


def load_showcases_into_db(db_path: Optional[Path] = None) -> int:
    """Auto-load bundled showcases.json into SQLite audits table on startup."""
    settings = get_settings()
    seed_file = Path(settings.seed_data_dir) / "showcases.json"
    if not seed_file.exists():
        return 0
    init_db(db_path)
    items = json.loads(seed_file.read_text(encoding="utf-8"))
    loaded = 0
    for item in items:
        audit = AuditResponse.model_validate(item)
        _persist_audit_response(audit, db_path=db_path)
        loaded += 1
    return loaded


def list_showcases(db_path: Optional[Path] = None) -> list[ShowcaseSummary]:
    """Return the 4 ordered showcase summary cards directly from SQLite (<50ms)."""
    init_db(db_path)
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM audits WHERE is_showcase = 1"
        ).fetchall()

    by_slug: dict[str, ShowcaseSummary] = {}
    for row in rows:
        slug = row["showcase_slug"] or row["audit_id"]
        envelope = json.loads(row["graph_json"])
        stats = envelope.get("stats") or {}
        nodes = (envelope.get("graph") or {}).get("nodes") or []
        root_node = next(
            (n for n in nodes if n.get("id") == envelope.get("root_node_id")),
            nodes[0] if nodes else {},
        )
        score = float(row["integrity_score"])
        tier = tier_of(score)
        meta = SHOWCASE_DISPLAY_META.get(slug, {})
        by_slug[slug] = ShowcaseSummary(
            audit_id=row["audit_id"],
            slug=slug,
            title=meta.get("title") or row["root_title"],
            subtitle=meta.get("subtitle") or (row["root_doi"] or ""),
            year=root_node.get("year"),
            status_label=meta.get("status_label") or tier_label_of(score),
            integrity_score=score,
            tier=tier,
            risk_tier_label=tier_label_of(score),
            node_count=int(stats.get("node_count") or len(nodes)),
            retracted_ancestors=int(stats.get("retracted_ancestors") or 0),
            contradicting_edges=int(stats.get("contradicting_edges") or 0),
        )

    ordered: list[ShowcaseSummary] = []
    for slug in SHOWCASE_ORDER:
        if slug in by_slug:
            ordered.append(by_slug[slug])
    for slug, summary in by_slug.items():
        if slug not in SHOWCASE_ORDER:
            ordered.append(summary)
    return ordered
