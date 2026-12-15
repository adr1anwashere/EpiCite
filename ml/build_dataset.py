"""Build a real scientific citation-subgraph dataset from OpenAlex + Retraction Watch.

Harvests ~240 real citation subgraphs (120 anchored on real retracted papers verified
against Retraction Watch + 120 matched non-retracted control papers), enriches every
edge with Stage 1 PyTorch NLI (`DeBERTa-v3-xsmall`), and saves tensors to `ml/data/dataset.pt`.

Usage:
    PYTHONPATH=backend:. .venv/bin/python ml/build_dataset.py --per-class 120
"""

from __future__ import annotations

import argparse
import asyncio
import random
import time
from pathlib import Path
from typing import Any

import httpx
import torch

from app.config import REPO_ROOT, get_settings
from app.db.database import (
    get_retractions_batch,
    init_db,
    normalize_doi,
    normalize_openalex_id,
)
from app.services.openalex import (
    OPENALEX_BASE,
    OPENALEX_SELECT,
    CrawledEdge,
    CrawledNode,
    OpenAlexCrawler,
    make_short_label,
    parse_openalex_work,
)
from app.services.stance_scorer import StanceScorer


async def _fetch_anchor_pool(
    crawler: OpenAlexCrawler,
    client: httpx.AsyncClient,
    *,
    is_retracted: bool,
    target_count: int,
) -> list[dict[str, Any]]:
    """Fetch a diverse pool of real OpenAlex works (retracted or healthy controls)."""
    works: list[dict[str, Any]] = []
    seen: set[str] = set()
    page = 1
    max_pages = 6

    if is_retracted:
        filt = "is_retracted:true,cited_by_count:>3,referenced_works_count:>3,publication_year:2005-2024"
    else:
        filt = "is_retracted:false,cited_by_count:>10,cited_by_count:<600,referenced_works_count:>5,has_abstract:true,publication_year:2005-2024"

    while len(works) < target_count and page <= max_pages:
        data = await crawler._get_json(
            client,
            f"{OPENALEX_BASE}/works",
            crawler._params(
                {
                    "filter": filt,
                    "sort": "cited_by_count:desc" if page == 1 else "publication_year:desc",
                    "per-page": 100,
                    "page": page,
                    "select": OPENALEX_SELECT,
                }
            ),
            timeout=15.0,
        )
        results = (data or {}).get("results") or []
        if not results:
            break
        for raw in results:
            w = parse_openalex_work(raw)
            wid = w["openalex_id"]
            if wid not in seen and w["referenced_works"]:
                seen.add(wid)
                works.append(w)
        page += 1

    return works[:target_count]


def _work_to_crawled_node(
    work: dict[str, Any],
    rw_map: dict[str, dict[str, Any]],
    *,
    hop: int,
    role: str,
) -> CrawledNode:
    doi = normalize_doi(work.get("doi"))
    rw = rw_map.get(doi) if doi else None
    is_ret = bool(work.get("is_retracted", False))
    has_eoc = False
    reason = None
    ret_date = None
    severity = 0.0

    if rw:
        nature = (rw.get("retraction_nature") or "").lower()
        reason = rw.get("reason")
        ret_date = rw.get("retraction_date")
        severity = float(rw.get("severity") or 0.6)
        if "expression of concern" in nature:
            has_eoc = True
        else:
            is_ret = True
    elif is_ret:
        reason = "Retracted in OpenAlex metadata"
        severity = 0.7

    return CrawledNode(
        id=work["openalex_id"],
        doi=doi,
        title=work.get("title") or "Untitled work",
        short_label=make_short_label(
            work.get("authors") or [], work.get("year"), work.get("title") or "Paper"
        ),
        authors=work.get("authors") or [],
        year=work.get("year"),
        venue=work.get("venue"),
        abstract=work.get("abstract"),
        cited_by_count=int(work.get("cited_by_count") or 0),
        reference_count=int(work.get("reference_count") or 0),
        hop=hop,
        role=role,
        is_retracted=is_ret,
        has_expression_of_concern=has_eoc,
        retraction_reason=reason,
        retraction_date=ret_date,
        retraction_severity=severity,
        open_access=bool(work.get("open_access", False)),
        referenced_works=work.get("referenced_works") or [],
    )


