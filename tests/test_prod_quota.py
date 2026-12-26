"""Written answers per visitor (launch PR 2). A visitor gets a few answers written by the model each day; past that,
or once everyone's cap is spent, a question is answered with quoted passages and never with an error. No models, no
key: a fake pipeline, a fake LLM that reports each provider request, and a driven clock."""

import threading

import pytest
from fastapi.testclient import TestClient

from api.dependencies import get_llm_client
from api.main import create_app
from core.config import load_settings
from core.metrics import record_call
from generation.prompt_builder import REFUSAL_TEXT
from tests.test_prod_answer_contract import hits
from tests.test_prod_chat_stream import PROFILE, SEARCH, events
from tests.test_prod_limits import PARSE, PARSED

START = 1_700_000_000.0  # a fixed instant; 80,000 s into its UTC day
WRITTEN = "The fee is 85 EUR [1]."
A, B = {"x-forwarded-for": "10.0.0.1"}, {"x-forwarded-for": "10.0.0.2"}


class LLM:
    """Always gives `reply`; like LLMClient, it reports every provider request before it is sent."""

    def __init__(self, reply=WRITTEN, available=True):
        self.reply, self.available, self.sent = reply, available, 0
        self.wait = lambda: None

    def complete(self, messages, json_mode=False):
        record_call()
        self.sent += 1
        self.wait()
        return self.reply


@pytest.fixture
def clock(monkeypatch):
    now = [START]
    monkeypatch.setattr("api.limits._now", lambda: now[0])
    return now


@pytest.fixture
def make(monkeypatch, clock):
    def build(llm=None, **serve):
        llm = llm or LLM()
        s = load_settings()
        for key, value in {"client_ip_header": "x-forwarded-for", **serve}.items():
            setattr(s.serve, key, value)
        monkeypatch.setattr("api.main.get_settings", lambda: s)
        pipeline = type("P", (), {"search": lambda self, *a, **k: hits()})()
        for module in ("answer", "chat"):  # called directly, not through Depends
            monkeypatch.setattr(f"api.routes.{module}.get_retrieval_pipeline", lambda: pipeline)
        for module in ("answer", "chat", "quota"):
            monkeypatch.setattr(f"api.routes.{module}.get_llm_client", lambda: llm)
        app = create_app()
        return app, TestClient(app), llm

    return build


def ask(client, n, headers=A, **body):
    """One question, different each time, so the answer cache never replies."""
    r = client.post("/chat/stream", json={"query": f"What is the TUM fee in year {n}?", **body}, headers=headers)
    assert r.status_code == 200, r.text
    name, data = events(r)[-1]
    assert name == "answer", data
    return data


def quota(client, headers=A):
    r = client.get("/quota", headers=headers)
    assert r.status_code == 200
    return r.json()


def test_the_approved_numbers_are_the_defaults():
    s = load_settings().serve
    assert (s.written_per_day, s.written_per_minute, s.llm_calls_per_client, s.daily_llm_calls) == (3, 1, 16, 100)


def test_the_fourth_question_of_the_day_is_quoted_not_an_error_and_sends_nothing(make, clock):
    _, client, llm = make()
    for n in range(3):
        assert not ask(client, n)["quoted"]
        clock[0] += 61
    fourth = ask(client, 4)
    assert fourth["quoted"] and not fourth["refused"] and fourth["citations"]
    assert llm.sent == 3
    clock[0] += 86400
    assert not ask(client, 5)["quoted"]


def test_a_second_question_in_the_same_minute_is_quoted(make, clock):
    _, client, llm = make()
    assert not ask(client, 1)["quoted"]
    assert ask(client, 2)["quoted"] and llm.sent == 1
    clock[0] += 61
    assert not ask(client, 3)["quoted"]


def test_answer_follows_the_same_limit(make):
    _, client, llm = make()
    modes = [client.post("/answer", json={"query": f"TUM fee {n}?"}, headers=A).json()["mode"] for n in range(2)]
    assert modes == ["llm", "extractive"] and llm.sent == 1


