# The API image: code, verified records, rules, the chunked corpus, both indexes and the two retrieval models.
# Build from the repo root after `make ingest index` (data/processed and data/index are not in git):
#   docker build -f docker/api.Dockerfile -t germany-masters-api .
# Without GEMINI_API_KEY at run time, answers are extractive. Behind a trusted proxy set CLIENT_IP_HEADER, or every
# visitor shares one rate limit. One worker on purpose: the limits and the answer cache live in process memory.

FROM python:3.12-slim@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016

WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 HF_HOME=/opt/models

RUN pip install --no-cache-dir uv==0.9.21

# torch CPU wheels are large; keep them cached in their own layer. Test and lint tools stay out of the image.
COPY requirements.lock ./
RUN grep -vE '^(pytest|ruff)==' requirements.lock > runtime.lock \
 && uv pip install --system --no-cache --torch-backend cpu -r runtime.lock

# an unprivileged user that can write only the model cache and the feedback notes
RUN useradd --create-home --uid 10001 app \
 && mkdir -p /opt/models data/feedback && chown app /opt/models data/feedback
USER app

# the two models named in settings.yaml, at their pinned commits, downloaded at build time so that a start needs no
# network; a model without a pin fails the build here
COPY config/settings.yaml ./config/settings.yaml
COPY core/model_revisions.py ./core/model_revisions.py
RUN python -c "import yaml; from huggingface_hub import snapshot_download; \
from core.model_revisions import MODEL_REVISIONS; \
m = yaml.safe_load(open('config/settings.yaml'))['models']; \
[snapshot_download(m[k], revision=MODEL_REVISIONS[m[k]], allow_patterns=['*.json', '*.txt', '*.model', '*.safetensors']) \
 for k in ('embed_model', 'rerank_model')]"
# WARM_UP_MODELS: load both models and run one search at start; /ready is 503 until that has finished
ENV HF_HUB_OFFLINE=1 WARM_UP_MODELS=1

COPY api ./api
COPY agent ./agent
COPY core ./core
COPY schemas ./schemas
COPY ingestion ./ingestion
COPY retrieval ./retrieval
COPY generation ./generation
COPY evaluation ./evaluation
COPY extraction ./extraction
COPY eligibility ./eligibility
COPY scripts ./scripts
COPY config ./config
COPY sources ./sources

COPY data/eligibility ./data/eligibility
COPY data/verified ./data/verified
# named one by one: a missing corpus or index fails the build here
COPY data/processed/chunks.jsonl ./data/processed/
COPY data/index/bm25.pkl data/index/dense.npz ./data/index/

# the host may choose the port (Cloud Run sets PORT)
ENV PORT=8000
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --start-period=120s --retries=3 \
  CMD ["python", "-c", "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:' + os.environ['PORT'] + '/ready')"]

# exec: uvicorn replaces the shell, so it gets the stop signal and finishes running requests
CMD ["sh", "-c", "exec uvicorn api.main:app --host 0.0.0.0 --port \"$PORT\" --workers 1 --http httptools --no-server-header"]
