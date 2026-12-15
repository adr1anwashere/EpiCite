"""Phase 0 verification tests for shared schemas and /api/health."""

from fastapi.testclient import TestClient

from app.main import app
from app.schemas import (
    AuditPaperRequest,
    CitationEdge,
    PaperNode,
    tier_label_of,
    tier_of,
)


def test_tier_boundaries_match_ui_spec() -> None:
    assert tier_of(0) == "comp"
    assert tier_of(24.9) == "comp"
    assert tier_of(25) == "cont"
    assert tier_of(49.9) == "cont"
    assert tier_of(50) == "watch"
    assert tier_of(74.9) == "watch"
    assert tier_of(75) == "ver"
    assert tier_of(100) == "ver"
    assert tier_label_of(6) == "Compromised"
    assert tier_label_of(88) == "Verified"


def test_paper_node_and_edge_contracts() -> None:
    node = PaperNode(
        id="W123",
        doi="10.1038/nature04533",
        title="A specific amyloid-beta protein assembly in the brain impairs memory",
        short_label="Lesné 2006",
        year=2006,
        hop=0,
        role="root",
        is_retracted=True,
        retraction_severity=1.0,
        integrity_score=6.0,
        tier="comp",
        per_hop_scores=[6.0, 6.0, 6.0, 6.0],
    )
    edge = CitationEdge(
        id="e-1",
        source="W123",
        target="W456",
        citing_id="W456",
        cited_id="W123",
        direction="cited_by",
        p_support=0.74,
        p_contradict=0.06,
        p_neutral=0.20,
        stance_label="supports",
        stance_source="abstract_nli",
        attention_weight=0.71,
        is_top_attention=True,
    )
    assert node.tier == tier_of(node.integrity_score)
    assert len(node.per_hop_scores) == 4
    assert edge.attention_weight == 0.71


def test_audit_paper_request_trims_query() -> None:
    req = AuditPaperRequest(query="  10.1038/nature04533  ")
    assert req.query == "10.1038/nature04533"


def test_health_endpoint() -> None:
    client = TestClient(app)
    resp = client.get("/api/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert "pytorch_version" in body
    assert body["device"] == "cpu"
