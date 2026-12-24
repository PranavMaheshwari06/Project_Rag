"""The public API contract, route by route, on committed data only: no network, no key, no models. A fake pipeline
stands in for retrieval and a fake LLM client for the provider. What the Phase 9 UI relies on: the happy path,
one error shape for every 4xx, 429 with Retry-After, 503 without a key, and the coverage notices."""

import json

import pytest
from fastapi.testclient import TestClient

from api.dependencies import get_llm_client
from api.main import create_app
from core.config import load_settings
from tests.test_prod_chat_stream import events  # validates each event against the published contract
from tests.test_prod_limits import FakePipeline

KIT, TUM = "kit-m-sc-computer-science", "tum-m-sc-informatics"
PROFILE = {"degree_country": "India", "total_credits": "180", "credit_unit": "ECTS"}
CHECK = {"profile": PROFILE, "profile_confirmed": True, "country": "Germany", "intake": "winter",
         "starting_year": 2027, "as_of": "2027-05-01", "targets": [KIT]}
STEPS = {"slugs": [KIT], "intake": "winter", "starting_year": 2027}
NOTE = {"request_id": "a1b2c3d4e5f6", "note": "This deadline looks out of date.", "consent": True}
ROUTE_MODULES = ("api.main", "api.routes.answer", "api.routes.chat", "api.routes.eligibility", "api.routes.feedback",
                 "api.routes.next_steps", "api.routes.programmes")

# (method, path, a valid body, the status it gets, a body that fails validation)
ROUTES = [
    ("get", "/programmes", None, 200, None),
    ("get", "/quota", None, 200, None),
    ("post", "/search", {"query": "TUM fee"}, 200, {"query": ""}),
    ("post", "/answer", {"query": "TUM fee"}, 200, {}),
    ("post", "/chat/stream", {"query": "TUM fee", "mode": "oneshot"}, 200, {"query": "x", "mode": "fast"}),
    ("post", "/eligibility/check", CHECK, 200, {**CHECK, "intake": "spring"}),
    ("post", "/next-steps", STEPS, 200, {**STEPS, "starting_year": 1900}),
    ("post", "/feedback", NOTE, 201, {**NOTE, "consent": False}),
]
WITH_BODY = [r for r in ROUTES if r[4] is not None]


class NoKey:
    available = False

    def complete(self, messages, json_mode=False):  # pragma: no cover - never called without a key
        raise AssertionError("no provider call without a key")


@pytest.fixture
def make(monkeypatch, tmp_path):
    def build(verified_dir=None, **serve):
        s = load_settings()
        s.paths.feedback_dir = str(tmp_path / "feedback")
        if verified_dir:
            s.paths.verified_dir = str(verified_dir)
        for key, value in serve.items():
            setattr(s.serve, key, value)
        for module in ROUTE_MODULES:  # the full suite repoints the cached settings: every route reads this copy
            monkeypatch.setattr(f"{module}.get_settings", lambda: s)
        for module in ("search", "answer", "chat"):  # these call the function directly, not through Depends
            monkeypatch.setattr(f"api.routes.{module}.get_retrieval_pipeline", lambda: FakePipeline())
        monkeypatch.setattr("api.routes.chat.get_llm_client", lambda: NoKey())
        app = create_app()
        app.dependency_overrides[get_llm_client] = lambda: NoKey()
        return TestClient(app)

    return build


def call(client, method, path, body=None):
    return client.get(path) if method == "get" else client.post(path, json=body)


# --- happy path --------------------------------------------------------------------------------------------
@pytest.mark.parametrize("method,path,body,status,_", ROUTES, ids=[r[1] for r in ROUTES])
def test_each_route_answers_with_a_request_id(make, method, path, body, status, _):
    r = call(make(), method, path, body)
    assert r.status_code == status, r.text[:300]
    assert r.headers["x-request-id"] and r.headers["x-content-type-options"] == "nosniff"
    kind = "text/event-stream" if path == "/chat/stream" else "application/json"
    assert r.headers["content-type"].startswith(kind)


def test_health_and_ready_say_only_what_a_platform_needs():
    client = TestClient(create_app())
    assert client.get("/health").json() == {"status": "ok"}
    r = client.get("/ready")
    assert r.status_code in (200, 503) and set(r.json()) == {"ready", "stage"}


