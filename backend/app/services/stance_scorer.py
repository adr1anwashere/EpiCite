"""Stage 1: Pretrained PyTorch NLI citation stance scorer (DeBERTa-v3-xsmall)."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Optional

import httpx
import torch
from transformers import AutoModelForSequenceClassification, AutoTokenizer

from app.config import get_settings
from app.services.openalex import CrawledEdge, CrawledNode


# Neutral fallback prior when citing abstract/context is unavailable (agent.md §2.2)
METADATA_FALLBACK_PROBS = (0.15, 0.05, 0.80)

# Sentences carrying scientific stance/replication signals receive priority as NLI premise
STANCE_SIGNAL_RE = re.compile(
    r"\b("
    r"fail(?:ed|s|ure)?\s+to\s+replicat|not\s+replicat|could\s+not\s+reproduc|"
    r"no\s+evidence|not\s+a\s+superconductor|contradict|refut|inconsistent|"
    r"disput|challenge|retract|fabricat|falsif|lack\s+of|does\s+not\s+support|"
    r"contrary\s+to|unlike\s+previous|confirm(?:ed|s)?|consisten[tc]|"
    r"support(?:ed|s)?|corroborat|reproduc(?:ed|es)|validat(?:ed|es)|demonstrat"
    r")\b",
    re.IGNORECASE,
)

SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+")


@dataclass
class StanceResult:
    p_support: float
    p_contradict: float
    p_neutral: float
    stance_label: str  # "supports" | "contradicts" | "neutral"
    stance_source: str  # "abstract_nli" | "context_nli" | "metadata_fallback"
    evidence_snippet: Optional[str]


def _extract_key_sentences(text: str, *, max_sentences: int = 2, max_chars: int = 420) -> str:
    """Pick the most stance-informative or conclusion sentences from an abstract."""
    cleaned = re.sub(r"\s+", " ", text).strip()
    sentences = [s.strip() for s in SENTENCE_SPLIT_RE.split(cleaned) if len(s.strip()) >= 20]
    if not sentences:
        return cleaned[:max_chars]

    # Prefer sentences carrying explicit replication/confirmation/contradiction cues
    cue_hits = [s for s in sentences if STANCE_SIGNAL_RE.search(s)]
    if cue_hits:
        chosen = cue_hits[:max_sentences]
    elif len(sentences) >= 2:
        # First (framing) + last (conclusion) sentence of the abstract
        chosen = [sentences[0], sentences[-1]]
    else:
        chosen = sentences[:1]

    joined = " ".join(chosen)
    if len(joined) > max_chars:
        joined = joined[:max_chars].rsplit(" ", 1)[0] + "…"
    return joined


def _build_hypothesis(cited_node: CrawledNode) -> str:
    """Build concise claim hypothesis from the cited paper's title & lead sentence."""
    title = re.sub(r"^RETRACTED(?:\s+ARTICLE)?:\s*", "", cited_node.title, flags=re.IGNORECASE).strip()
    if cited_node.abstract:
        lead = _extract_key_sentences(cited_node.abstract, max_sentences=1, max_chars=220)
        return f"{title}. {lead}"
    return f"The findings reported in '{title}' are valid and reproducible."


def _label_from_probs(p_support: float, p_contradict: float, p_neutral: float) -> str:
    # Slightly sharper contradiction sensitivity so clear failed replications surface cleanly
    if p_contradict >= 0.42 and p_contradict >= p_support:
        return "contradicts"
    if p_support >= 0.48 and p_support > p_contradict:
        return "supports"
    return "neutral"