def test_refused_cached_and_fixed_replies_do_not_use_up_a_written_answer(make, clock):
    _, client, llm = make(LLM(REFUSAL_TEXT))
    ask(client, 1, mode="oneshot")
    ask(client, "hello", mode="oneshot")
    client.post("/chat/stream", json={"query": "hello"}, headers=A)
    assert quota(client)["left"] == 3
    llm.reply = WRITTEN
    ask(client, 2)
    clock[0] += 61
    again = ask(client, 2)
    assert again["cached"] and not again["quoted"] and quota(client)["left"] == 2


def test_everyones_cap_gives_quoted_passages_to_a_new_visitor(make):
    app, client, llm = make(daily_llm_calls=1)
    ask(client, 1)
    other = ask(client, 2, headers=B)
    assert other["quoted"] and app.state.limits.cap.used == 1 and llm.sent == 1
    assert quota(client, B) == {"state": "everyone", "left": 0, "limit": 3, "retry_after_s": 6400}


def test_a_visitor_who_spent_their_provider_calls_gets_quoted_passages(make):
    _, client, _ = make(LLM(REFUSAL_TEXT), llm_calls_per_client=1)
    ask(client, 1, mode="oneshot")  # one call, refused: no written answer used, but the call is spent
    assert ask(client, 2, mode="oneshot")["quoted"]
    assert quota(client)["state"] == "used_up" and quota(client)["left"] == 0


def test_a_question_with_a_profile_over_the_limit_is_quoted_not_an_error(make):
    _, client, _ = make()
    ask(client, 1)
    r = client.post("/chat/stream", json={**PROFILE, "mode": "auto"}, headers=A)
    name, data = events(r)[-1]
    assert name == "answer" and data["quoted"] and data["answered_by"] == "oneshot"


def test_a_cached_written_answer_is_still_served_over_the_limit(make):
    _, client, _ = make()
    ask(client, 1)
    ask(client, 2, headers=B)
    assert ask(client, 2)["cached"]  # A is inside its minute, yet the answer B paid for is reused


def test_an_agent_answer_counts_once_and_is_free_from_the_cache_after_a_paid_refusal(make, clock):
    _, client, llm = make()
    replies = [SEARCH, '{"answer": "The fee is 85 EUR [1]."}', REFUSAL_TEXT]
    llm.wait = lambda: setattr(llm, "reply", replies.pop(0))
    assert ask(client, 1, mode="agent")["answered_by"] == "agent" and quota(client)["left"] == 2
    clock[0] += 61
    again = ask(client, 1, mode="auto")  # one-shot spends a call and refuses, then the agent's answer is reused
    assert again["cached"] and again["usage"]["llm_calls"] == 1 and quota(client)["left"] == 2


def test_drafting_a_profile_is_not_a_written_answer(make):
    app, client, llm = make()
    app.dependency_overrides[get_llm_client] = lambda: llm
    ask(client, 1)
    llm.reply = PARSED
    assert client.post("/profile/parse", json=PARSE, headers=A).status_code == 200  # inside A's minute
    assert quota(client)["left"] == 2


def test_each_visitor_has_their_own_count_and_a_forged_entry_changes_nothing(make):
    _, client, _ = make()
    ask(client, 1)
    assert not ask(client, 2, headers=B)["quoted"]
    forged = {"x-forwarded-for": "6.6.6.6, 10.0.0.1"}  # only the last entry is the edge's
    assert ask(client, 3, headers=forged)["quoted"]


