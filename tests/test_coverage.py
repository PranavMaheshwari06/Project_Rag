"""Coverage pointer: which refused questions name an uncovered German university or another country, and the
note they get instead of the bare refusal sentence."""

import json
from pathlib import Path

import pytest

from core.config import load_settings
from generation.coverage import DAAD_PROGRAMMES_URL, coverage_note, detect_scope
from ingestion.registry import load_registry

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
