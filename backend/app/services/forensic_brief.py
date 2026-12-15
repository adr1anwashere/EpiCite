"""Stage 3: Strictly grounded Gemini 2.5 Flash Forensic Brief with deterministic fallback."""

from __future__ import annotations

import json
import re
from typing import Any

from app.config import get_settings
from app.schemas import ForensicBrief, GraphPayload, PaperNode, tier_label_of


def _build_verified_digest(
    root: PaperNode, graph: GraphPayload, mode: str
) -> tuple[dict[str, Any], set[str]]:
    """Build a compact, verified JSON digest containing ONLY real graph facts."""
    valid_dois: set[str] = {n.doi for n in graph.nodes if n.doi}
    node_map = {n.id: n for n in graph.nodes}

    retracted_nodes = [
        {
            "id": n.id,
            "label": n.short_label,
            "doi": n.doi,
            "hop": n.hop,
            "integrity_score": n.integrity_score,
            "retraction_date": n.retraction_date,
            "retraction_reason": n.retraction_reason,
            "severity": n.retraction_severity,
        }
        for n in graph.nodes
        if n.is_retracted or n.has_expression_of_concern
    ]

    # Top impacted non-retracted papers (highest contagion_exposure)
    impacted_nodes = sorted(
        [n for n in graph.nodes if not n.is_retracted and n.contagion_exposure >= 5.0],
        key=lambda n: n.contagion_exposure,
        reverse=True,
    )[:6]
    impacted_summary = [
        {
            "label": n.short_label,
            "doi": n.doi,
            "hop": n.hop,
            "hop0_own": n.per_hop_scores[0],
            "final_score": n.integrity_score,
            "drop": n.contagion_exposure,
            "top_upstream": [
                {"label": u.label, "doi": u.doi, "attention": u.attention, "retracted": u.is_retracted}
                for u in n.top_upstream_risks[:2]
            ],
        }
        for n in impacted_nodes
    ]

    contradicting_edges = sorted(
        [e for e in graph.edges if e.stance_label == "contradicts" or e.p_contradict >= 0.40],
        key=lambda e: e.p_contradict,
        reverse=True,
    )[:5]
    contra_summary = [
        {
            "citing": node_map[e.citing_id].short_label if e.citing_id in node_map else e.citing_id,
            "citing_doi": node_map[e.citing_id].doi if e.citing_id in node_map else None,
            "cited": node_map[e.cited_id].short_label if e.cited_id in node_map else e.cited_id,
            "cited_doi": node_map[e.cited_id].doi if e.cited_id in node_map else None,
            "p_contradict": e.p_contradict,
            "stance_source": e.stance_source,
            "snippet": (e.evidence_snippet or "")[:240],
        }
        for e in contradicting_edges
    ]

    digest = {
        "mode": mode,
        "root": {
            "title": root.title,
            "label": root.short_label,
            "doi": root.doi,
            "year": root.year,
            "integrity_score": root.integrity_score,
            "tier": tier_label_of(root.integrity_score),
            "is_retracted": root.is_retracted,
            "retraction_reason": root.retraction_reason,
            "retraction_date": root.retraction_date,
        },
        "graph_stats": {
            "total_nodes": len(graph.nodes),
            "total_edges": len(graph.edges),
            "retracted_count": len(retracted_nodes),
            "contradicting_edge_count": len(contradicting_edges),
            "metadata_only_edges": sum(1 for e in graph.edges if e.stance_source == "metadata_fallback"),
        },
        "retracted_or_flagged_nodes": retracted_nodes[:8],
        "most_impacted_downstream_nodes": impacted_summary,
        "contradicting_edges": contra_summary,
    }
    return digest, valid_dois


