"""frontend/fixtures/chat/*.sse are real /chat/stream responses the UI tests its stream parser and screens on: they
must match what the route sends now, cover every event, and every event must match the published contract."""

import json
from pathlib import Path

from schemas.chat import EVENT_MODELS
from scripts.record_chat_transcripts import OUT, render

ROOT = Path(__file__).resolve().parent.parent


def test_committed_transcripts_match_the_route():
    fresh = render()
    committed = {p.name: p.read_text(encoding="utf-8") for p in (ROOT / OUT).glob("*.sse")}
    assert committed == fresh, "stale: run `make transcripts` and commit frontend/fixtures/chat"


def test_the_pasted_page_case_says_it_used_the_pasted_text():
    text = render()["oneshot-pasted.sse"]
    answer = json.loads(text.rstrip().rsplit("data: ", 1)[1])
    assert answer["used_pasted_text"] and not answer["cached"]
    assert [c["chunk_id"] for c in answer["citations"]] == ["user-source"]


def test_every_event_is_covered_and_matches_the_contract():
    seen = set()
    for text in render().values():
        for frame in text.strip().split("\n\n"):
            name, data = (line.split(": ", 1)[1] for line in frame.splitlines())
            EVENT_MODELS[name].model_validate(json.loads(data))
            seen.add(name)
    assert seen == set(EVENT_MODELS)
