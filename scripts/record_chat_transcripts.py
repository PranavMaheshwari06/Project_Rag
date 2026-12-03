"""Write frontend/fixtures/chat/<case>.sse: real POST /chat/stream responses, one per UI state, for the UI's stream
parser and component tests. The route, the stream framing and the cache are the real ones; only retrieval and the
model are scripted (no corpus, no key, no LLM call). A step's `ms` is set to 0 so the files are stable.
tests/test_chat_transcripts.py fails when a committed file differs from what the route sends now.

Usage: record_chat_transcripts.py (or `make transcripts`)."""

import json
import logging
import sys
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient  # noqa: E402

from api.main import create_app  # noqa: E402
from core.metrics import record_call  # noqa: E402
from generation.prompt_builder import REFUSAL_TEXT  # noqa: E402
from schemas.common import Chunk, RetrievedChunk  # noqa: E402

OUT = "frontend/fixtures/chat"
FEE = "What is the semester fee at TUM?"
SEARCH = '{"tool": "search_sources", "args": {"query": "TUM semester fee"}}'
FINAL = '{"answer": "The semester fee is 85 EUR [1]."}'


def _hits(score: float) -> list[RetrievedChunk]:
    return [RetrievedChunk(chunk=Chunk(chunk_id=f"c{i}", doc_id=f"de/tum/fees-{i}", source=f"de/tum/fees-{i}",
                                       title=f"Fees and charges ({i})", section_path="Semester fee",
                                       url=f"https://www.tum.de/en/fees-{i}", token_count=12,
                                       text=f"Passage {i}: the semester fee is 85 EUR per semester."),
                           rerank_score=score) for i in (1, 2)]


class _Pipeline:
    def __init__(self, score: float):
        self.score = score

    def search(self, query, mode="hybrid_rerank", top_k=None, timer=None, filters=None):
        return _hits(self.score)


class _LLM:
    def __init__(self, *replies, available=True):
        self.replies, self.available = list(replies), available

    def complete(self, messages, json_mode=False):
        record_call()
        return self.replies.pop(0)


# case -> (requests sent in order to one app, the last response recorded; retrieval score; model replies; key set)
CASES: dict[str, tuple[list[dict], float, tuple[str, ...], bool]] = {
    "oneshot-answered": ([{"query": FEE, "mode": "oneshot"}], 0.9, ("The semester fee is 85 EUR [1].",), True),
    "oneshot-cached": ([{"query": FEE, "mode": "oneshot"}] * 2, 0.9, ("The semester fee is 85 EUR [1].",), True),
    "oneshot-gate-refusal": ([{"query": FEE, "mode": "oneshot"}], 0.01, (), True),
    "oneshot-pasted": ([{"query": FEE, "mode": "oneshot", "user_source": "The semester fee at TUM is 85 EUR."}], 0.9,
                       ("The semester fee is 85 EUR [3].",), True),
    "oneshot-no-key": ([{"query": FEE, "mode": "oneshot"}], 0.9, (), False),
    "auto-escalated": ([{"query": FEE}], 0.9, (REFUSAL_TEXT, SEARCH, FINAL), True),
    "agent-answered": ([{"query": FEE, "mode": "agent"}], 0.9, (SEARCH, FINAL), True),
    "coverage-pointer": ([{"query": "what GPA do I need for the LMU Munich data science master?"}], 0.9,
                         (REFUSAL_TEXT,), True),
    "error-agent-no-key": ([{"query": FEE, "mode": "agent"}], 0.9, (), False),
}


def _stable(text: str) -> str:
    frames = []
    for frame in text.strip().split("\n\n"):
        name, data = (line.split(": ", 1)[1] for line in frame.splitlines())
        if name == "step":
            data = json.dumps({**json.loads(data), "ms": 0})
        frames.append(f"event: {name}\ndata: {data}\n\n")
    return "".join(frames)


def render() -> dict[str, str]:
    out = {}
    for case, (requests, score, replies, available) in CASES.items():
        pipeline, llm = _Pipeline(score), _LLM(*replies, available=available)
        with (patch("api.routes.answer.get_retrieval_pipeline", lambda: pipeline),
              patch("api.routes.chat.get_retrieval_pipeline", lambda: pipeline),
              patch("api.routes.answer.get_llm_client", lambda: llm),
              patch("api.routes.chat.get_llm_client", lambda: llm)):
            client = TestClient(create_app())
            for body in requests:
                r = client.post("/chat/stream", json=body)
                assert r.status_code == 200, (case, r.status_code, r.text)
        assert not llm.replies, f"{case}: unused model replies {llm.replies}"
        out[f"{case}.sse"] = _stable(r.text)
    return out


if __name__ == "__main__":
    logging.disable(logging.INFO)  # the app logs each request; only the summary line matters here
    folder = ROOT / OUT
    folder.mkdir(parents=True, exist_ok=True)
    for name, text in render().items():
        (folder / name).write_text(text, encoding="utf-8")
    print(f"wrote {len(CASES)} files to {OUT}")
