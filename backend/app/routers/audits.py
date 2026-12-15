"""FastAPI route handlers for EpiCite audits, SSE streaming, What-If simulation, and Model Card."""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import AsyncIterator

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import PlainTextResponse, StreamingResponse

from app.config import get_settings
from app.schemas import (
    AuditPaperRequest,
    AuditResponse,
    ModelCardResponse,
    SSEStageEvent,
    ShowcaseSummary,
    SimulationRequest,
    SimulationResponse,
)
from app.services.audit_pipeline import (
    list_showcases,
    load_audit_by_id,
    run_bibliography_audit,
    run_paper_audit,
)
from app.services.gnn_service import get_gnn_service


router = APIRouter(prefix="/api", tags=["audits"])


@router.get("/showcase", response_model=list[ShowcaseSummary])
async def get_showcases() -> list[ShowcaseSummary]:
    """Return the 4 pre-seeded famous controversy showcase cards (<50ms)."""
    return list_showcases()


@router.get("/model-card", response_model=ModelCardResponse)
async def get_model_card() -> ModelCardResponse:
    """Return trained pure-PyTorch EpiGNN evaluation & ablation report."""
    try:
        return get_gnn_service().get_model_card()
    except FileNotFoundError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post("/audit/paper", response_model=AuditResponse)
async def audit_paper(req: AuditPaperRequest) -> AuditResponse:
    """Synchronous JSON endpoint for auditing a paper by DOI, arXiv ID, or title."""
    try:
        return await run_paper_audit(
            req.query, max_hops=req.max_hops, max_nodes=req.max_nodes
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Audit failed: {exc}") from exc


@router.post("/audit/paper/stream")
async def audit_paper_stream(req: AuditPaperRequest) -> StreamingResponse:
    """Server-Sent Events (SSE) stream emitting real 4-stage pipeline progress + final AuditResponse."""
    queue: asyncio.Queue[SSEStageEvent | None] = asyncio.Queue()

    async def _emit(event: SSEStageEvent) -> None:
        await queue.put(event)

    async def _worker() -> None:
        try:
            await run_paper_audit(
                req.query,
                max_hops=req.max_hops,
                max_nodes=req.max_nodes,
                emit=_emit,
            )
        except ValueError as exc:
            await queue.put(
                SSEStageEvent(
                    stage="error",
                    step=1,
                    message="Paper could not be resolved",
                    detail=str(exc),
                )
            )
        except Exception as exc:
            await queue.put(
                SSEStageEvent(
                    stage="error",
                    step=1,
                    message="Audit pipeline encountered an error",
                    detail=str(exc),
                )
            )
        finally:
            await queue.put(None)

    async def _event_generator() -> AsyncIterator[str]:
        task = asyncio.create_task(_worker())
        try:
            while True:
                item = await queue.get()
                if item is None:
                    break
                yield f"data: {item.model_dump_json()}\n\n"
        finally:
            if not task.done():
                task.cancel()

    return StreamingResponse(
        _event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/audit/sample-bib", response_class=PlainTextResponse)
async def get_sample_bib() -> PlainTextResponse:
    """Return the bundled 1-click sample BibTeX file for testing Flow C."""
    settings = get_settings()
    sample_path = Path(settings.seed_data_dir) / "sample_bibliography.bib"
    if not sample_path.exists():
        raise HTTPException(status_code=404, detail="Sample bibliography file not found.")
    return PlainTextResponse(
        content=sample_path.read_text(encoding="utf-8"),
        media_type="text/plain; charset=utf-8",
    )


@router.post("/audit/upload", response_model=AuditResponse)
async def audit_upload(file: UploadFile = File(...)) -> AuditResponse:
    """Upload a .pdf or .bib file to build a Bibliography Risk Graph."""
    settings = get_settings()
    filename = file.filename or "upload.bib"
    lower = filename.lower().strip()
    if not (lower.endswith(".pdf") or lower.endswith(".bib") or lower.endswith(".bibtex")):
        raise HTTPException(
            status_code=400,
            detail="Unsupported file type. Please upload a .pdf or .bib file.",
        )

    content = await file.read(settings.max_upload_bytes + 1)
    if len(content) > settings.max_upload_bytes:
        raise HTTPException(
            status_code=413, detail="Uploaded file exceeds the 10 MB size limit."
        )
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    try:
        return await run_bibliography_audit(content, filename)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Bibliography audit failed: {exc}") from exc


@router.get("/audit/{audit_id}", response_model=AuditResponse)
async def get_audit(audit_id: str) -> AuditResponse:
    """Fetch a saved or showcase audit report by ID."""
    audit = load_audit_by_id(audit_id)
    if audit is None:
        raise HTTPException(status_code=404, detail=f"Audit '{audit_id}' not found.")
    return audit


@router.post("/simulate", response_model=SimulationResponse)
async def simulate_what_if(req: SimulationRequest) -> SimulationResponse:
    """Fast (<100ms) pure-PyTorch EpiGNN What-If Retraction Simulation.

    Supports both `audit_id` lookup and stateless `graph_payload` fallback so
    simulations never fail after a container restart.
    """
    graph = req.graph_payload
    root_node_id: str | None = None

    if graph is None and req.audit_id:
        saved = load_audit_by_id(req.audit_id)
        if saved is None:
            raise HTTPException(
                status_code=404,
                detail=f"Audit '{req.audit_id}' not found. Pass graph_payload for stateless simulation.",
            )
        graph = saved.graph
        root_node_id = saved.root_node_id

    if graph is None:
        raise HTTPException(
            status_code=400,
            detail="Provide either audit_id or graph_payload to run simulation.",
        )

    if root_node_id is None and graph.nodes:
        root_node = next((n for n in graph.nodes if n.hop == 0), graph.nodes[0])
        root_node_id = root_node.id

    gnn = get_gnn_service()
    return await asyncio.to_thread(
        gnn.simulate_retraction,
        graph,
        toggled_retracted_ids=req.toggled_retracted_ids,
        audit_id=req.audit_id,
        root_node_id=root_node_id,
    )