def test_parallel_questions_cannot_pass_the_provider_call_share(make):
    """Answers are counted when they are done, so parallel ones may pass the count; the call share still holds."""
    llm = LLM()
    app, client, _ = make(llm, llm_calls_per_client=2)
    gate = threading.Barrier(2, timeout=5)
    llm.wait = gate.wait
    results = []
    threads = [threading.Thread(target=lambda n=n: results.append(ask(client, n))) for n in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert llm.sent == 2 and app.state.limits.cap.used == 2
    assert sorted(r["quoted"] for r in results) == [False, False, True, True]
    assert quota(client)["left"] == 0  # both were counted, and neither count broke an answer


def test_quota_says_what_is_left_and_when_the_next_one_comes(make, clock):
    _, client, _ = make()
    assert quota(client) == {"state": "ok", "left": 3, "limit": 3, "retry_after_s": 0}
    ask(client, 1)
    assert quota(client) == {"state": "minute", "left": 2, "limit": 3, "retry_after_s": 40}
    for n in (2, 3):
        clock[0] += 60
        ask(client, n)
    assert quota(client) == {"state": "used_up", "left": 0, "limit": 3, "retry_after_s": 6280}
    assert quota(client, B)["left"] == 3
    clock[0] += 86400
    assert quota(client)["left"] == 3


def test_quota_without_a_key_is_off(make):
    _, client, _ = make(LLM(available=False))
    assert quota(client)["state"] == "off" and ask(client, 1)["quoted"]


def test_an_answer_quoted_after_a_provider_failure_is_marked_and_not_counted(make):
    from core.exceptions import UpstreamError

    llm = LLM()
    _, client, _ = make(llm)

    def fail():
        raise UpstreamError("the language model rejected the request")

    llm.wait = fail
    assert ask(client, 1)["quoted"] and quota(client)["left"] == 3


def test_the_flood_guard_still_answers_429(make):
    _, client, _ = make(llm_per_minute=2)
    codes = [client.post("/chat/stream", json={"query": f"fee {n}?"}, headers=A).status_code for n in range(3)]
    assert codes == [200, 200, 429]  # a search costs seconds of processor time, so it is not unlimited


# --- LOCAL_LIMITS: the developer's own machine ---------------------------------------------
@pytest.fixture
def local_env(monkeypatch):
    for name in ("LOCAL_LIMITS", "CLIENT_IP_HEADER", "CORS_ORIGINS", "DAILY_LLM_CALL_CAP", "K_SERVICE"):
        monkeypatch.delenv(name, raising=False)
    return monkeypatch.setenv


def test_without_local_limits_the_public_limits_stay(local_env):
    s = load_settings().serve
    assert (s.written_per_minute, s.written_per_day, s.llm_calls_per_client, s.daily_llm_calls) == (1, 3, 16, 100)
    local_env("LOCAL_LIMITS", "0")
    assert load_settings().serve.written_per_day == 3


def test_local_limits_let_one_person_use_the_whole_daily_cap(local_env):
    local_env("LOCAL_LIMITS", "1")
    local_env("DAILY_LLM_CALL_CAP", "40")
    s = load_settings().serve
    assert (s.written_per_minute, s.written_per_day, s.llm_calls_per_client, s.daily_llm_calls) == (40, 40, 40, 40)


def test_with_local_limits_a_fourth_question_in_a_row_is_still_written(local_env, make):
    local_env("LOCAL_LIMITS", "1")
    _, client, llm = make(client_ip_header=None)
    assert not any(ask(client, n)["quoted"] for n in range(4)) and llm.sent == 4


@pytest.mark.parametrize(("name", "value"), [
    ("K_SERVICE", "masters-api"),  # Cloud Run sets it in every container
    ("CLIENT_IP_HEADER", "CF-Connecting-IP"),
    ("CORS_ORIGINS", "https://app.example.org"),
    ("CORS_ORIGINS", "http://localhost:5173,https://app.example.org"),
    ("CORS_ORIGINS", "http://localhost.example.org"),
    ("CORS_ORIGINS", "http://localhost@example.org"),
    ("CORS_ORIGINS", "http://192.168.1.20:5173"),
])
def test_a_public_server_does_not_start_with_local_limits(local_env, name, value):
    local_env("LOCAL_LIMITS", "1")
    local_env(name, value)
    with pytest.raises(ValueError, match="LOCAL_LIMITS"):
        load_settings()


def test_local_limits_accept_local_pages_and_refuse_a_typo(local_env):
    local_env("LOCAL_LIMITS", "1")
    local_env("CORS_ORIGINS", "http://localhost:4173,http://127.0.0.1:5173,http://[::1]:5173")
    s = load_settings().serve
    assert s.written_per_day == 100 and s.llm_per_day == 100  # the request limit (60) must not stop it first
    local_env("LOCAL_LIMITS", "yes")
    with pytest.raises(ValueError, match="LOCAL_LIMITS"):
        load_settings()
