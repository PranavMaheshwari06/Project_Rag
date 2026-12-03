import logging
from typing import Literal

from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from api.dependencies import get_retrieval_pipeline
from core.config import get_settings

log = logging.getLogger(__name__)
router = APIRouter()

WARM_UP_QUERY = "admission requirements"  # any question works: it only has to run both models once


class Readiness(BaseModel):
    ready: bool
    # starting: the corpus or an index is missing; loading_models: the warm-up search has not finished; ready: it has;
    # failed: the warm-up raised (logged); only a restart retries it
    stage: Literal["starting", "loading_models", "ready", "failed"]


@router.get("/health")
async def health():  # async: never waits behind the LLM routes in the thread pool
    """Liveness: the process answers. Never checks data, so a platform does not restart a container that is only not ready."""
    return {"status": "ok"}


def warm_up(app: FastAPI) -> None:
    """Build the pipeline and run one reranked search, so both models are loaded and have run once before the first
    visitor asks. Runs in a background thread at startup; on failure /ready stays 503 and the error is logged."""
    try:
        get_retrieval_pipeline().search(WARM_UP_QUERY, mode="hybrid_rerank", top_k=1)
    except Exception:
        # ponytail: no retry in process; the stage says so and the operator (or platform) restarts
        log.exception("model warm-up failed: /ready stays 503")
        app.state.warm_up_failed = True
        return
    app.state.models_warm = True
    log.info("model warm-up done")


@router.get("/ready", response_model=Readiness, responses={503: {"model": Readiness}})
async def ready(request: Request):
    """Readiness: 503 until the corpus and both indexes exist and, with warm-up on, the first search has run, so no
    traffic reaches an app that cannot answer quickly. `stage` lets the UI say what it is waiting for."""
    settings = get_settings()
    index_dir = settings.resolve(settings.paths.index_dir)
    state = {
        "corpus_ingested": settings.resolve(settings.paths.processed_path).exists(),
        "bm25_index": (index_dir / "bm25.pkl").exists(),
        "dense_index": (index_dir / "dense.npz").exists() or settings.retrieval.vector_backend == "qdrant",
    }
    if not all(state.values()):  # for the operator: the public body names no file, index or backend
        log.warning("not ready: missing %s", sorted(k for k, v in state.items() if not v))
        stage = "starting"
    else:
        state = request.app.state
        stage = "ready" if state.models_warm else "failed" if state.warm_up_failed else "loading_models"
    ok = stage == "ready"
    return JSONResponse(status_code=200 if ok else 503, content={"ready": ok, "stage": stage})
