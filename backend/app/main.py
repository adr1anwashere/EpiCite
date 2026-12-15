"""FastAPI entrypoint for EpiCite."""

from __future__ import annotations

import torch
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.db.database import get_retraction_count, get_showcase_count, init_db
from app.schemas import HealthResponse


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
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/api/health", response_model=HealthResponse, tags=["system"])
    async def health() -> HealthResponse:
        # Phase 1 reports live SQLite Retraction Watch index; Phases 2–3 add ML readiness.
        return HealthResponse(
            status="ok",
            version=settings.app_version,
            pytorch_version=torch.__version__,
            device="cpu",
            nli_loaded=False,
            epignn_loaded=False,
            retraction_watch_count=get_retraction_count(),
            showcases_loaded=get_showcase_count(),
        )

    return app


app = create_app()
