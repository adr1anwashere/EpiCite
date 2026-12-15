"""3-Tier PDF and BibTeX reference extractor for EpiCite Flow C."""

from __future__ import annotations

import io
import re
from dataclasses import dataclass, field
from typing import Literal, Optional

import bibtexparser
from pypdf import PdfReader

from app.db.database import normalize_doi


# Matches bare or URL-prefixed DOIs, allowing cleaned line-wraps
DOI_RE = re.compile(r"(10\.\d{4,9}/[-._;()/:A-Za-z0-9]+)", re.IGNORECASE)
ARXIV_RE = re.compile(
    r"(?:arxiv(?:\.org/(?:abs|pdf)/|:\s*))(\d{4}\.\d{4,5})(?:v\d+)?",
    re.IGNORECASE,
)
REF_SECTION_RE = re.compile(
    r"\n\s*(?:\d+\.?\s+)?(?:references|bibliography|works cited|literature cited)\s*\n",
    re.IGNORECASE,
)
NUMBERED_REF_RE = re.compile(r"(?:^|\n)\s*(?:\[\d{1,3}\]|\d{1,3}\.)\s+(.+)")


@dataclass
class ExtractedReference:
    """Single parsed bibliographic reference ready for OpenAlex/CrossRef resolution."""

    raw_query: str
    doi: Optional[str] = None
    arxiv_id: Optional[str] = None
    title: Optional[str] = None
    source_tier: Literal["bibtex", "pdf_doi", "pdf_arxiv", "pdf_title"] = "bibtex"


@dataclass
class ReferenceExtractionResult:
    file_type: Literal["bib", "pdf"]
    filename: str
    references: list[ExtractedReference] = field(default_factory=list)
    extracted_count: int = 0
    warnings: list[str] = field(default_factory=list)

    @property
    def lookup_queries(self) -> list[str]:
        return [ref.raw_query for ref in self.references]


def _clean_bibtex_value(val: Optional[str]) -> str:
    if not val:
        return ""
    cleaned = re.sub(r"[{}]", "", str(val))
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def parse_bibtex_bytes(content: bytes, filename: str = "references.bib") -> ReferenceExtractionResult:
    """Tier 1: Deterministic BibTeX parser (bibtexparser v2 with regex fallback)."""
    text = content.decode("utf-8", errors="replace")
    refs: list[ExtractedReference] = []
    warnings: list[str] = []
    seen: set[str] = set()

    try:
        library = bibtexparser.parse_string(text)
        for entry in library.entries:
            fields = {f.key.lower(): _clean_bibtex_value(f.value) for f in entry.fields}
            doi = normalize_doi(fields.get("doi"))
            eprint = fields.get("eprint") or ""
            arxiv_match = re.search(r"(\d{4}\.\d{4,5})", eprint)
            arxiv_id = arxiv_match.group(1) if arxiv_match else None
            title = fields.get("title") or None

            if doi:
                key = f"doi:{doi}"
                query = doi
            elif arxiv_id:
                key = f"arxiv:{arxiv_id}"
                query = f"arXiv:{arxiv_id}"
            elif title and len(title) >= 6:
                key = f"title:{title.lower()}"
                query = title
            else:
                continue

            if key in seen:
                continue
            seen.add(key)
            refs.append(
                ExtractedReference(
                    raw_query=query,
                    doi=doi,
                    arxiv_id=arxiv_id,
                    title=title,
                    source_tier="bibtex",
                )
            )
    except Exception as exc:
        warnings.append(f"BibTeX parser fallback triggered: {exc}")

    # Fallback regex harvest if bibtexparser found nothing (e.g. malformed .bib)
    if not refs:
        for match in DOI_RE.finditer(text):
            doi = normalize_doi(match.group(1))
            if doi and f"doi:{doi}" not in seen:
                seen.add(f"doi:{doi}")
                refs.append(
                    ExtractedReference(raw_query=doi, doi=doi, source_tier="bibtex")
                )

    return ReferenceExtractionResult(
        file_type="bib",
        filename=filename,
        references=refs,
        extracted_count=len(refs),
        warnings=warnings,
    )


def _normalize_pdf_text(raw_text: str) -> str:
    """Heal common PDF line-wrap splits inside DOIs and hyphenated words."""
    # Rejoin DOI wrapped right after a slash: '10.1038/\nnature04533'
    text = re.sub(r"(10\.\d{4,9}/)\s*\n\s*([^\s]+)", r"\1\2", raw_text)
    # Rejoin DOI wrapped at a hyphen: '10.1016/j.cell-\n2020.01'
    text = re.sub(r"(10\.\d{4,9}/[^\s]+-)\s*\n\s*([^\s]+)", r"\1\2", text)
    # Rejoin regular hyphenated line breaks
    text = re.sub(r"([A-Za-z])-\n([a-z])", r"\1\2", text)
    return text


