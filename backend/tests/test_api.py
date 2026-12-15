"""Phase 3 API integration tests covering all FastAPI endpoints, SSE stream, What-If, and showcases."""

from __future__ import annotations

import json
import time

from fastapi.testclient import TestClient

from app.config import BACKEND_ROOT
from app.main import app


def test_health_reports_live_ml_and_showcases() -> None:
    with TestClient(app) as client:
        resp = client.get("/api/health")
        assert resp.status_code == 200
        body = resp.json()
        assert body["status"] == "ok"
        assert body["epignn_loaded"] is True
        assert body["retraction_watch_count"] > 60_000
        assert body["showcases_loaded"] == 4


def test_showcase_list_fast_and_calibrated() -> None:
    with TestClient(app) as client:
        t0 = time.perf_counter()
        resp = client.get("/api/showcase")
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        assert resp.status_code == 200
        assert elapsed_ms < 200.0, f"/api/showcase took {elapsed_ms:.1f}ms (expected <200ms)"

        items = resp.json()
        assert len(items) == 4
        by_slug = {item["slug"]: item for item in items}
        assert set(by_slug.keys()) == {
            "lesne-2006",
            "lk-99-2023",
            "wakefield-1998",
            "attention-2017",
        }
        # Retracted controversies must read Compromised; Attention control must read Verified
        assert by_slug["lesne-2006"]["tier"] == "comp"
        assert by_slug["wakefield-1998"]["tier"] == "comp"
        assert by_slug["attention-2017"]["tier"] == "ver"
        assert by_slug["attention-2017"]["integrity_score"] >= 75.0


def test_get_audit_and_model_card() -> None:
    with TestClient(app) as client:
        audit_resp = client.get("/api/audit/showcase-lesne-2006")
        assert audit_resp.status_code == 200
        audit = audit_resp.json()
        assert audit["audit_id"] == "showcase-lesne-2006"
        assert len(audit["graph"]["nodes"]) >= 12
        assert audit["brief"]["verdict"]
        assert audit["brief"]["grounded_node_count"] == len(audit["graph"]["nodes"])

        missing_resp = client.get("/api/audit/does-not-exist")
        assert missing_resp.status_code == 404

        mc_resp = client.get("/api/model-card")
        assert mc_resp.status_code == 200
        mc = mc_resp.json()
        assert mc["metrics"]["roc_auc"] > 0.80
        assert mc["metrics"]["monotonicity_rate"] >= 0.98
        assert len(mc["ablation_table"]) == 3


def test_simulate_what_if_by_id_and_stateless_payload() -> None:
    with TestClient(app) as client:
        audit = client.get("/api/audit/showcase-attention-2017").json()
        nodes = audit["graph"]["nodes"]
        # Pick a Hop-1 upstream dependency of Attention Is All You Need to simulate retracted
        hop1 = next((n for n in nodes if n["hop"] == 1), nodes[-1])

        # 1. Stateful by audit_id
        t0 = time.perf_counter()
        sim1 = client.post(
            "/api/simulate",
            json={"audit_id": "showcase-attention-2017", "toggled_retracted_ids": [hop1["id"]]},
        )
        ms1 = (time.perf_counter() - t0) * 1000.0
        assert sim1.status_code == 200
        body1 = sim1.json()
        assert ms1 < 100.0, f"/api/simulate took {ms1:.1f}ms (expected <100ms)"
        assert body1["inference_ms"] < 50.0
        updated_map = {u["node_id"]: u for u in body1["node_updates"]}
        assert updated_map[hop1["id"]]["is_simulated_retracted"] is True
        assert updated_map[hop1["id"]]["score_delta"] < -40.0
        # Root (which cites hop1) must drop in integrity
        root_update = updated_map[audit["root_node_id"]]
        assert root_update["score_delta"] < 0.0

        # 2. Stateless fallback via inline graph_payload (survives container restarts)
        t1 = time.perf_counter()
        sim2 = client.post(
            "/api/simulate",
            json={
                "graph_payload": audit["graph"],
                "toggled_retracted_ids": [hop1["id"]],
            },
        )
        ms2 = (time.perf_counter() - t1) * 1000.0
        assert sim2.status_code == 200
        assert ms2 < 100.0
        body2 = sim2.json()
        assert body2["root_integrity_score"] == body1["root_integrity_score"]


def test_sse_stream_audit_paper() -> None:
    with TestClient(app) as client:
        # Use cached Lesné 2006 so live crawl is fast while exercising full NLI + EpiGNN + Brief SSE
        events: list[dict] = []
        with client.stream(
            "POST",
            "/api/audit/paper/stream",
            json={"query": "10.1038/nature04533", "max_hops": 2, "max_nodes": 12},
        ) as resp:
            assert resp.status_code == 200
            assert "text/event-stream" in resp.headers.get("content-type", "")
            for line in resp.iter_lines():
                if line and line.startswith("data: "):
                    events.append(json.loads(line[6:]))

        stages = [e["stage"] for e in events]
        assert stages == [
            "crawling",
            "nli_scoring",
            "gnn_propagation",
            "forensic_brief",
            "complete",
        ]
        final_audit = events[-1]["audit"]
        assert final_audit is not None
        assert final_audit["tier"] == "comp"
        assert final_audit["brief"]["verdict"]


def test_sample_bib_and_upload_endpoint() -> None:
    with TestClient(app) as client:
        sample_resp = client.get("/api/audit/sample-bib")
        assert sample_resp.status_code == 200
        assert "lesne2006specific" in sample_resp.text

        # Reject invalid extension
        bad_resp = client.post(
            "/api/audit/upload",
            files={"file": ("notes.txt", b"not a bib", "text/plain")},
        )
        assert bad_resp.status_code == 400

        # Valid sample_bibliography.bib upload
        bib_bytes = (BACKEND_ROOT / "seed_data" / "sample_bibliography.bib").read_bytes()
        ok_resp = client.post(
            "/api/audit/upload",
            files={"file": ("sample_bibliography.bib", bib_bytes, "text/plain")},
        )
        assert ok_resp.status_code == 200
        audit = ok_resp.json()
        assert audit["mode"] == "bibliography"
        assert audit["stats"]["retracted_ancestors"] >= 2
        assert audit["stats"]["resolved_refs"] >= 6
