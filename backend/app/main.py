"""FastAPI entrypoint for EpiCite."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import AsyncIterator

import torch
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.db.database import get_retraction_count, get_showcase_count, init_db
from app.routers.audits import router as audits_router
from app.schemas import HealthResponse
from app.services.audit_pipeline import get_stance_scorer, load_showcases_into_db
from app.services.gnn_service import get_gnn_service


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Initialize SQLite, seed pre-built showcases, and load PyTorch models on startup."""
    settings = get_settings()
    init_db()
    load_showcases_into_db()
    try:
        get_gnn_service().load()
    except FileNotFoundError:
        pass
    if settings.preload_nli_on_startup:
        try:
            get_stance_scorer().load()
        except Exception:
            pass
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    init_db()

    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description=(
            "EpiCite — Epidemiology for Scientific Citations. "
            "Pure-PyTorch NLI + EpiGNN epistemic contagion auditor."
        ),
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_origin_regex=settings.allowed_origin_regex or None,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(audits_router)

    @app.get("/", tags=["system"])
    async def root() -> dict[str, str]:
        """Root 200 OK endpoint required for Hugging Face Spaces health checks."""
        return {
            "service": settings.app_name,
            "version": settings.app_version,
            "status": "ok",
            "health": "/api/health",
            "docs": "/docs",
        }

    @app.get("/api/health", response_model=HealthResponse, tags=["system"])
    async def health() -> HealthResponse:
        gnn = get_gnn_service()
        if not gnn.is_loaded:
            try:
                gnn.load()
            except FileNotFoundError:
                pass
        return HealthResponse(
            status="ok",
            version=settings.app_version,
            pytorch_version=torch.__version__,
            device="cpu",
            nli_loaded=get_stance_scorer().is_loaded,
            epignn_loaded=gnn.is_loaded,
            retraction_watch_count=get_retraction_count(),
            showcases_loaded=get_showcase_count(),
        )

    return app


app = create_app()
