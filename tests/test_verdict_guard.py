"""The chat never decides eligibility: overall verdicts are redirected to the eligibility check, on the way in and on
the way out, unless the engine ran and agrees. Also: a model outage gives quoted passages, never an error, and a fixed
reply runs no search. No models, no key."""

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from agent.loop import run_agent
from agent.tools import Toolbox, ToolResult
from api.main import create_app
from core.config import load_settings
from core.exceptions import TooManyRequestsError, UpstreamError
from eligibility.profile import Profile
from generation.answer_generator import generate_answer
from generation.conversation import REPLIES, conversation_reply, states_verdict
from generation.prompt_builder import REFUSAL_TEXT
from schemas.common import Chunk, RetrievedChunk

RESULTS = Path(__file__).resolve().parent.parent / "evaluation/results"
LIVE = "My CGPA is 8.1 out of 10 and my IELTS is 6.0. Do I meet the TUM Informatics requirements?"  # seen 2026-12-22
DOWN = [UpstreamError("quota used up"), TooManyRequestsError("demo quota reached", 60)]


def hits(score=0.9):
    return [RetrievedChunk(chunk=Chunk(chunk_id="c1", doc_id="d1", source="d1", title="t", section_path="s",
                                       url="https://example.org", text="The programme requires an IELTS score of 6.5.",
                                       token_count=9), rerank_score=score)]


class LLM:
    available = True

    def __init__(self, *replies):
        self.replies, self.calls = list(replies), 0

    def complete(self, messages, json_mode=False):
        self.calls += 1
        reply = self.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply if isinstance(reply, str) else json.dumps(reply)


class Pipeline:
    def __init__(self, score=0.9):
        self.calls, self.score = 0, score

    def search(self, *a, **k):
        self.calls += 1
        return hits(self.score)


# --- the question ----------------------------------------------------------------------------
@pytest.mark.parametrize("q", [
    LIVE, "Do I meet the requirements for KIT CS?", "does my profile meet the TUM criteria", "Am I still eligible for KIT?",
    "is my background good enough for TUM Informatics?", "would I fulfil the admission requirements at RWTH",
])
def test_a_verdict_question_is_sent_to_the_check(q):
    assert conversation_reply(q) == ("redirect", REPLIES["redirect"])


@pytest.mark.parametrize("q", [
    "I got IELTS 6.5 overall. enough for TU Berlin's CS master?", "Do I meet the English requirement of TUM with IELTS 6.5?",
    "What requirements do I have to meet for TUM Informatics?", "is english enough for RWTH?",
    "Do I meet the minimum CGPA requirement for TUM?", "Does my TOEFL meet the requirements?",
    "Do I meet the blocked account requirement?", "Do I meet the requirements for a student visa?",
])
def test_a_question_about_one_requirement_is_still_answered(q):
    assert conversation_reply(q) is None


# --- the reply -------------------------------------------------------------------------------
@pytest.mark.parametrize("text", [
    "No, you do not meet the requirements [6].", "Yes, you qualify [1].", "You are eligible for TUM Informatics [1].",
    "You don't meet TUM's admission requirements [2].", "Based on this, you are not eligible [1].",
    "Your profile meets all the requirements [1].", "You meet all of the published requirements [1].",
    "Your IELTS is below that minimum, so you are not eligible [1].", "This means that you do not meet the requirements [1].",
    "No, you do not meet the requirements because your IELTS is only 6.0 [1].", "You aren't eligible [1].",
    "No, you are not eligible, as only 6.5 or higher is accepted [1].", "You are not currently eligible [1].",
    "Yes, you qualify, since the programme only asks for 6.5 [1].", "You would be considered eligible [1].",
    "You do not qualify at this time, even if your CGPA is high [1].", "You do meet the requirements.",
    "You meet the TUM Informatics requirements [1].", "You fulfil all the requirements.", "You meet every requirement.",
    "No, you don't currently meet TUM Informatics' admission requirements [1].",
    "Your CGPA and IELTS meet the requirements.", "After reviewing your scores, you do not qualify for KIT [1].",
    "You qualify for the M.Sc. Informatics [1].", "You would not qualify for this programme [1].", "You will be admitted [1].",
])
def test_an_overall_verdict_is_recognised(text):
    assert states_verdict(text)


@pytest.mark.parametrize("text", [
    "TUM requires an IELTS score of at least 6.5 [1].", "You must meet the admission requirements [1].",
    "If you do not meet the requirements, you can apply again next year [1].",
    "Uni-assist checks whether you are eligible [1].", "You are eligible if you hold a bachelor's degree [1].",
    "Once you meet all requirements, you receive an offer [1].", "Yes, 6.5 meets the English requirement [1].",
    "Applicants who do not meet the requirements are rejected [1].", REPLIES["redirect"],
    "Without a language certificate you cannot enrol, even if you are admitted [1].",
    "You are eligible for BAföG [1].", "As a student you are eligible for the Deutschlandsemesterticket [1].",
    "You are eligible for student accommodation [1].", "You are not eligible to take the exam twice [1].",
    "You do not qualify for the student tariff after your 30th birthday [1].",
    "You will be admitted to the second stage of the aptitude assessment with a score of 70 [1].",
    "You meet the English language requirements [1].", "You meet the requirements for a student visa [1].",
    "Since you are 24, you are eligible for the reduced student health insurance rate [1].",
])
def test_a_published_fact_is_not_a_verdict(text):
    assert not states_verdict(text)


