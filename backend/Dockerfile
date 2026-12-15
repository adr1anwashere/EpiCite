# EpiCite Production Backend Dockerfile — Hugging Face Spaces (Port 7860, 16 GB RAM, CPU PyTorch)
# Build from repository root: docker build -f backend/Dockerfile -t epicite-api .

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/app/.cache/huggingface \
    TRANSFORMERS_CACHE=/app/.cache/huggingface \
    PYTHONPATH=/app/backend:/app \
    PRELOAD_NLI_ON_STARTUP=true \
    EPICITE_DB_PATH=/app/backend/data/epicite.db

# Hugging Face Spaces requires running as non-root UID 1000
RUN useradd -m -u 1000 user

WORKDIR /app

# Install lean CPU-only PyTorch + FastAPI production dependencies
COPY backend/requirements-docker.txt /app/backend/requirements-docker.txt
RUN pip install --upgrade pip && \
    pip install --no-cache-dir -r /app/backend/requirements-docker.txt

# Copy pure-PyTorch EpiGNN model & trained artifacts + FastAPI backend
COPY ml/__init__.py /app/ml/__init__.py
COPY ml/model.py /app/ml/model.py
COPY ml/artifacts/epignn.pt /app/ml/artifacts/epignn.pt
COPY ml/artifacts/eval_report.json /app/ml/artifacts/eval_report.json
COPY backend/app /app/backend/app
COPY backend/scripts /app/backend/scripts
COPY backend/seed_data /app/backend/seed_data

RUN mkdir -p /app/backend/data /app/.cache/huggingface && \
    chown -R user:user /app

USER user

# Bake DeBERTa-v3-xsmall weights, 64k+ Retraction Watch SQLite index, and 4 showcases into image
RUN python /app/backend/scripts/preload_models.py

EXPOSE 7860

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "7860", "--proxy-headers"]