def test_the_chat_stream_ends_with_its_answer_event(make):
    r = make().post("/chat/stream", json={"query": "TUM fee", "mode": "oneshot"})
    names = [name for name, _ in events(r)]
    assert names[0] == "sources" and names[-1] == "answer"
    answer = events(r)[-1][1]
    assert {"answered_by", "text", "refused", "citations", "usage"} <= set(answer)


# --- one error shape ---------------------------------------------------------------------------------------
@pytest.mark.parametrize("method,path,_,__,bad", WITH_BODY, ids=[r[1] for r in WITH_BODY])
def test_a_validation_error_has_one_shape_everywhere(make, method, path, _, __, bad):
    r = call(make(), method, path, bad)
    assert r.status_code == 422
    body = r.json()
    assert set(body) == {"detail", "request_id"} and body["request_id"] == r.headers["x-request-id"]
    assert body["detail"] and all(set(e) == {"loc", "msg", "type"} for e in body["detail"])


@pytest.mark.parametrize("method,path,body,_,__", ROUTES, ids=[r[1] for r in ROUTES])
def test_over_the_limit_is_429_with_retry_after(make, monkeypatch, method, path, body, _, __):
    monkeypatch.setattr("api.limits._now", lambda: 1_000_000.0)  # fixed windows: a minute boundary between the calls flaked
    client = make(rate_per_minute=1, llm_per_minute=1)
    call(client, method, path, body)
    r = call(client, method, path, body)
    assert r.status_code == 429 and int(r.headers["retry-after"]) >= 1
    assert set(r.json()) == {"detail", "request_id"}


# --- without a key -----------------------------------------------------------------------------------------
def test_profile_parse_is_503_without_a_key(make):
    r = make().post("/profile/parse", json={"text": "I studied in India."})
    assert r.status_code == 503 and "enter the profile manually" in r.json()["detail"]


def test_the_agent_says_it_needs_a_key_in_the_stream(make):
    r = make().post("/chat/stream", json={"query": "TUM fee", "mode": "agent"})
    assert r.status_code == 200  # the stream started; the error is its one event
    assert [name for name, _ in events(r)] == ["error"] and "language model" in events(r)[0][1]["detail"]


def test_answer_without_a_key_still_answers_without_the_model(make):
    r = make().post("/answer", json={"query": "TUM fee"})
    assert r.status_code == 200 and r.json()["mode"] in ("extractive", "refusal")  # never a 503, never "llm"


# --- coverage notices --------------------------------------------------------------------------------------
def test_a_programme_not_covered_is_named_and_nothing_is_borrowed(make):
    client = make()
    check = client.post("/eligibility/check", json={**CHECK, "targets": ["lmu-m-sc-informatics"]}).json()
    assert check["results"] == [{"slug": "lmu-m-sc-informatics", "status": "not_covered", "headline": "not_covered",
                                 "report": None}]
    steps = client.post("/next-steps", json={**STEPS, "slugs": ["lmu-m-sc-informatics"]}).json()
    assert steps["not_covered"] == ["lmu-m-sc-informatics"] and steps["notices"]


def test_another_country_gets_the_germany_only_notice(make):
    r = make().post("/eligibility/check", json={**CHECK, "country": "France"}).json()
    assert r["results"] == [] and "Germany only" in r["notices"][0]


def test_stale_rules_are_flagged_on_every_route_that_uses_them(make, tmp_path):
    s = load_settings()
    verified = tmp_path / "verified"
    verified.mkdir()
    for f in s.resolve(s.paths.verified_dir).glob("*.json"):
        (verified / f.name).write_text(f.read_text(encoding="utf-8"), encoding="utf-8")
    wrapper = json.loads((verified / f"{KIT}.json").read_text(encoding="utf-8"))
    wrapper["record"]["programme"] += " (edited)"  # the record changed after its rules were reviewed
    (verified / f"{KIT}.json").write_text(json.dumps(wrapper), encoding="utf-8")
    client = make(verified_dir=verified)

    result = client.post("/eligibility/check", json=CHECK).json()["results"][0]
    assert result["status"] == "rules_stale" and result["report"]["rules_stale"] is True
    listed = {p["slug"]: p["rules_stale"] for p in client.get("/programmes").json()["programmes"]}
    assert listed[KIT] is True and listed[TUM] is False
    notices = client.post("/next-steps", json=STEPS).json()["notices"]
    assert any(KIT in n and "re-reviewed" in n for n in notices)