def test_recorded_answers_to_answerable_questions_raise_no_false_alarm():
    texts = []
    for name in ("answer_usefulness_keyed", "answer_usefulness_keyless", "agent_comparison", "auto_refusal", "llm_refusal"):
        def walk(x):
            if isinstance(x, dict):
                for k, v in x.items():
                    if k in ("answer", "text", "reply") and isinstance(v, str):
                        texts.append(v)
                    walk(v)
            elif isinstance(x, list):
                [walk(v) for v in x]
        for line in (RESULTS / f"{name}.jsonl").read_text(encoding="utf-8").splitlines():
            walk(json.loads(line))
    assert len(texts) > 300
    assert [t for t in texts if states_verdict(t)] == []


@pytest.mark.parametrize("replies", [
    ["No, you do not meet the requirements [1]."], ["You qualify.", "You qualify [1]."],  # the second after a repair
])
def test_one_shot_replaces_a_verdict_with_the_redirect(replies):
    draft = generate_answer("IELTS 6.0 and TUM Informatics?", hits(), load_settings(), LLM(*replies))
    assert draft.refused and draft.refusal_reason == "redirect" and draft.text == REPLIES["redirect"]


def agent(monkeypatch, headline, *replies, ok=True):
    monkeypatch.setattr("agent.tools.Toolbox.check_eligibility",
                        lambda self, a: ToolResult(ok=ok, text="headline", evidence=[hits()[0].chunk], data={"headline": headline}))
    box = Toolbox(load_settings(), Pipeline(), Profile.model_construct())
    check = {"tool": "check_eligibility", "args": {"programme": box.programmes[0]}}
    return run_agent("so, TUM?", box, LLM(*[check if r == "CHECK" else r for r in replies]))


SEARCH = {"tool": "search_sources", "args": {"query": "q"}}
YES, NO = {"answer": "Yes, you qualify [1]."}, {"answer": "No, you do not meet the requirements [1]."}
MEETS, FAILS = "meets_checked_published_requirements", "does_not_meet_published_requirements"


@pytest.mark.parametrize("headline, ok, replies, answered", [
    (MEETS, True, [SEARCH, YES], False),  # the engine never ran
    (MEETS, False, ["CHECK", SEARCH, YES], False),  # it ran and failed
    (MEETS, True, ["CHECK", YES], True), (FAILS, True, ["CHECK", NO], True),
    (FAILS, True, ["CHECK", YES], False), (MEETS, True, ["CHECK", NO], False),  # the opposite of the engine
    ("needs_information_or_review", True, ["CHECK", YES], False),
    ("needs_information_or_review", True, ["CHECK", NO], False),
])
def test_the_agent_may_only_repeat_the_engines_verdict(monkeypatch, headline, ok, replies, answered):
    out = agent(monkeypatch, headline, *replies, ok=ok)
    assert out.refused is not answered
    assert answered or (out.stop_reason == "redirect" and out.text == REPLIES["redirect"] and out.citations == [])


def test_the_engine_backs_only_the_university_it_checked(monkeypatch):
    out = agent(monkeypatch, MEETS, "CHECK", {"answer": "Yes, you qualify for KIT and RWTH too [1]."})
    assert out.stop_reason == "redirect"  # only the first programme (KIT) was checked


# --- outage and speed ------------------------------------------------------------------------
@pytest.mark.parametrize("error", DOWN)
def test_an_outage_gives_quoted_passages(error):
    draft = generate_answer("What IELTS score is required?", hits(), load_settings(), LLM(error))
    assert draft.mode == "extractive" and not draft.cacheable and draft.text == "The programme requires an IELTS score of 6.5. [1]"


@pytest.fixture
def ask(monkeypatch):
    def build(*replies, score=0.9):
        pipeline, llm = Pipeline(score), LLM(*replies)
        for module in ("answer", "chat"):
            monkeypatch.setattr(f"api.routes.{module}.get_retrieval_pipeline", lambda: pipeline)
            monkeypatch.setattr(f"api.routes.{module}.get_llm_client", lambda: llm)
        client = TestClient(create_app())

        def post(query="What IELTS score is required?", **body):
            r = client.post("/chat/stream", json={"query": query, "mode": "auto", **body})
            return [(f.split("\n")[0][7:], json.loads(f.split("\n")[1][6:])) for f in r.text.strip().split("\n\n")]
        return post, pipeline, llm
    return build


def test_a_fixed_reply_runs_no_search_and_no_model(ask):
    post, pipeline, llm = ask()
    out = post(LIVE)
    assert out[-1][1]["refusal_reason"] == "redirect" and pipeline.calls == 0 and llm.calls == 0


def test_an_outage_answer_is_not_cached(ask):
    post, _, _ = ask(DOWN[0], "It is 6.5 [1].")
    assert post()[-1][1]["text"].startswith("The programme requires")
    assert post()[-1][1]["text"] == "It is 6.5 [1]."  # the model is back: no quoted answer kept for a day


def test_a_replaced_reply_is_not_cached(ask):
    post, _, _ = ask("You are eligible [1].", "It is 6.5 [1].")
    assert post()[-1][1]["refusal_reason"] == "redirect" and post()[-1][1]["text"] == "It is 6.5 [1]."


def test_when_the_agent_fails_the_one_shot_refusal_is_the_answer(ask):
    post, _, _ = ask(REFUSAL_TEXT, DOWN[0])
    out = post()
    assert [n for n, _ in out] == ["sources", "escalated", "answer"] and out[-1][1]["refused"]


def test_a_profile_question_is_quoted_when_the_agent_fails(ask):
    post, _, _ = ask(DOWN[0], DOWN[0])
    out = post(profile={"degree_country": "India"}, profile_confirmed=True, intake="winter", starting_year=2027)
    assert out[-1][0] == "answer" and out[-1][1]["answered_by"] == "oneshot" and not out[-1][1]["refused"]