class StanceScorer:
    """Batched PyTorch NLI classifier scoring citation edges into [Supports, Contradicts, Neutral]."""

    def __init__(
        self,
        *,
        model_name: Optional[str] = None,
        device: str = "cpu",
        batch_size: int = 16,
        max_length: int = 256,
    ) -> None:
        settings = get_settings()
        self.model_name = model_name or settings.nli_model_name
        self.batch_size = batch_size
        self.max_length = max_length
        self.s2_api_key = settings.semantic_scholar_api_key

        if device == "auto":
            if torch.backends.mps.is_available():
                self.device = torch.device("mps")
            elif torch.cuda.is_available():
                self.device = torch.device("cuda")
            else:
                self.device = torch.device("cpu")
        else:
            self.device = torch.device(device)

        self._tokenizer = None
        self._model = None
        self._entail_idx: int = 0
        self._contra_idx: int = 2
        self._neutral_idx: int = 1

    @property
    def is_loaded(self) -> bool:
        return self._model is not None and self._tokenizer is not None

    def load(self) -> None:
        """Load pretrained Hugging Face tokenizer & PyTorch NLI weights into memory."""
        if self.is_loaded:
            return
        self._tokenizer = AutoTokenizer.from_pretrained(self.model_name)
        self._model = AutoModelForSequenceClassification.from_pretrained(self.model_name)
        self._model.to(self.device)
        self._model.eval()

        # Resolve exact class indices from model config (never assume fixed ordering)
        id2label = getattr(self._model.config, "id2label", {}) or {}
        for idx, raw_label in id2label.items():
            lbl = str(raw_label).lower()
            if "entail" in lbl:
                self._entail_idx = int(idx)
            elif "contra" in lbl:
                self._contra_idx = int(idx)
            elif "neutral" in lbl:
                self._neutral_idx = int(idx)

    def _fetch_s2_contexts_best_effort(
        self, cited_doi: Optional[str]
    ) -> dict[str, str]:
        """Optional best-effort Semantic Scholar citation context lookup (2s timeout, never blocks)."""
        if not self.s2_api_key or not cited_doi:
            return {}
        try:
            url = f"https://api.semanticscholar.org/graph/v1/paper/DOI:{cited_doi}/citations"
            resp = httpx.get(
                url,
                params={"fields": "contexts,citingPaper.externalIds", "limit": 20},
                headers={"x-api-key": self.s2_api_key},
                timeout=2.0,
            )
            if resp.status_code != 200:
                return {}
            contexts_by_doi: dict[str, str] = {}
            for item in resp.json().get("data") or []:
                ext = (item.get("citingPaper") or {}).get("externalIds") or {}
                c_doi = (ext.get("DOI") or "").strip().lower()
                ctxs = item.get("contexts") or []
                if c_doi and ctxs:
                    contexts_by_doi[c_doi] = str(ctxs[0])[:420]
            return contexts_by_doi
        except Exception:
            return {}

    def score_pairs(
        self, pairs: list[tuple[str, str]]
    ) -> list[tuple[float, float, float]]:
        """Run batched PyTorch NLI forward pass on (premise, hypothesis) pairs."""
        if not pairs:
            return []
        self.load()
        assert self._tokenizer is not None and self._model is not None

        results: list[tuple[float, float, float]] = []
        with torch.inference_mode():
            for start in range(0, len(pairs), self.batch_size):
                batch = pairs[start : start + self.batch_size]
                premises = [p for p, _ in batch]
                hypotheses = [h for _, h in batch]
                enc = self._tokenizer(
                    premises,
                    hypotheses,
                    padding=True,
                    truncation=True,
                    max_length=self.max_length,
                    return_tensors="pt",
                )
                enc = {k: v.to(self.device) for k, v in enc.items()}
                logits = self._model(**enc).logits
                probs = torch.softmax(logits, dim=-1).detach().cpu().tolist()
                for row in probs:
                    p_sup = float(row[self._entail_idx])
                    p_con = float(row[self._contra_idx])
                    p_neu = float(row[self._neutral_idx])
                    results.append((p_sup, p_con, p_neu))
        return results

    def score_edges(
        self,
        nodes: dict[str, CrawledNode],
        edges: list[CrawledEdge],
        *,
        root_doi: Optional[str] = None,
    ) -> dict[str, StanceResult]:
        """Score every crawled citation edge with batched PyTorch NLI + honest metadata fallback."""
        if not edges:
            return {}

        s2_contexts = self._fetch_s2_contexts_best_effort(root_doi)

        nli_indices: list[int] = []
        nli_pairs: list[tuple[str, str]] = []
        nli_sources: list[str] = []
        nli_snippets: list[str] = []
        output: dict[str, StanceResult] = {}

        for idx, edge in enumerate(edges):
            citing = nodes.get(edge.citing_id)
            cited = nodes.get(edge.cited_id)
            if citing is None or cited is None:
                p_s, p_c, p_n = METADATA_FALLBACK_PROBS
                output[edge.id] = StanceResult(
                    p_support=p_s,
                    p_contradict=p_c,
                    p_neutral=p_n,
                    stance_label="neutral",
                    stance_source="metadata_fallback",
                    evidence_snippet=None,
                )
                continue

            # Priority 1: Optional Semantic Scholar inline citation context
            citing_doi = (citing.doi or "").lower()
            if citing_doi and citing_doi in s2_contexts:
                premise = s2_contexts[citing_doi]
                source_kind = "context_nli"
            # Priority 2: Abstract-first NLI using OpenAlex reconstructed abstract
            elif citing.abstract and len(citing.abstract.strip()) >= 40:
                premise = _extract_key_sentences(citing.abstract)
                source_kind = "abstract_nli"
            else:
                p_s, p_c, p_n = METADATA_FALLBACK_PROBS
                output[edge.id] = StanceResult(
                    p_support=p_s,
                    p_contradict=p_c,
                    p_neutral=p_n,
                    stance_label="neutral",
                    stance_source="metadata_fallback",
                    evidence_snippet=None,
                )
                continue

            hypothesis = _build_hypothesis(cited)
            nli_indices.append(idx)
            nli_pairs.append((premise, hypothesis))
            nli_sources.append(source_kind)
            nli_snippets.append(premise)

        if nli_pairs:
            scored = self.score_pairs(nli_pairs)
            for edge_idx, (p_s, p_c, p_n), src_kind, snippet in zip(
                nli_indices, scored, nli_sources, nli_snippets
            ):
                edge = edges[edge_idx]
                output[edge.id] = StanceResult(
                    p_support=round(p_s, 4),
                    p_contradict=round(p_c, 4),
                    p_neutral=round(p_n, 4),
                    stance_label=_label_from_probs(p_s, p_c, p_n),
                    stance_source=src_kind,
                    evidence_snippet=snippet,
                )

        return output
