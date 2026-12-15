"""Centralized runtime configuration for the EpiCite backend."""

from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_ROOT.parent


class Settings(BaseSettings):
    """Application settings loaded from environment variables or .env."""

    model_config = SettingsConfigDict(
        env_file=(str(REPO_ROOT / ".env"), str(BACKEND_ROOT / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "EpiCite API"
    app_version: str = "0.1.0"

    # External APIs (free / optional)
    openalex_mailto: str = "epicite-research@example.com"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    semantic_scholar_api_key: str = ""

    # Storage & artifacts
    epicite_db_path: str = str(BACKEND_ROOT / "data" / "epicite.db")
    seed_data_dir: str = str(BACKEND_ROOT / "seed_data")
    ml_artifacts_dir: str = str(REPO_ROOT / "ml" / "artifacts")

    # Models
    nli_model_name: str = "cross-encoder/nli-deberta-v3-xsmall"
    epignn_weights_path: str = str(REPO_ROOT / "ml" / "artifacts" / "epignn.pt")
    eval_report_path: str = str(REPO_ROOT / "ml" / "artifacts" / "eval_report.json")
    preload_nli_on_startup: bool = False

    # Crawl & upload guardrails
    max_nodes: int = 45
    max_edges: int = 90
    max_hops: int = 3
    crawl_timeout_sec: float = 20.0
    max_upload_bytes: int = 10 * 1024 * 1024  # 10 MB

    # CORS
    allowed_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    allowed_origin_regex: str = r"^https://.*\.vercel\.app$"

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]

    @property
    def resolved_db_path(self) -> Path:
        p = Path(self.epicite_db_path)
        if not p.is_absolute():
            p = BACKEND_ROOT / p
        p.parent.mkdir(parents=True, exist_ok=True)
        return p


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