async def build_dataset(
    *,
    per_class: int = 100,
    max_refs_per_anchor: int = 10,
    max_citing_per_anchor: int = 5,
    output_path: Path,
    seed: int = 42,
) -> dict[str, Any]:
    """Harvest real OpenAlex + Retraction Watch subgraphs and score edges with PyTorch NLI."""
    t0 = time.perf_counter()
    init_db()
    crawler = OpenAlexCrawler()
    rng = random.Random(seed)

    print(f"[Dataset] Fetching {per_class} retracted + {per_class} healthy control anchors from OpenAlex...")
    async with httpx.AsyncClient(headers=crawler.headers, follow_redirects=True) as client:
        ret_pool, ctrl_pool = await asyncio.gather(
            _fetch_anchor_pool(crawler, client, is_retracted=True, target_count=per_class + 20),
            _fetch_anchor_pool(crawler, client, is_retracted=False, target_count=per_class + 30),
        )

        # Ensure controls do NOT appear in Retraction Watch
        ctrl_dois = [w["doi"] for w in ctrl_pool if w.get("doi")]
        ctrl_rw = get_retractions_batch(ctrl_dois)
        clean_controls = [
            w
            for w in ctrl_pool
            if not w["is_retracted"] and (not w.get("doi") or w["doi"] not in ctrl_rw)
        ][:per_class]
        retracted_anchors = ret_pool[:per_class]

        anchors = [(w, 1) for w in retracted_anchors] + [(w, 0) for w in clean_controls]
        rng.shuffle(anchors)
        print(
            f"[Dataset] Selected {len(retracted_anchors)} retracted + "
            f"{len(clean_controls)} healthy anchors ({len(anchors)} total)."
        )

        # 1. Batch-fetch Hop-1 referenced works across all anchors
        all_ref_ids: list[str] = []
        for w, _ in anchors:
            for rid in (w.get("referenced_works") or [])[:max_refs_per_anchor]:
                all_ref_ids.append(normalize_openalex_id(rid))

        print(f"[Dataset] Batch-fetching {len(set(all_ref_ids))} unique upstream reference works...")
        ref_map, hits, calls = await crawler.fetch_works_batch(all_ref_ids, client)
        print(f"[Dataset] Upstream batch done: {len(ref_map)} works (cache_hits={hits}, api_calls={calls}).")

        # 2. Fetch Hop-1 citing papers concurrently (semaphore=8) for contradiction/blast signals
        sem = asyncio.Semaphore(8)

        async def _get_citing(wid: str) -> tuple[str, list[dict[str, Any]]]:
            async with sem:
                works, _, _ = await crawler.fetch_citing_works(
                    wid, client, limit=max_citing_per_anchor, include_retracted_probe=False
                )
                return wid, works

        print(f"[Dataset] Fetching citing neighborhoods for {len(anchors)} anchors...")
        citing_pairs = await asyncio.gather(*(_get_citing(w["openalex_id"]) for w, _ in anchors))
        citing_by_anchor = dict(citing_pairs)

        # 3. Fetch Hop-2 upstream references (sampled 3 per Hop-1 ref) for real 2-hop depth
        hop2_ids: list[str] = []
        for w in ref_map.values():
            for rid in (w.get("referenced_works") or [])[:3]:
                nid = normalize_openalex_id(rid)
                if nid not in ref_map:
                    hop2_ids.append(nid)
        # Cap total Hop-2 fetches to keep build time fast (~600 unique works = ~24 batch calls)
        hop2_ids = list(dict.fromkeys(hop2_ids))[:600]
        print(f"[Dataset] Batch-fetching {len(hop2_ids)} Hop-2 ancestor works...")
        hop2_map, _, _ = await crawler.fetch_works_batch(hop2_ids, client)
        all_works_map = {**ref_map, **hop2_map}

    # Lookup Retraction Watch across every discovered DOI in one fast SQLite batch
    all_dois: list[str] = []
    for w, _ in anchors:
        if w.get("doi"):
            all_dois.append(w["doi"])
    for w in all_works_map.values():
        if w.get("doi"):
            all_dois.append(w["doi"])
    for c_list in citing_by_anchor.values():
        for w in c_list:
            if w.get("doi"):
                all_dois.append(w["doi"])
    rw_map = get_retractions_batch(all_dois)
    print(f"[Dataset] Retraction Watch matches across corpus: {len(rw_map)} unique DOIs.")

    # Assemble structured subgraphs
    raw_graphs: list[dict[str, Any]] = []
    for anchor_work, label in anchors:
        root_id = anchor_work["openalex_id"]
        nodes_by_id: dict[str, CrawledNode] = {
            root_id: _work_to_crawled_node(anchor_work, rw_map, hop=0, role="root")
        }
        edges: list[CrawledEdge] = []
        seen_edges: set[tuple[str, str]] = set()

        def _add_edge(src: str, dst: str, citing_id: str, cited_id: str, direction: str) -> None:
            if src == dst or (citing_id, cited_id) in seen_edges:
                return
            seen_edges.add((citing_id, cited_id))
            edges.append(
                CrawledEdge(
                    id=f"e-{len(edges) + 1}",
                    source=src,
                    target=dst,
                    citing_id=citing_id,
                    cited_id=cited_id,
                    direction=direction,
                )
            )

        # Hop-1 upstream dependencies
        hop1_ref_ids: list[str] = []
        for rid in (anchor_work.get("referenced_works") or [])[:max_refs_per_anchor]:
            nid = normalize_openalex_id(rid)
            w = all_works_map.get(nid)
            if w and nid not in nodes_by_id:
                nodes_by_id[nid] = _work_to_crawled_node(w, rw_map, hop=1, role="upstream")
                _add_edge(root_id, nid, root_id, nid, "depends_on")
                hop1_ref_ids.append(nid)

        # Hop-1 downstream citing papers
        for cw in citing_by_anchor.get(root_id, [])[:max_citing_per_anchor]:
            cid = cw["openalex_id"]
            if cid not in nodes_by_id:
                nodes_by_id[cid] = _work_to_crawled_node(cw, rw_map, hop=1, role="downstream")
            _add_edge(root_id, cid, cid, root_id, "cited_by")

        # Hop-2 upstream ancestors (creates multi-hop contagion chains)
        for h1_id in hop1_ref_ids[:5]:
            h1_refs = nodes_by_id[h1_id].referenced_works[:3]
            for r2 in h1_refs:
                nid2 = normalize_openalex_id(r2)
                w2 = all_works_map.get(nid2)
                if w2 and nid2 not in nodes_by_id and len(nodes_by_id) < 28:
                    nodes_by_id[nid2] = _work_to_crawled_node(w2, rw_map, hop=2, role="upstream")
                    _add_edge(h1_id, nid2, h1_id, nid2, "depends_on")

        # Keep subgraphs with meaningful connectivity (>= 4 nodes & >= 3 edges)
        if len(nodes_by_id) >= 4 and len(edges) >= 3:
            raw_graphs.append(
                {
                    "root_id": root_id,
                    "label": label,
                    "nodes_by_id": nodes_by_id,
                    "edges": edges,
                }
            )

    print(
        f"[Dataset] Built {len(raw_graphs)} valid citation subgraphs. "
        f"Running Stage 1 PyTorch NLI edge scoring..."
    )
    scorer = StanceScorer(device="auto", batch_size=32, max_length=256)
    scorer.load()
    print(f"[Dataset] StanceScorer running on device: {scorer.device}")

    processed_graphs: list[dict[str, Any]] = []
    total_edges_scored = 0
    nli_abstract_edges = 0

    for idx, g in enumerate(raw_graphs):
        stances = scorer.score_edges(g["nodes_by_id"], g["edges"])
        node_dicts = []
        for n in g["nodes_by_id"].values():
            node_dicts.append(
                {
                    "id": n.id,
                    "doi": n.doi,
                    "title": n.title,
                    "short_label": n.short_label,
                    "year": n.year,
                    "cited_by_count": n.cited_by_count,
                    "reference_count": n.reference_count,
                    "hop": n.hop,
                    "role": n.role,
                    "is_retracted": n.is_retracted,
                    "has_expression_of_concern": n.has_expression_of_concern,
                    "retraction_severity": n.retraction_severity,
                    "open_access": n.open_access,
                }
            )
        edge_dicts = []
        for e in g["edges"]:
            st = stances[e.id]
            total_edges_scored += 1
            if st.stance_source != "metadata_fallback":
                nli_abstract_edges += 1
            edge_dicts.append(
                {
                    "id": e.id,
                    "source": e.source,
                    "target": e.target,
                    "citing_id": e.citing_id,
                    "cited_id": e.cited_id,
                    "direction": e.direction,
                    "p_support": st.p_support,
                    "p_contradict": st.p_contradict,
                    "p_neutral": st.p_neutral,
                    "stance_label": st.stance_label,
                    "stance_source": st.stance_source,
                }
            )

        processed_graphs.append(
            {
                "root_id": g["root_id"],
                "label": int(g["label"]),
                "nodes": node_dicts,
                "edges": edge_dicts,
            }
        )
        if (idx + 1) % 40 == 0 or (idx + 1) == len(raw_graphs):
            print(f"  [NLI] Scored {idx + 1}/{len(raw_graphs)} graphs ({total_edges_scored} edges)...")

    output_path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "graphs": processed_graphs,
        "meta": {
            "num_graphs": len(processed_graphs),
            "num_retracted_graphs": sum(g["label"] for g in processed_graphs),
            "num_control_graphs": sum(1 - g["label"] for g in processed_graphs),
            "total_edges": total_edges_scored,
            "nli_abstract_edges": nli_abstract_edges,
            "sources": [
                "OpenAlex Citation Graph API (live multi-hop works & abstracts)",
                "Crossref Labs Retraction Watch Open Dataset (64,752 indexed DOIs)",
                f"PyTorch NLI Edge Stance ({get_settings().nli_model_name})",
            ],
        },
    }
    torch.save(payload, output_path)
    elapsed = time.perf_counter() - t0
    print(
        f"[Dataset] Saved {len(processed_graphs)} graphs "
        f"({payload['meta']['num_retracted_graphs']} retracted, "
        f"{payload['meta']['num_control_graphs']} healthy, "
        f"{total_edges_scored} edges) to {output_path} in {elapsed:.1f}s."
    )
    return payload["meta"]


def main() -> None:
    parser = argparse.ArgumentParser(description="Build real EpiGNN citation subgraph dataset.")
    parser.add_argument("--per-class", type=int, default=100, help="Anchors per class")
    parser.add_argument(
        "--output",
        type=Path,
        default=REPO_ROOT / "ml" / "data" / "dataset.pt",
        help="Output .pt path",
    )
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    asyncio.run(build_dataset(per_class=args.per_class, output_path=args.output, seed=args.seed))


if __name__ == "__main__":
    main()
