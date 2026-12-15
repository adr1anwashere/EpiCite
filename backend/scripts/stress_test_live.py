"""Checkpoint 6 live stress-test matrix against local or deployed HTTPS EpiCite URLs.

Usage:
    PYTHONPATH=backend:. .venv/bin/python backend/scripts/stress_test_live.py \
        --api-url https://<user>-epicite-api.hf.space \
        --frontend-url https://<app>.vercel.app
"""

from __future__ import annotations

import argparse
import json
import time

import httpx

from app.config import BACKEND_ROOT


def run_stress_test(api_url: str, frontend_url: str | None = None) -> None:
    api = api_url.rstrip("/")
    print(f"=== EpiCite Stress-Test Matrix -> {api} ===")

    with httpx.Client(timeout=45.0, follow_redirects=True) as client:
        # 1. Root & Health check
        t0 = time.perf_counter()
        r_root = client.get(f"{api}/")
        assert r_root.status_code == 200, f"GET / failed: {r_root.status_code}"
        r_health = client.get(f"{api}/api/health")
        assert r_health.status_code == 200, f"GET /api/health failed: {r_health.status_code}"
        health = r_health.json()
        print(
            f"[PASS] /api/health ({(time.perf_counter()-t0)*1000:.0f}ms): "
            f"torch={health['pytorch_version']} epignn={health['epignn_loaded']} "
            f"nli={health['nli_loaded']} rw={health['retraction_watch_count']:,} "
            f"showcases={health['showcases_loaded']}"
        )
        assert health["epignn_loaded"] is True
        assert health["retraction_watch_count"] > 60_000
        assert health["showcases_loaded"] == 4

        # 2. CORS Preflight for split-origin deployments (skip when same-origin all-in-one Vercel)
        same_origin = bool(frontend_url and frontend_url.rstrip("/") == api)
        if same_origin:
            print(f"[PASS] Same-origin deployment ({api}) — zero CORS overhead")
        else:
            cors_origin = frontend_url.rstrip("/") if frontend_url else "https://epi-cite.vercel.app"
            r_cors = client.options(
                f"{api}/api/simulate",
                headers={
                    "Origin": cors_origin,
                    "Access-Control-Request-Method": "POST",
                    "Access-Control-Request-Headers": "content-type",
                },
            )
            allow_origin = r_cors.headers.get("access-control-allow-origin")
            assert allow_origin == cors_origin, f"CORS mismatch: got {allow_origin!r} for {cors_origin!r}"
            print(f"[PASS] CORS preflight verified for Origin: {cors_origin}")

        # 3. All 4 Frozen Showcases
        t_sc = time.perf_counter()
        showcases = client.get(f"{api}/api/showcase").json()
        assert len(showcases) == 4
        for sc in showcases:
            aud = client.get(f"{api}/api/audit/{sc['audit_id']}").json()
            assert len(aud["graph"]["nodes"]) >= 12
        print(f"[PASS] All 4 showcases fetched & verified ({(time.perf_counter()-t_sc)*1000:.0f}ms total)")

        # 4. Rapid What-If Simulation toggles (5 consecutive calls)
        att = client.get(f"{api}/api/audit/showcase-attention-2017").json()
        hop1_nodes = [n["id"] for n in att["graph"]["nodes"] if n["hop"] == 1][:5]
        rtts: list[float] = []
        for nid in hop1_nodes:
            ts = time.perf_counter()
            sim = client.post(
                f"{api}/api/simulate",
                json={"audit_id": "showcase-attention-2017", "toggled_retracted_ids": [nid]},
            )
            assert sim.status_code == 200
            rtts.append((time.perf_counter() - ts) * 1000.0)
            body = sim.json()
            assert body["inference_ms"] < 100.0, f"Slow EpiGNN inference: {body['inference_ms']}ms"
        print(
            f"[PASS] 5 rapid What-If simulations: avg RTT={sum(rtts)/len(rtts):.1f}ms, "
            f"max RTT={max(rtts):.1f}ms, last_epignn={body['inference_ms']:.2f}ms"
        )

        # 5. Live SSE Paper Stream (including metadata_fallback honesty verification)
        events: list[dict] = []
        t_sse = time.perf_counter()
        with client.stream(
            "POST",
            f"{api}/api/audit/paper/stream",
            json={"query": "10.1038/nature04533", "max_hops": 2, "max_nodes": 15},
        ) as resp:
            assert resp.status_code == 200
            for line in resp.iter_lines():
                if line and line.startswith("data: "):
                    events.append(json.loads(line[6:]))
        stages = [e["stage"] for e in events]
        assert stages[-1] == "complete"
        final_audit = events[-1]["audit"]
        fallback_edges = sum(
            1 for e in final_audit["graph"]["edges"] if e["stance_source"] == "metadata_fallback"
        )
        print(
            f"[PASS] Live SSE stream ({time.perf_counter()-t_sse:.1f}s): stages={stages}, "
            f"nodes={final_audit['stats']['node_count']}, metadata_fallback_edges={fallback_edges}"
        )

        # 6. Sample .bib Bibliography Upload
        bib_bytes = (BACKEND_ROOT / "seed_data" / "sample_bibliography.bib").read_bytes()
        t_up = time.perf_counter()
        r_up = client.post(
            f"{api}/api/audit/upload",
            files={"file": ("sample_bibliography.bib", bib_bytes, "text/plain")},
        )
        assert r_up.status_code == 200
        up_audit = r_up.json()
        assert up_audit["stats"]["retracted_ancestors"] >= 2
        print(
            f"[PASS] Sample .bib upload ({time.perf_counter()-t_up:.1f}s): "
            f"resolved={up_audit['stats']['resolved_refs']}/{up_audit['stats']['extracted_refs']}, "
            f"retracted={up_audit['stats']['retracted_ancestors']}"
        )

        # 7. Model Card endpoint
        mc = client.get(f"{api}/api/model-card").json()
        assert mc["metrics"]["roc_auc"] > 0.80
        print(
            f"[PASS] /api/model-card: AUC={mc['metrics']['roc_auc']}, "
            f"Mono={mc['metrics']['monotonicity_rate']*100:.1f}%"
        )

        # 8. Optional Frontend Live HTTPS check
        if frontend_url:
            fe = frontend_url.rstrip("/")
            for path in ["/", "/audit/showcase-lesne-2006"]:
                r_fe = client.get(f"{fe}{path}")
                assert r_fe.status_code == 200, f"Frontend {fe}{path} returned {r_fe.status_code}"
            print(f"[PASS] Live Frontend verified: {fe}/ and {fe}/audit/showcase-lesne-2006 -> 200 OK")

    print("=== ALL STRESS-TEST CHECKS PASSED ===")


def main() -> None:
    parser = argparse.ArgumentParser(description="Run live stress-test matrix for EpiCite.")
    parser.add_argument("--api-url", default="http://127.0.0.1:8000")
    parser.add_argument("--frontend-url", default=None)
    args = parser.parse_args()
    run_stress_test(args.api_url, args.frontend_url)


if __name__ == "__main__":
    main()
