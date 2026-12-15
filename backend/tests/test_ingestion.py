"""Phase 1 verification suite: SQLite Retraction Watch index, OpenAlex crawler, PDF/BibTeX parser."""

from __future__ import annotations

import io
import time
from pathlib import Path

import pytest

from app.config import BACKEND_ROOT
from app.db.database import (
    get_retraction_by_doi,
    get_retraction_count,
    init_db,
    normalize_doi,
    normalize_openalex_id,
)
from app.services.openalex import OpenAlexCrawler, make_short_label, reconstruct_abstract
from app.services.reference_parser import (
    extract_references_from_upload,
    parse_bibtex_bytes,
    parse_pdf_bytes,
)
from scripts.index_retraction_watch import compute_retraction_severity


# ─── Helper: Build a real, minimal valid PDF in memory ──────────────────


def _make_minimal_pdf(lines: list[str]) -> bytes:
    """Create a real single-page PDF containing `lines` readable by pypdf."""

    def _pdf_escape(s: str) -> str:
        return s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

    stream_cmds = ["BT", "/F1 11 Tf", "50 750 Td", "14 TL"]
    for idx, line in enumerate(lines):
        if idx == 0:
            stream_cmds.append(f"({_pdf_escape(line)}) Tj")
        else:
            stream_cmds.append(f"T* ({_pdf_escape(line)}) Tj")
    stream_cmds.append("ET")
    stream_bytes = "\n".join(stream_cmds).encode("latin-1", errors="replace")

    objects = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        (
            b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n"
        ),
        b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
        (
            f"5 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii")
            + stream_bytes
            + b"\nendstream\nendobj\n"
        ),
    ]

    buf = io.BytesIO()
    buf.write(b"%PDF-1.4\n")
    offsets: list[int] = [0]
    for obj in objects:
        offsets.append(buf.tell())
        buf.write(obj)
    xref_pos = buf.tell()
    buf.write(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
    buf.write(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        buf.write(f"{off:010d} 00000 n \n".encode("ascii"))
    buf.write(
        (
            f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n"
            f"startxref\n{xref_pos}\n%%EOF\n"
        ).encode("ascii")
    )
    return buf.getvalue()


# ─── Unit Tests (Fast, Offline) ─────────────────────────────────────────


def test_normalize_doi_and_openalex_id() -> None:
    assert normalize_doi("https://doi.org/10.1038/NATURE04533.") == "10.1038/nature04533"
    assert normalize_doi("https://doi.org/10.1038/nature04533)") == "10.1038/nature04533"
    assert normalize_doi("doi: 10.1016/S0140-6736(97)11096-0") == "10.1016/s0140-6736(97)11096-0"
    assert normalize_doi("Unavailable") is None
    assert normalize_openalex_id("https://openalex.org/w2100837269") == "W2100837269"


def test_reconstruct_abstract_and_short_label() -> None:
    inv = {"Amyloid": [0], "oligomers": [1], "impair": [2], "memory.": [3]}
    assert reconstruct_abstract(inv) == "Amyloid oligomers impair memory."
    assert reconstruct_abstract(None) is None
    assert make_short_label(["Sylvain Lesné", "Karen H. Ashe"], 2006, "Test") == "Lesné 2006"
    assert make_short_label(["Vaswani, Ashish"], 2017, "Attention") == "Vaswani 2017"


def test_retraction_severity_taxonomy() -> None:
    assert compute_retraction_severity("Falsification/Fabrication of Image", "Retraction") == 1.0
    assert compute_retraction_severity("Compromised Peer Review; Paper Mill", "Retraction") == 0.9
    assert compute_retraction_severity("Plagiarism of Article", "Retraction") == 0.65
    assert compute_retraction_severity("Error in Data; Honest Error", "Retraction") == 0.5
    assert compute_retraction_severity("Duplicate Publication through Error by Journal", "Retraction") == 0.25
    # Expression of concern is scaled below full retraction
    eoc = compute_retraction_severity("Falsification/Fabrication of Image", "Expression of concern")
    assert 0.5 <= eoc < 1.0


def test_parse_sample_bibliography_bib() -> None:
    bib_path = BACKEND_ROOT / "seed_data" / "sample_bibliography.bib"
    assert bib_path.exists()
    result = extract_references_from_upload(bib_path.read_bytes(), bib_path.name)
    assert result.file_type == "bib"
    assert result.extracted_count == 8
    dois = {r.doi for r in result.references if r.doi}
    arxivs = {r.arxiv_id for r in result.references if r.arxiv_id}
    assert "10.1038/nature04533" in dois
    assert "10.1016/s0140-6736(97)11096-0" in dois
    assert "2307.12008" in arxivs


def test_parse_pdf_wrapped_dois_and_arxiv() -> None:
    pdf_bytes = _make_minimal_pdf(
        [
            "A Study of Scientific Citations",
            "Introduction text here.",
            "References",
            "[1] Lesne et al. (2006). Nature. doi:10.1038/",
            "nature04533",
            "[2] Lee et al. (2023). arXiv:2307.12008v1",
            "[3] Vaswani et al. (2017). https://doi.org/10.48550/arXiv.1706.03762",
        ]
    )
    result = parse_pdf_bytes(pdf_bytes, "draft.pdf")
    assert result.file_type == "pdf"
    dois = {r.doi for r in result.references if r.doi}
    arxivs = {r.arxiv_id for r in result.references if r.arxiv_id}
    assert "10.1038/nature04533" in dois
    assert "10.48550/arxiv.1706.03762" in dois
    assert "2307.12008" in arxivs


def test_parse_pdf_numbered_title_fallback() -> None:
    pdf_bytes = _make_minimal_pdf(
        [
            "Draft Manuscript Without DOIs",
            "References",
            '[1] Vaswani, A. (2017). "Attention Is All You Need." NeurIPS.',
            '[2] He, K. (2016). "Deep Residual Learning for Image Recognition." CVPR.',
        ]
    )
    result = parse_pdf_bytes(pdf_bytes, "no_dois.pdf")
    assert result.extracted_count == 2
    assert all(r.source_tier == "pdf_title" for r in result.references)
    assert "Attention Is All You Need" in result.lookup_queries[0]


def test_reject_unsupported_extension() -> None:
    with pytest.raises(ValueError, match="Unsupported file type"):
        extract_references_from_upload(b"hello", "notes.txt")


def test_malformed_bibtex_falls_back_to_doi_regex() -> None:
    messy = b"@article{broken, doi = 10.1038/nature04533"
    res = parse_bibtex_bytes(messy, "broken.bib")
    assert res.extracted_count == 1
    assert res.references[0].doi == "10.1038/nature04533"


# ─── Live Checkpoint 1 Integration Tests ────────────────────────────────


def test_retraction_watch_index_fast_lookup() -> None:
    init_db()
    total = get_retraction_count()
    assert total > 30_000, f"Expected >30k indexed Retraction Watch DOIs, got {total}"

    t0 = time.perf_counter()
    lesne = get_retraction_by_doi("10.1038/nature04533")
    wakefield = get_retraction_by_doi("10.1016/S0140-6736(97)11096-0")
    elapsed_ms = (time.perf_counter() - t0) * 1000.0

    assert elapsed_ms < 20.0, f"Lookup too slow: {elapsed_ms:.2f}ms"
    assert lesne is not None and lesne["reason"]
    assert lesne["severity"] >= 0.65
    assert wakefield is not None and wakefield["reason"]
    assert wakefield["severity"] >= 0.65


@pytest.mark.asyncio
async def test_live_crawl_lesne_2006_and_cache_speedup() -> None:
    crawler = OpenAlexCrawler()

    first = await crawler.crawl_paper("10.1038/nature04533", max_hops=3, max_nodes=35)
    root = first.nodes[first.root_id]
    assert root.is_retracted is True
    assert root.retraction_reason is not None
    assert 15 <= len(first.nodes) <= 35
    assert len(first.edges) >= 14
    assert first.crawl_strategy == "blast_radius"

    # Second run must hit SQLite papers_cache + citing_cache in <1s with 0 API calls
    second = await crawler.crawl_paper("10.1038/nature04533", max_hops=3, max_nodes=35)
    assert second.api_calls == 0
    assert second.elapsed_ms < 1000.0
    assert len(second.nodes) == len(first.nodes)


@pytest.mark.asyncio
async def test_live_crawl_lk99_arxiv() -> None:
    crawler = OpenAlexCrawler()
    graph = await crawler.crawl_paper("2307.12008", max_hops=3, max_nodes=35)
    root = graph.nodes[graph.root_id]
    assert "superconductor" in root.title.lower() or "lk-99" in root.title.lower()
    assert 10 <= len(graph.nodes) <= 35
    assert len(graph.edges) >= 9


@pytest.mark.asyncio
async def test_live_sample_bibliography_crawl() -> None:
    bib_path = BACKEND_ROOT / "seed_data" / "sample_bibliography.bib"
    parsed = extract_references_from_upload(bib_path.read_bytes(), bib_path.name)
    crawler = OpenAlexCrawler()
    graph = await crawler.crawl_bibliography(
        parsed.lookup_queries, draft_title="Sample Draft", max_hops=2, max_nodes=35
    )
    assert graph.mode == "bibliography"
    assert graph.resolved_refs is not None and graph.resolved_refs >= 6
    retracted_nodes = [n for n in graph.nodes.values() if n.is_retracted]
    assert len(retracted_nodes) >= 2, "Expected Lesné 2006 & Wakefield 1998 flagged as retracted"
