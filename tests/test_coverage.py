"""Coverage pointer: which refused questions name an uncovered German university or another country, and the
note they get instead of the bare refusal sentence. Without a model, a clear case is also what refuses."""

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from api.main import create_app
from core.config import load_settings
from generation.answer_generator import generate_answer
from generation.coverage import DAAD_PROGRAMMES_URL, clear_scope, coverage_note, detect_scope
from ingestion.registry import load_registry
from schemas.common import Chunk, RetrievedChunk

ROOT = Path(__file__).resolve().parent.parent
GOLD = [json.loads(line) for line in (ROOT / "evaluation/datasets/gold_qa.jsonl").read_text().splitlines() if line]
EXPECTED = {**{f"d{n}": "uncovered_university" for n in range(35, 40)},
            **{f"d{n}": "other_country" for n in range(28, 32)}}


@pytest.mark.parametrize("item", GOLD, ids=lambda i: i["qid"])
def test_every_gold_item_gets_the_expected_scope(item):
    assert detect_scope(item["question"]) == EXPECTED.get(item["qid"])


def test_the_gold_set_has_the_probes_this_file_expects():
    probes = {i["qid"] for i in GOLD if i.get("expect_refusal")}
    assert set(EXPECTED) <= probes and len(probes) == 14
    assert len([i for i in GOLD if not i.get("expect_refusal")]) == 108  # every answerable item is checked above


@pytest.mark.parametrize("query, scope", [
    ("can you help us with the TUM application?", None),  # the pronoun "us" is not the country
    ("what does the University of Mannheim want for data science?", "uncovered_university"),
    ("Hochschule Darmstadt computer science deadline?", "uncovered_university"),  # covered city, other institution
    ("what IELTS score does TU Darmstadt need?", None),
    ("is studying in the USA cheaper?", "other_country"),
    ("I have a US bachelor's: can I apply to RWTH?", None),  # a German university is named
    ("does the university need my original transcript?", None),  # no university named
    ("does hamburg require ielts?", None),  # the wide rule is as it was: with a model, `auto` still escalates this
])
def test_detect_scope_edge_cases(query, scope):
    assert detect_scope(query) == scope


def test_every_link_points_to_a_registry_entry_or_the_daad_database():
    settings = load_settings()
    urls = {str(e.url) for e in load_registry(ROOT / settings.paths.registry_path)}
    note = coverage_note("what GPA do I need for the LMU Munich data science master?", settings)
    assert note.scope == "uncovered_university" and "not sure" in note.message
    assert DAAD_PROGRAMMES_URL in note.message
    assert [link.url for link in note.links][0] == DAAD_PROGRAMMES_URL
    assert len(note.links) == 3 and all(link.url in urls for link in note.links[1:])


def test_other_country_note_says_germany_only_and_gives_no_foreign_links():
    note = coverage_note("how much proof of funds does Canada want for a study permit?", load_settings())
    assert note.scope == "other_country" and "only cover studying in Germany" in note.message
    assert note.links == []


def test_an_in_scope_question_gets_no_note():
    assert coverage_note("what IELTS score does TUM informatics need?", load_settings()) is None


HAMBURG = "What are the admission requirements for the MSc at the University of Hamburg?"
CANADA = "How do I apply for a masters in computer science in Canada?"
UK_DEGREE = "My degree is from the UK, do I need an APS?"

# one per way a student names their own country or university, or a thing that only sounds like another one
BACKGROUND = [
    UK_DEGREE,
    "I have a US bachelor's degree, is it recognised?",
    "I did my bachelor's in the UK, do I need an APS?",
    "I studied in Canada, how is my grade converted?",
    "I am currently studying in the UK, can I apply with a provisional certificate?",
    "I live in France, where do I apply for the visa?",
    "Can I apply for the visa in the US if I live there?",
    "I am a US citizen, do I need a visa?",
    "My degree is from Mumbai University, do I need an APS?",
    "I studied at the University of Delhi, how do I convert my grade?",
    "Can I apply to a German University with a three year degree?",
    "Do I have to use Uni Assist?",
    "Is a bachelor's from a university of applied sciences accepted?",
    "Can I apply to TUM with a bachelor's from the University of Hamburg?",  # a covered university is asked about
    "Does the ZAB in Bonn evaluate foreign degrees?",  # a city, not its university
    "I have my admission and will land at Frankfurt, what do I do first?",
    "Can I get the visa for a master's in AI while living in the US?",
    "Is my IELTS enough to study AI if I took it in the UK?",
    # a student in Germany asking about a stay or a trip elsewhere
    "Can I study in the Netherlands for one semester during my master's?",
    "Is it possible to study in Switzerland for a semester as part of the programme?",
    "Can I study in France for an exchange semester on my student visa?",
    "Does Austria require a visa if I travel there on my residence permit?",
    "Can I travel in France after my master's while on the job seeker visa?",
    # the student's own past
    "I took the IELTS for a master's in Canada, is it still valid for my application?",
    "I applied for a masters in the US last year, can I reuse my GRE?",
    "I went to study in the UK for my bachelor's, do I need an APS?",
    "Does the US require an apostille on my transcripts before I send them to uni-assist?",
    "I have a bachelor's from the University of Hamburg, do I need an APS?",
    "I finished my bachelor's at LMU Munich, do I need to prove German?",
    "I did an exchange semester at Uni Mannheim, do those credits count towards the 180 ECTS?",
    "Is the language course at Uni Hamburg accepted as proof of German for admission?",
    # a city used as a city
    "Does Cologne require city registration within two weeks?",
    "Does Frankfurt require an airport transit visa?",
    "Does Bonn need my original certificates for the ZAB evaluation?",
]