def _build_deterministic_brief(
    root: PaperNode, graph: GraphPayload, mode: str
) -> ForensicBrief:
    """Zero-dependency, strictly grounded deterministic forensic brief fallback."""
    node_map = {n.id: n for n in graph.nodes}
    retracted = [n for n in graph.nodes if n.is_retracted]
    eocs = [n for n in graph.nodes if n.has_expression_of_concern and not n.is_retracted]
    contradicting = sorted(
        [e for e in graph.edges if e.stance_label == "contradicts" or e.p_contradict >= 0.42],
        key=lambda e: e.p_contradict,
        reverse=True,
    )
    impacted = sorted(
        [n for n in graph.nodes if not n.is_retracted and n.contagion_exposure >= 8.0],
        key=lambda n: n.contagion_exposure,
        reverse=True,
    )
    cited_dois: list[str] = []

    def _tag(node: PaperNode) -> str:
        if node.doi:
            if node.doi not in cited_dois:
                cited_dois.append(node.doi)
            return f"{node.short_label} [{node.doi}]"
        return node.short_label

    tier_lbl = tier_label_of(root.integrity_score)
    if root.is_retracted:
        reason_part = f" ({root.retraction_reason})" if root.retraction_reason else ""
        date_part = f" on {root.retraction_date}" if root.retraction_date else ""
        verdict = (
            f"{_tag(root)} is formally retracted{date_part}{reason_part}, yielding a "
            f"{tier_lbl} integrity score of {root.integrity_score:.0f}/100. Across {len(graph.nodes)} "
            f"audited papers, EpiGNN traced {len(impacted)} downstream works with measurable "
            f"epistemic degradation and {len(retracted)} total retracted papers in the blast radius."
        )
    elif mode == "bibliography":
        verdict = (
            f"Your bibliography audit ({len(graph.nodes) - 1} linked papers) scored "
            f"{root.integrity_score:.0f}/100 ({tier_lbl}). EpiGNN identified {len(retracted)} "
            f"retracted papers and {len(contradicting)} contradicting citation edges across direct "
            f"and multi-hop upstream references."
        )
    elif contradicting and not retracted:
        verdict = (
            f"{_tag(root)} is not formally retracted, but scored {root.integrity_score:.0f}/100 "
            f"({tier_lbl}) due to {len(contradicting)} contradicting citation signals detected by "
            f"PyTorch NLI across {len(graph.nodes)} connected papers."
        )
    elif retracted or eocs:
        verdict = (
            f"{_tag(root)} scored {root.integrity_score:.0f}/100 ({tier_lbl}) across "
            f"{len(graph.nodes)} connected papers, with {len(retracted)} retracted paper(s) and "
            f"{len(eocs)} expression(s) of concern detected within its multi-hop citation neighborhood."
        )
    else:
        verdict = (
            f"{_tag(root)} achieved a {tier_lbl} integrity score of {root.integrity_score:.0f}/100 "
            f"across {len(graph.nodes)} audited papers and {len(graph.edges)} citation edges. "
            f"No retracted ancestors or significant multi-hop contagion paths were detected."
        )

    critical_paths: list[str] = []
    for n in retracted[:4]:
        reason_str = n.retraction_reason or "Retracted in citation record"
        critical_paths.append(
            f"Hop {n.hop} — {_tag(n)} (score {n.integrity_score:.0f}/100): Retracted ({reason_str})."
        )
    for n in impacted[:4]:
        top_u = n.top_upstream_risks[0] if n.top_upstream_risks else None
        via = f" via {top_u.label} (α={top_u.attention:.2f})" if top_u else ""
        critical_paths.append(
            f"Hop {n.hop} — {_tag(n)} dropped from {n.per_hop_scores[0]:.0f} to "
            f"{n.integrity_score:.0f} (−{n.contagion_exposure:.0f} pts){via}."
        )
    if not critical_paths:
        critical_paths.append(
            f"No compromised multi-hop contagion paths identified across {len(graph.nodes)} nodes."
        )

    contradiction_signals: list[str] = []
    for e in contradicting[:4]:
        citing_n = node_map.get(e.citing_id)
        cited_n = node_map.get(e.cited_id)
        if citing_n and cited_n:
            contradiction_signals.append(
                f"{_tag(citing_n)} → {_tag(cited_n)} flagged as contradicting "
                f"(p_contradict={e.p_contradict:.2f}, source={e.stance_source})."
            )
    if not contradiction_signals:
        meta_only = sum(1 for e in graph.edges if e.stance_source == "metadata_fallback")
        contradiction_signals.append(
            f"No high-confidence refutation edges detected by PyTorch NLI "
            f"({meta_only} of {len(graph.edges)} edges were Unverified / Metadata Only due to missing abstracts)."
        )

    if root.is_retracted or len(retracted) > 0:
        recommendation = (
            "Do not cite retracted works as supporting evidence. Inspect each flagged upstream node "
            "and use the What-If Retraction Simulator to verify whether downstream claims survive "
            "independent replication without the compromised lineage."
        )
    elif contradicting:
        recommendation = (
            "Treat headline claims as contested until independent replications resolve the "
            "contradicting studies highlighted in the graph. Cite both the original work and "
            "refuting replications transparently."
        )
    else:
        recommendation = (
            "Citation lineage appears structurally sound with zero retracted ancestors detected. "
            "Use the What-If Simulator on foundational Hop-1 dependencies to stress-test robustness."
        )

    return ForensicBrief(
        verdict=verdict,
        critical_paths=critical_paths,
        contradiction_signals=contradiction_signals,
        recommendation=recommendation,
        cited_dois=cited_dois,
        grounded_node_count=len(graph.nodes),
        generator="deterministic_fallback",
    )


