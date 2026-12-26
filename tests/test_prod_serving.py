"""Phase 8 PR-A: liveness vs readiness, CORS from the environment, admin gate.
No models and no corpus: settings are fresh copies pointed at temp paths."""

import logging
import threading
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from api.main import create_app
from core.config import load_settings


@pytest.fixture
def settings(tmp_path, monkeypatch):
    s = load_settings()
    s.paths.processed_path = str(tmp_path / "chunks.jsonl")
    s.paths.index_dir = str(tmp_path / "index")
    monkeypatch.setattr("api.routes.health.get_settings", lambda: s)
    monkeypatch.setattr("api.main.get_settings", lambda: s)
    return s


def test_health_is_liveness_only(settings):
    # up even with no corpus: a platform must not restart a container that is merely not ready
    r = TestClient(create_app()).get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


def test_ready_is_503_until_corpus_and_both_indexes_exist(settings, tmp_path):
    client = TestClient(create_app())
    r = client.get("/ready")
    assert r.status_code == 503
    # which part is missing goes to the server log, not to the public
    assert r.json() == {"ready": False, "stage": "starting"}

    (tmp_path / "chunks.jsonl").write_text("{}\n")
    (tmp_path / "index").mkdir()
    (tmp_path / "index" / "bm25.pkl").write_bytes(b"x")
    assert client.get("/ready").status_code == 503  # dense still missing

    (tmp_path / "index" / "dense.npz").write_bytes(b"x")
    r = client.get("/ready")
    assert r.status_code == 200 and r.json() == {"ready": True, "stage": "ready"}  # warm-up off: nothing to wait for


def _with_files(tmp_path):
    (tmp_path / "chunks.jsonl").write_text("{}\n")
    (tmp_path / "index").mkdir()
    for name in ("bm25.pkl", "dense.npz"):
        (tmp_path / "index" / name).write_bytes(b"x")


class FakePipeline:
    """Stands in for the retrieval pipeline: no model is downloaded or loaded."""

    def __init__(self, error: Exception | None = None):
        self.release = threading.Event()
        self.calls: list[tuple[str, str]] = []
        self.error = error

    def search(self, query, mode="hybrid_rerank", top_k=None, **_):
        self.calls.append((query, mode))
        if self.error:
            raise self.error
        assert self.release.wait(5)
        return []


def _poll(client, stage: str) -> dict:
    deadline = time.monotonic() + 5
    while (body := client.get("/ready").json())["stage"] != stage and time.monotonic() < deadline:
        time.sleep(0.02)
    return body


def test_ready_waits_for_the_warm_up_search(settings, tmp_path, monkeypatch):
    settings.serve.warm_up_models = True
    _with_files(tmp_path)
    fake = FakePipeline()
    monkeypatch.setattr("api.routes.health.get_retrieval_pipeline", lambda: fake)
    with TestClient(create_app()) as client:  # `with` runs the lifespan, which starts the warm-up
        r = client.get("/ready")
        assert r.status_code == 503 and r.json() == {"ready": False, "stage": "loading_models"}
        fake.release.set()
        assert _poll(client, "ready") == {"ready": True, "stage": "ready"}
        assert client.get("/ready").status_code == 200
    # one real search, reranked: both models load and run once before the first visitor asks
    assert fake.calls and fake.calls[0][1] == "hybrid_rerank"


def test_a_failed_warm_up_is_logged_and_reported(settings, tmp_path, monkeypatch, caplog):
    settings.serve.warm_up_models = True
    _with_files(tmp_path)
    fake = FakePipeline(error=RuntimeError("model file corrupt"))
    monkeypatch.setattr("api.routes.health.get_retrieval_pipeline", lambda: fake)
    monkeypatch.setattr("api.main.setup_logging", lambda: None)  # it clears the root handlers, caplog's included
    with caplog.at_level(logging.ERROR, logger="api.routes.health"), TestClient(create_app()) as client:
        deadline = time.monotonic() + 5
        while "warm-up failed" not in caplog.text and time.monotonic() < deadline:
            time.sleep(0.02)
        r = client.get("/ready")
    assert "warm-up failed" in caplog.text
    # a distinct stage, so the UI shows an error instead of an endless loader
    assert r.status_code == 503 and r.json() == {"ready": False, "stage": "failed"}