def _extract_title_from_ref_line(line: str) -> Optional[str]:
    """Heuristic extraction of paper title from a numbered bibliography line."""
    # Quoted title: Author (2020). "Some Paper Title." Journal...
    quoted = re.search(r"[\"“]([^\"”]{12,220})[\"”]", line)
    if quoted:
        return quoted.group(1).strip(" .")

    # After year: Author, A. (2020). Paper Title Here. Venue...
    after_year = re.search(
        r"(?:\(?(?:19|20)\d{2}[a-z]?\)?\.?\s+)([A-Z][^.?!]{12,220})[.?!]", line
    )
    if after_year:
        return after_year.group(1).strip(" .")

    # Fallback: take longest sentence segment between periods
    segments = [s.strip() for s in re.split(r"\.\s+", line) if len(s.strip()) >= 15]
    if len(segments) >= 2:
        return segments[1][:220]
    if segments:
        return segments[0][:220]
    return None


def parse_pdf_bytes(
    content: bytes, filename: str = "manuscript.pdf", max_refs: int = 25
) -> ReferenceExtractionResult:
    """Tier 2 & Tier 3: Extract DOIs, arXiv IDs, and fallback reference titles from PDF."""
    warnings: list[str] = []
    try:
        reader = PdfReader(io.BytesIO(content))
        pages_text = [page.extract_text() or "" for page in reader.pages]
        full_text = _normalize_pdf_text("\n".join(pages_text))
    except Exception as exc:
        return ReferenceExtractionResult(
            file_type="pdf",
            filename=filename,
            references=[],
            extracted_count=0,
            warnings=[f"Failed to parse PDF: {exc}"],
        )

    # Isolate References / Bibliography section if present (avoids matching paper's own header DOI)
    section_matches = list(REF_SECTION_RE.finditer(full_text))
    ref_text = full_text[section_matches[-1].end() :] if section_matches else full_text

    refs: list[ExtractedReference] = []
    seen: set[str] = set()

    # Tier 2a: DOIs
    for match in DOI_RE.finditer(ref_text):
        doi = normalize_doi(match.group(1))
        if doi and f"doi:{doi}" not in seen:
            seen.add(f"doi:{doi}")
            refs.append(
                ExtractedReference(raw_query=doi, doi=doi, source_tier="pdf_doi")
            )
            if len(refs) >= max_refs:
                break

    # Tier 2b: arXiv IDs
    if len(refs) < max_refs:
        for match in ARXIV_RE.finditer(ref_text):
            arxiv_id = match.group(1)
            if f"arxiv:{arxiv_id}" not in seen:
                seen.add(f"arxiv:{arxiv_id}")
                refs.append(
                    ExtractedReference(
                        raw_query=f"arXiv:{arxiv_id}",
                        arxiv_id=arxiv_id,
                        source_tier="pdf_arxiv",
                    )
                )
                if len(refs) >= max_refs:
                    break

    # Tier 3: Numbered reference title fallback when fewer than 3 identifiers found
    if len(refs) < 3:
        # Collapse wrapped lines within numbered references
        collapsed = re.sub(r"\n(?!\s*(?:\[\d{1,3}\]|\d{1,3}\.)\s)", " ", ref_text)
        for match in NUMBERED_REF_RE.finditer(collapsed):
            line = re.sub(r"\s+", " ", match.group(1)).strip()
            if len(line) < 20:
                continue
            title = _extract_title_from_ref_line(line)
            if title:
                key = f"title:{title.lower()}"
                if key not in seen:
                    seen.add(key)
                    refs.append(
                        ExtractedReference(
                            raw_query=title,
                            title=title,
                            source_tier="pdf_title",
                        )
                    )
                    if len(refs) >= max_refs:
                        break

    if not refs:
        warnings.append("No DOIs, arXiv IDs, or recognizable references found in PDF.")

    return ReferenceExtractionResult(
        file_type="pdf",
        filename=filename,
        references=refs,
        extracted_count=len(refs),
        warnings=warnings,
    )


def extract_references_from_upload(
    content: bytes, filename: str, max_refs: int = 25
) -> ReferenceExtractionResult:
    """Validate and dispatch uploaded .bib or .pdf bytes to the 3-tier parser."""
    lower = filename.lower().strip()
    if lower.endswith(".bib") or lower.endswith(".bibtex"):
        return parse_bibtex_bytes(content, filename=filename)
    if lower.endswith(".pdf"):
        return parse_pdf_bytes(content, filename=filename, max_refs=max_refs)
    raise ValueError("Unsupported file type. Please upload a .pdf or .bib file.")
