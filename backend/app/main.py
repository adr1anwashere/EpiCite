"""FastAPI entrypoint for EpiCite."""

from __future__ import annotations

import torch
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.schemas import HealthResponse


def create_app() -> FastAPI:
    settings = get_settings()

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
        # Phase 0 baseline; Phases 1–3 will populate live service readiness.
        return HealthResponse(
            status="ok",
            version=settings.app_version,
            pytorch_version=torch.__version__,
            device="cpu",
            nli_loaded=False,
            epignn_loaded=False,
            retraction_watch_count=0,
            showcases_loaded=0,
        )

    return app


app = create_app()
