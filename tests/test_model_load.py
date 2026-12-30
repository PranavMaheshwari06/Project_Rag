"""Lazy model loading under concurrent first requests. Found by the load test (2026-11-30): 25 cold requests loaded
the models in parallel and transformers' process-wide meta-device init left broken models ("Cannot copy out of meta
tensor"), so every later search failed. No real model is loaded here: the constructors are fakes."""

import math
import threading
import time

import sentence_transformers

from retrieval.embeddings import Embedder
from retrieval.reranker import Reranker


def test_concurrent_first_calls_load_each_model_once_and_never_two_at_a_time(monkeypatch):
    built, active, peak, guard = [], [0], [0], threading.Lock()

    def fake(name, **_):
        with guard:
            active[0] += 1
            peak[0] = max(peak[0], active[0])
        time.sleep(0.05)
        with guard:
            active[0] -= 1
        built.append(name)
        return object()

    monkeypatch.setattr(sentence_transformers, "SentenceTransformer", fake)
    monkeypatch.setattr(sentence_transformers, "CrossEncoder", fake)
    embedder, reranker = Embedder("embed"), Reranker("rerank")
    threads = [threading.Thread(target=(embedder if i % 2 else reranker)._load) for i in range(16)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(built) == ["embed", "rerank"] and peak[0] == 1


def test_model_calls_never_run_two_at_a_time():
    """Parallel forward passes add memory, not speed, on CPU: 25 concurrent reranks were OOM-killed at 4 GB."""
    active, peak, guard = [0], [0], threading.Lock()

    def busy(*_, **__):
        with guard:
            active[0] += 1
            peak[0] = max(peak[0], active[0])
        time.sleep(0.02)
        with guard:
            active[0] -= 1

    class Model:
        def encode(self, texts, **_):
            busy()
            import numpy as np
            return np.zeros((len(texts), 2))

        def predict(self, pairs, **_):
            busy()
            return [0.0] * len(pairs)

    embedder, reranker = Embedder("embed"), Reranker("rerank")
    embedder._model = reranker._model = Model()
    calls = [lambda: embedder.encode_query("q"), lambda: reranker.score("q", ["a", "b"])]
    threads = [threading.Thread(target=calls[i % 2]) for i in range(16)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert peak[0] == 1


def test_the_configured_models_load_at_a_pinned_commit(monkeypatch):
    """The image is built and loaded by these commits: a changed model repo must not reach a visitor unmeasured."""
    from core.config import load_settings
    from core.model_revisions import MODEL_REVISIONS

    m = load_settings().models
    asked = {}
    for name in ("SentenceTransformer", "CrossEncoder"):
        monkeypatch.setattr(sentence_transformers, name, lambda model, revision, **_: asked.update({model: revision}))
    Embedder(m.embed_model)._load()
    Reranker(m.rerank_model)._load()
    assert asked == {name: MODEL_REVISIONS[name] for name in (m.embed_model, m.rerank_model)}
    assert all(len(sha) == 40 for sha in asked.values())


def test_the_reranker_returns_scores_in_the_callers_order():
    """Texts are scored shortest first; a score must still belong to the text at its place."""
    class ByLength:
        def predict(self, pairs, **_):
            assert [len(t) for _, t in pairs] == sorted(len(t) for _, t in pairs)
            return [len(t) for _, t in pairs]

    reranker = Reranker("rerank")
    reranker._model = ByLength()
    texts = ["four", "a", "eight ch", "to"]
    assert [round(math.log(s / (1 - s))) for s in reranker.score("q", texts)] == [len(t) for t in texts]
