"""Coverage pointer: which refused questions name an uncovered German university or another country, and the
note they get instead of the bare refusal sentence. Without a model, a clear case is also what refuses."""

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from api.main import create_app
from core.config import load_settings
from generation.answer_generator import fixed_reply, generate_answer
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


# the wide rule words a model's refusal and, in `auto`, a note stops the agent: the student's own background and
# phrases that only look like a name must get none
@pytest.mark.parametrize("query", [
    "My degree is from Mumbai University, can I apply with one backlog?",
    "Can I apply to a German University with one backlog?",
    "I have a US bachelor's, can I apply with one backlog?",
    "My degree is from the UK, do I need an APS?",
    "Do I have to use Uni Assist?",
    "I studied at the University of Delhi, how do I convert my grade?",
    "I did my bachelor's at Anna University, can I apply with one backlog?",
    "Is a bachelor's from a university of applied sciences accepted?",
    "What is a University Entrance Qualification?",
    "I live in France, where do I apply for the visa?",
    "I am a US citizen, do I need a visa?",
])
def test_a_students_own_background_gets_no_note(query):
    assert detect_scope(query) is None


@pytest.mark.parametrize("query, scope", [
    ("My degree is from India. Does Jacobs University need the GRE?", "uncovered_university"),  # a new sentence
    ("I want to move from India to Mannheim University, what is the deadline?", "uncovered_university"),
    ("Is there a master's degree in data science at the University of Siegen?", "uncovered_university"),
    ("Can I work in the UK after my master's?", "other_country"),
    ("How much is a US master's?", "other_country"),
    # "from", "studied" and "degree" are often about the destination
    ("Can I get a scholarship from Jacobs University?", "uncovered_university"),
    ("I got an offer from Leipzig University, how much money do I need?", "uncovered_university"),
    ("Do I need an APS from India for Jacobs University?", "uncovered_university"),
    ("I am from Nepal does Leipzig University need the GRE", "uncovered_university"),
    ("What are the Leipzig University entrance requirements?", "uncovered_university"),
    ("Is my degree accepted at the University of Mannheim?", "uncovered_university"),
    ("Which subjects are studied at Leipzig University?", "uncovered_university"),
    ("What is the German University in Cairo tuition?", "uncovered_university"),
    ("Is an Indian bachelor's accepted in the UK?", "other_country"),
    ("What bachelor's do I need in the Netherlands?", "other_country"),
    ("Can I live in France after my master's?", "other_country"),
    ("How much does a US degree cost?", "other_country"),
    ("How much does a master's from the UK cost?", "other_country"),
])
def test_a_place_being_asked_about_keeps_its_note(query, scope):
    assert detect_scope(query) == scope


# cutting a phrase must never create a note: the words cut may be what keeps one away
@pytest.mark.parametrize("query", [
    "Do German universities accept IELTS taken in the UK?",
    "Do German universities accept Australian degrees?",
    "Which German universities have a campus in Canada?",
    "How long does a letter from the Technical University of Munich take to reach the US?",
    "I have an offer from the Technical University of Munich, can I apply for the visa while in the UK?",
])
def test_the_cut_never_adds_a_note(query):
    assert detect_scope(query) is None


def test_every_link_points_to_a_registry_entry_or_the_daad_database():
    settings = load_settings()
    urls = {str(e.url) for e in load_registry(ROOT / settings.paths.registry_path)}
    note = coverage_note("what GPA do I need for the LMU Munich data science master?", settings)
    assert note.scope == "uncovered_university" and "not sure" in note.message
    assert DAAD_PROGRAMMES_URL in note.message
    assert [link.url for link in note.links][0] == DAAD_PROGRAMMES_URL
    assert len(note.links) == 3 and all(link.url in urls for link in note.links[1:])


