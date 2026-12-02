import logging

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from core.config import get_settings

log = logging.getLogger(__name__)
router = APIRouter()


@router.get("/health")
async def health():  # async: never waits behind the LLM routes in the thread pool
    """Liveness: the process answers. Never checks data, so a platform does not restart a container that is only not ready."""
    return {"status": "ok"}


@router.get("/ready")
async def ready():
    """Readiness: 503 until the corpus and both indexes exist, so no traffic reaches an app that cannot answer."""
    settings = get_settings()
    index_dir = settings.resolve(settings.paths.index_dir)
    state = {
        "corpus_ingested": settings.resolve(settings.paths.processed_path).exists(),
        "bm25_index": (index_dir / "bm25.pkl").exists(),
        "dense_index": (index_dir / "dense.npz").exists() or settings.retrieval.vector_backend == "qdrant",
    }
    ok = all(state.values())
    if not ok:  # for the operator: the public body names no file, index or backend
        log.warning("not ready: missing %s", sorted(k for k, v in state.items() if not v))
    return JSONResponse(status_code=200 if ok else 503, content={"ready": ok})