def generate_forensic_brief(
    root: PaperNode,
    graph: GraphPayload,
    *,
    mode: str = "paper",
) -> ForensicBrief:
    """Generate a strictly grounded Forensic Brief via Gemini 2.5 Flash, with safe fallback."""
    settings = get_settings()
    if not settings.gemini_api_key:
        return _build_deterministic_brief(root, graph, mode)

    digest, valid_dois = _build_verified_digest(root, graph, mode)

    prompt = (
        "You are EpiCite's Forensic Scientific Auditor. Write a concise, rigorous forensic brief "
        "STRICTLY grounded in the verified citation graph JSON below.\n\n"
        "HARD RULES:\n"
        "1. NEVER invent papers, DOIs, authors, dates, or retraction reasons not present in the JSON.\n"
        "2. Whenever referencing a paper that has a non-null DOI in the JSON, cite it inline in square "
        "brackets exactly like [10.1038/nature04533].\n"
        "3. Be concise, objective, and researcher-facing.\n"
        "4. Return ONLY valid JSON with keys:\n"
        '   "verdict" (2-3 sentence string),\n'
        '   "critical_paths" (list of 2-4 concise bullet strings),\n'
        '   "contradiction_signals" (list of 1-3 concise bullet strings),\n'
        '   "recommendation" (2 sentence string),\n'
        '   "cited_dois" (list of DOIs you cited, strictly from the JSON).\n\n'
        f"VERIFIED GRAPH JSON:\n{json.dumps(digest, ensure_ascii=False)}"
    )

    try:
        from google import genai
        from google.genai import types
        from pydantic import BaseModel

        class _GeminiBriefPayload(BaseModel):
            verdict: str
            critical_paths: list[str]
            contradiction_signals: list[str]
            recommendation: str
            cited_dois: list[str]

        client = genai.Client(
            api_key=settings.gemini_api_key,
            http_options=types.HttpOptions(timeout=25_000),
        )
        raw_text = ""
        last_exc: Exception | None = None
        for _ in range(2):
            try:
                response = client.models.generate_content(
                    model=settings.gemini_model,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        temperature=0.2,
                        response_mime_type="application/json",
                        response_schema=_GeminiBriefPayload,
                    ),
                )
                raw_text = (response.text or "").strip()
                if raw_text:
                    break
            except Exception as exc:
                last_exc = exc
        if not raw_text:
            raise last_exc or ValueError("Empty Gemini response")
        raw_text = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw_text, flags=re.DOTALL).strip()
        parsed = json.loads(raw_text)

        # Strictly filter cited_dois against actual verified graph DOIs (anti-hallucination guard)
        raw_dois = parsed.get("cited_dois") or []
        verified_cited = [
            d.lower().strip() for d in raw_dois if isinstance(d, str) and d.lower().strip() in valid_dois
        ]
        # Also collect any valid graph DOIs cited inline in text
        combined_text = " ".join(
            [
                str(parsed.get("verdict") or ""),
                " ".join(parsed.get("critical_paths") or []),
                " ".join(parsed.get("contradiction_signals") or []),
                str(parsed.get("recommendation") or ""),
            ]
        ).lower()
        for doi in sorted(valid_dois):
            if doi in combined_text and doi not in verified_cited:
                verified_cited.append(doi)

        verdict = str(parsed.get("verdict") or "").strip()
        recommendation = str(parsed.get("recommendation") or "").strip()
        if not verdict or not recommendation:
            raise ValueError("Incomplete Gemini JSON brief")

        return ForensicBrief(
            verdict=verdict,
            critical_paths=[str(x) for x in (parsed.get("critical_paths") or [])][:5],
            contradiction_signals=[str(x) for x in (parsed.get("contradiction_signals") or [])][:4],
            recommendation=recommendation,
            cited_dois=verified_cited,
            grounded_node_count=len(graph.nodes),
            generator=settings.gemini_model,
        )
    except Exception:
        return _build_deterministic_brief(root, graph, mode)
