"""One-command deployer that packages and uploads EpiCite's backend to a Hugging Face Docker Space.

Usage:
    # 1. Create a free HF write token at https://huggingface.co/settings/tokens
    # 2. Run:
    HF_TOKEN=hf_xxx PYTHONPATH=backend:. .venv/bin/python backend/scripts/deploy_hf_space.py \
        --repo-id <your-hf-username>/epicite-api
"""

from __future__ import annotations

import argparse
import os
import shutil
import tempfile
from pathlib import Path

from huggingface_hub import HfApi

from app.config import REPO_ROOT


HF_SPACE_README = """---
title: EpiCite API
emoji: 🔬
colorFrom: blue
colorTo: red
sdk: docker
app_port: 7860
pinned: false
short_description: Epidemiology for Scientific Citations — Pure-PyTorch NLI & EpiGNN API
---

# EpiCite Backend API

FastAPI + pure-PyTorch (`DeBERTa-v3-xsmall` NLI + custom 3-layer `EpiGNN`) + SQLite Retraction Watch index powering **EpiCite** for **SLAY HACKS 2026**.

- Health check: `/api/health`
- Interactive OpenAPI docs: `/docs`
- Source code: https://github.com/adr1anwashere/EpiCite
"""


def stage_space_folder(stage_dir: Path) -> None:
    """Copy only the clean production backend + ml artifacts into a Space staging directory."""
    (stage_dir / "README.md").write_text(HF_SPACE_README, encoding="utf-8")
    shutil.copy2(REPO_ROOT / "backend" / "Dockerfile", stage_dir / "Dockerfile")

    # Copy ml/ minimal runtime files
    ml_dst = stage_dir / "ml"
    (ml_dst / "artifacts").mkdir(parents=True, exist_ok=True)
    shutil.copy2(REPO_ROOT / "ml" / "__init__.py", ml_dst / "__init__.py")
    shutil.copy2(REPO_ROOT / "ml" / "model.py", ml_dst / "model.py")
    shutil.copy2(REPO_ROOT / "ml" / "artifacts" / "epignn.pt", ml_dst / "artifacts" / "epignn.pt")
    shutil.copy2(
        REPO_ROOT / "ml" / "artifacts" / "eval_report.json",
        ml_dst / "artifacts" / "eval_report.json",
    )

    # Copy backend/ minimal runtime files
    be_dst = stage_dir / "backend"
    be_dst.mkdir(parents=True, exist_ok=True)
    shutil.copy2(
        REPO_ROOT / "backend" / "requirements-docker.txt",
        be_dst / "requirements-docker.txt",
    )
    shutil.copytree(
        REPO_ROOT / "backend" / "app",
        be_dst / "app",
        ignore=shutil.ignore_patterns("__pycache__", "*.pyc"),
    )
    shutil.copytree(
        REPO_ROOT / "backend" / "scripts",
        be_dst / "scripts",
        ignore=shutil.ignore_patterns("__pycache__", "*.pyc"),
    )
    shutil.copytree(
        REPO_ROOT / "backend" / "seed_data",
        be_dst / "seed_data",
        ignore=shutil.ignore_patterns(".DS_Store"),
    )


def deploy_space(
    repo_id: str,
    *,
    token: str,
    gemini_api_key: str = "",
    openalex_mailto: str = "epicite-research@example.com",
    allowed_origins: str = "http://localhost:3000",
    private: bool = False,
) -> str:
    api = HfApi(token=token)
    api.create_repo(
        repo_id=repo_id,
        repo_type="space",
        space_sdk="docker",
        private=private,
        exist_ok=True,
    )

    # Configure Space secrets & variables cleanly
    if gemini_api_key:
        api.add_space_secret(repo_id=repo_id, key="GEMINI_API_KEY", value=gemini_api_key)
    api.add_space_variable(repo_id=repo_id, key="OPENALEX_MAILTO", value=openalex_mailto)
    api.add_space_variable(repo_id=repo_id, key="ALLOWED_ORIGINS", value=allowed_origins)
    api.add_space_variable(
        repo_id=repo_id,
        key="ALLOWED_ORIGIN_REGEX",
        value=r"^https://.*\.vercel\.app$",
    )

    with tempfile.TemporaryDirectory(prefix="epicite_hf_space_") as tmp:
        stage_dir = Path(tmp)
        stage_space_folder(stage_dir)
        print(f"[HF Deploy] Uploading staged Space files to {repo_id} ...")
        api.upload_folder(
            folder_path=str(stage_dir),
            repo_id=repo_id,
            repo_type="space",
            commit_message="Deploy EpiCite FastAPI + Pure-PyTorch backend",
        )

    owner, space_name = repo_id.split("/", 1)
    direct_url = f"https://{owner.lower()}-{space_name.lower().replace('_', '-')}.hf.space"
    print(f"[HF Deploy] Uploaded! Space page: https://huggingface.co/spaces/{repo_id}")
    print(f"[HF Deploy] Direct API URL (once Running): {direct_url}")
    return direct_url


def main() -> None:
    parser = argparse.ArgumentParser(description="Deploy EpiCite backend to Hugging Face Spaces.")
    parser.add_argument("--repo-id", required=True, help="e.g. username/epicite-api")
    parser.add_argument("--token", default=os.environ.get("HF_TOKEN", ""))
    parser.add_argument("--gemini-key", default=os.environ.get("GEMINI_API_KEY", ""))
    parser.add_argument(
        "--mailto",
        default=os.environ.get("OPENALEX_MAILTO", "epicite-research@example.com"),
    )
    parser.add_argument(
        "--allowed-origins",
        default=os.environ.get("ALLOWED_ORIGINS", "http://localhost:3000"),
    )
    parser.add_argument("--private", action="store_true")
    args = parser.parse_args()

    if not args.token:
        raise SystemExit("Missing HF_TOKEN (pass --token or set HF_TOKEN env var).")

    deploy_space(
        args.repo_id,
        token=args.token,
        gemini_api_key=args.gemini_key,
        openalex_mailto=args.mailto,
        allowed_origins=args.allowed_origins,
        private=args.private,
    )


if __name__ == "__main__":
    main()
