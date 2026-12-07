"""frontend/openapi.json is what the UI generates its TypeScript client from: it must match the app, list no admin
route, and document the chat stream's events."""

import json
from pathlib import Path

from scripts.export_openapi import OUT, render

ROOT = Path(__file__).resolve().parent.parent


def test_committed_schema_matches_the_app():
    assert (ROOT / OUT).read_text(encoding="utf-8") == render(), "stale: run `make openapi` and commit the file"


def test_render_is_deterministic():
    assert render() == render()


def test_lists_the_public_routes_and_no_admin_route():
    paths = json.loads(render())["paths"]
    for p in ("/programmes", "/next-steps", "/eligibility/check", "/profile/parse", "/chat/stream", "/feedback",
              "/health", "/ready"):
        assert p in paths
    assert "/ingest" not in paths and "/evaluate" not in paths


def test_chat_stream_documents_its_events():
    ok = json.loads(render())["paths"]["/chat/stream"]["post"]["responses"]["200"]
    assert "text/event-stream" in ok["content"]
    for event in ("sources", "escalated", "step", "answer", "error"):
        assert f"`{event}`" in ok["description"]


def test_chat_stream_event_payloads_are_typed():
    components = json.loads(render())["components"]["schemas"]
    events = components["ChatStreamEvents"]["properties"]
    assert set(events) == {"sources", "escalated", "step", "answer", "error"}
    for prop in events.values():
        assert prop["$ref"].removeprefix("#/components/schemas/") in components
    assert "usage" in components["AnswerEvent"]["required"]


def test_feedback_response_is_typed():
    schema = json.loads(render())
    ok = schema["paths"]["/feedback"]["post"]["responses"]["201"]["content"]["application/json"]["schema"]
    assert ok["$ref"].endswith("/FeedbackStored")
    stored = schema["components"]["schemas"]["FeedbackStored"]
    assert set(stored["required"]) == {"stored", "kept_days"}