def test_warm_up_is_off_unless_the_environment_turns_it_on(monkeypatch):
    monkeypatch.delenv("WARM_UP_MODELS", raising=False)
    assert load_settings().serve.warm_up_models is False  # tests never load models at start
    monkeypatch.setenv("WARM_UP_MODELS", "1")
    assert load_settings().serve.warm_up_models is True
    monkeypatch.setenv("WARM_UP_MODELS", "yes")
    with pytest.raises(ValueError):  # a deploy typo fails at startup instead of silently skipping the warm-up
        load_settings()


def test_make_run_loads_the_models_and_lifts_the_visitor_limits_but_the_image_does_not_lift_them():
    root = Path(__file__).resolve().parent.parent
    recipe = (root / "Makefile").read_text(encoding="utf-8").split("\nrun:\n")[1].splitlines()[0]
    assert "WARM_UP_MODELS=1" in recipe and "LOCAL_LIMITS=1" in recipe
    assert "--host 127.0.0.1" in recipe  # an exported UVICORN_HOST must not open it to the network
    for public in ("docker/api.Dockerfile", "docker-compose.yml"):
        assert "LOCAL_LIMITS" not in (root / public).read_text(encoding="utf-8")


def test_cors_origins_come_from_the_environment(settings, monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", "https://app.example.org, https://b.example.org")
    s = load_settings()
    assert s.serve.cors_origins == ["https://app.example.org", "https://b.example.org"]

    monkeypatch.setattr("api.main.get_settings", lambda: s)
    client = TestClient(create_app())
    ask = {"Access-Control-Request-Method": "GET"}
    ok = client.options("/health", headers={"Origin": "https://app.example.org", **ask})
    assert ok.headers.get("access-control-allow-origin") == "https://app.example.org"
    no = client.options("/health", headers={"Origin": "http://localhost:5173", **ask})
    assert "access-control-allow-origin" not in no.headers


def test_cors_defaults_to_local_dev(monkeypatch):
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    assert load_settings().serve.cors_origins == ["http://localhost:5173", "http://127.0.0.1:5173"]


@pytest.mark.parametrize("path", ["/ingest", "/evaluate"])
def test_admin_routes_are_404_without_a_server_token(monkeypatch, path):
    monkeypatch.delenv("ADMIN_TOKEN", raising=False)
    # even a header that looks right opens nothing when no token is configured
    r = TestClient(create_app()).post(path, headers={"Authorization": "Bearer anything"})
    assert r.status_code == 404


@pytest.mark.parametrize("blank", ["", "   "])
def test_a_blank_admin_token_counts_as_unset(monkeypatch, blank):
    monkeypatch.setenv("ADMIN_TOKEN", blank)
    r = TestClient(create_app()).post("/ingest", headers={"Authorization": f"Bearer {blank}"})
    assert r.status_code == 404


@pytest.mark.parametrize("path", ["/ingest", "/evaluate"])
def test_admin_routes_reject_a_wrong_or_missing_token(monkeypatch, path):
    monkeypatch.setenv("ADMIN_TOKEN", "s3cret-0123456789abcdef0123456789abcdef")
    client = TestClient(create_app())
    assert client.post(path).status_code == 401
    assert client.post(path, headers={"Authorization": "Bearer nope"}).status_code == 401
    assert client.post(path, headers={"Authorization": "s3cret-0123456789abcdef0123456789abcdef"}).status_code == 401  # no scheme
    # non-ASCII must be a clean 401, not a TypeError 500
    assert client.post(path, headers={"Authorization": "Bearer café".encode("latin-1")}).status_code == 401


def test_admin_token_opens_the_gate(monkeypatch):
    # a bad body is 422 behind the gate; 422 (not 401/404) proves auth passed
    monkeypatch.setenv("ADMIN_TOKEN", "s3cret-0123456789abcdef0123456789abcdef")
    r = TestClient(create_app()).post(
        "/ingest", headers={"Authorization": "Bearer s3cret-0123456789abcdef0123456789abcdef"}, json={"rebuild_indexes": "not-a-bool"}
    )
    assert r.status_code == 422