@pytest.mark.parametrize("item", GOLD, ids=lambda i: i["qid"])
def test_the_strict_rule_hits_the_coverage_probes_and_no_other_gold_item(item):
    # d31 ("OPT in the US after my master's") is missed on purpose: wording that catches it also refuses travel
    expected = None if item["qid"] == "d31" else EXPECTED.get(item["qid"])
    assert clear_scope(item["question"]) == expected


@pytest.mark.parametrize("query", BACKGROUND)
def test_a_students_own_background_is_not_a_reason_to_refuse(query):
    assert clear_scope(query) is None


@pytest.mark.parametrize("query, scope", [
    (HAMBURG, "uncovered_university"),
    ("what is the semester fee at university of hamburg", "uncovered_university"),  # typed in lower case
    ("TU Hamburg computer science deadline?", "uncovered_university"),
    ("Hochschule Darmstadt computer science deadline?", "uncovered_university"),
    (CANADA, "other_country"),
    ("I want to study computer science in the US, how much money do I need?", "other_country"),
    ("how to apply for a master\u2019s in Canada", "other_country"),  # a phone keyboard's apostrophe
    ("msc program at hamburg deadline", "uncovered_university"),
    ("does hamburg require ielts for the msc?", "uncovered_university"),
    ("I have a bachelor's from India. What does University of Hamburg need?", "uncovered_university"),
    ("what is the semester fee at university of hamburg", "uncovered_university"),
])
def test_a_clear_case_is_refusable(query, scope):
    assert clear_scope(query) == scope


def passages(score=0.9):
    chunk = Chunk(chunk_id="c1", doc_id="d1", source="d1", title="t", section_path="s", url="https://example.org",
                  text="Admission requirements include an APS certificate for some degrees.", token_count=9)
    return [RetrievedChunk(chunk=chunk, rerank_score=score)]


class NoKey:
    available = False


@pytest.mark.parametrize("query", [HAMBURG, CANADA])
def test_without_a_model_a_clear_case_is_refused(query):
    draft = generate_answer(query, passages(), load_settings(), NoKey())
    assert draft.refused and draft.refusal_reason == "extractive"


def test_a_clear_case_the_gate_refuses_still_gets_its_pointer():
    draft = generate_answer("msc fees at university of hamburg", passages(0.0), load_settings(), NoKey())
    assert draft.refusal_reason == "gate" and draft.scope == "uncovered_university"


def test_without_a_model_the_uk_degree_question_is_still_answered():
    assert not generate_answer(UK_DEGREE, passages(), load_settings(), NoKey()).refused


def test_a_pasted_page_about_an_uncovered_university_is_still_quoted():
    pasted = passages()[0].chunk.model_copy(update={"chunk_id": "paste"})
    assert not generate_answer(HAMBURG, passages(), load_settings(), NoKey(), pasted).refused


def test_with_a_model_the_model_still_decides():
    class Model:
        available = True

        def complete(self, messages, json_mode=False):
            return "An APS certificate is needed [1]."

    assert generate_answer(HAMBURG, passages(), load_settings(), Model()).mode == "llm"


def test_the_answer_route_sends_the_pointer_without_a_model(monkeypatch):
    settings = load_settings()
    monkeypatch.setattr("api.main.get_settings", lambda: settings)
    app = create_app()
    pipeline = type("P", (), {"search": lambda self, *a, **k: passages()})()
    monkeypatch.setattr("api.routes.answer.get_retrieval_pipeline", lambda: pipeline)
    monkeypatch.setattr("api.routes.answer.get_llm_client", NoKey)
    # lower case: the wide rule misses it, so the pointer has to come from the rule that refused
    body = TestClient(app).post("/answer", json={"query": "msc fees at university of hamburg"}).json()
    assert body["refused"] and body["coverage"]["scope"] == "uncovered_university" and body["citations"] == []
    assert body["answer"] == body["coverage"]["message"]
