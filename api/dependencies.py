"""Shared singletons for the API layer. The retrieval pipeline is cached after
first build; /ingest calls reset_pipeline() so the next request sees fresh
indexes."""

import hmac
import os
import threading
from contextlib import contextmanager
from functools import lru_cache

from fastapi import Header, HTTPException

from core.config import get_settings
from core.exceptions import BusyError
from generation.llm_client import LLMClient
from retrieval.pipeline import RetrievalPipeline, build_pipeline


_BUILD_LOCK = threading.Lock()


@lru_cache
def _pipeline() -> RetrievalPipeline:
    return build_pipeline(get_settings())


def get_retrieval_pipeline() -> RetrievalPipeline:
    """One pipeline per process. lru_cache alone lets every cold concurrent request build its own (indexes and
    models loaded once per request); the lock makes the others wait for the first."""
    with _BUILD_LOCK:
        return _pipeline()


@lru_cache
def _search_places() -> threading.BoundedSemaphore:
    return threading.BoundedSemaphore(get_settings().serve.search_queue)


@contextmanager
def search_place():
    """Hold one of the `serve.search_queue` places during a search, or raise BusyError at once. The agent's own
    searches wait instead: it has already spent model calls on the question."""
    places = _search_places()
    if not places.acquire(blocking=False):
        raise BusyError("many people are asking right now; please try again in a few seconds")
    try:
        yield
    finally:
        places.release()


@lru_cache
def get_llm_client() -> LLMClient:
    return LLMClient(get_settings())


def reset_pipeline() -> None:
    _pipeline.cache_clear()


ADMIN_PATHS = {"/ingest", "/evaluate"}
ADMIN_TOKEN_MIN = 32  # shorter is guessable within the rate limit: treated as unset


def admin_token() -> str | None:
    """ADMIN_TOKEN if it is long enough to use; blank, whitespace or short = unset. Read per request, not cached,
    so a restart is not needed to change it."""
    token = (os.environ.get("ADMIN_TOKEN") or "").strip()
    return token if len(token) >= ADMIN_TOKEN_MIN else None


def require_admin(authorization: str | None = Header(default=None)) -> None:
    """Gate for /ingest and /evaluate. No usable ADMIN_TOKEN on the server = the routes do not exist (404),
    so a deployed app never exposes them by accident (api/main.py also turns their 405 into a 404)."""
    token = admin_token()
    if not token:
        raise HTTPException(status_code=404, detail="Not Found")
    # bytes compare: hmac.compare_digest raises TypeError on non-ASCII str, which would be a 500
    if not hmac.compare_digest((authorization or "").encode(), f"Bearer {token}".encode()):
        raise HTTPException(status_code=401, detail="Invalid or missing admin token")