def test_other_country_note_says_germany_only_and_gives_no_foreign_links():
    settings = load_settings()
    note = coverage_note("how much proof of funds does Canada want for a study permit?", settings)
    assert note.scope == "other_country" and "studying outside Germany" in note.message
    # true when the country is only background too: it says how to ask about Germany
    assert "name the university or programme" in note.message
    urls = {str(e.url): e.id for e in load_registry(ROOT / settings.paths.registry_path)}
    assert [urls.get(link.url) for link in note.links] == ["de/rules/daad-requirements-overview"]


def test_an_in_scope_question_gets_no_note():
    assert coverage_note("what IELTS score does TUM informatics need?", load_settings()) is None


HAMBURG = "What are the admission requirements for the MSc at the University of Hamburg?"
CANADA = "How do I apply for a masters in computer science in Canada?"
UK_DEGREE = "My degree is from the UK, do I need an APS?"

# one per way a student names their own country or university, or a thing that only sounds like another one
BACKGROUND = [
    "Can I use a TestDaF taken at the University of Leipzig?",
    "I came to study in Australia and graduated there, do I need an APS?",
    "Masters in the UK finished, do I need an APS?",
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
    "I have a diploma from the University of Bremen, is it recognised?",
    "My CS degree is from Leipzig University, can I apply with one backlog?",
    "I am from Hamburg University, can I apply with one backlog?",
    "I did my masters at the University of Hamburg, can I do a second one?",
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
    # typed like a search
    ("Hamburg uni CS masters requirements", "uncovered_university"),
    ("Mannheim data science masters GRE", "uncovered_university"),
    ("Hochschule Fulda data science admission", "uncovered_university"),
    ("FAU Erlangen AI masters ielts score", "uncovered_university"),
    ("Masters in computer science in Canada", "other_country"),
    ("data science masters requirements in the netherlands", "other_country"),
    ("study in australia student visa process", "other_country"),
    # the answer cache folds spacing, so the rule has to as well
    ("does  hamburg require ielts?", "uncovered_university"),
    ("msc fees at university  of hamburg", "uncovered_university"),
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
    assert draft.refused and draft.refusal_reason == "gate"


def test_a_clear_case_the_gate_refuses_still_gets_its_pointer():
    draft = generate_answer("msc fees at university of hamburg", passages(0.0), load_settings(), NoKey())
    assert draft.refusal_reason == "gate" and draft.scope == "uncovered_university"


def test_without_a_model_the_uk_degree_question_is_still_answered():
    assert not generate_answer(UK_DEGREE, passages(), load_settings(), NoKey()).refused


def test_a_pasted_page_about_an_uncovered_university_is_still_quoted():
    pasted = passages()[0].chunk.model_copy(update={"chunk_id": "paste"})
    assert not generate_answer(HAMBURG, passages(), load_settings(), NoKey(), pasted).refused


class Model:
    available, asked = True, 0

    def complete(self, messages, json_mode=False):
        self.asked += 1
        return "An APS certificate is needed [1]."


@pytest.mark.parametrize("query", [HAMBURG, CANADA, "TUM MBA fees"])
def test_a_clear_case_never_reaches_the_model_even_with_strong_passages(query):
    model = Model()
    draft = generate_answer(query, passages(), load_settings(), model)
    assert draft.refused and draft.text and model.asked == 0


WALK = [json.loads(line) for line in (ROOT / "evaluation/datasets/walk_set.jsonl").read_text().splitlines() if line]


@pytest.mark.parametrize("question", [i["question"] for i in GOLD if not i.get("expect_refusal")]
                         + [w["question"] for w in WALK if w["expected"] == "answer"])
def test_no_answerable_question_gets_a_fixed_reply(question):
    assert fixed_reply(question) is None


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


def test_w31_a_past_offer_abroad_is_not_the_destination():
    q = "I was admitted for a master's in the UK but declined, can I reuse my IELTS?"
    assert clear_scope(q) is None and detect_scope(q) is None
    assert detect_scope("I got an offer from a UK university, does TUM accept my IELTS?") is None
    # the other side: the country as the goal is still another country
    assert detect_scope("masters in AI in UK deadlines") == "other_country"
    assert clear_scope("what do I need to study in the UK for a master's") == "other_country"
