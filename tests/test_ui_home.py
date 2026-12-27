"""frontend/src/generated/home.json holds the results and quoted sentences of the home page: they must match what the
engine returns now, agree with the example report, and every sentence must stand word for word in its source."""

import hashlib
import json
from pathlib import Path

import pytest

from scripts.export_ui_answers import render as answers
from scripts.export_ui_demo import render as demo
from scripts.export_ui_home import OUT, SAID, check_said, quoted, render, trip

ROOT = Path(__file__).resolve().parent.parent
HOME = json.loads((ROOT / OUT).read_text(encoding="utf-8"))


def test_committed_file_matches_the_engine():
    assert (ROOT / OUT).read_text(encoding="utf-8") == render(), f"stale: run `make ui-contract` and commit {OUT}"


def test_the_requirements_are_those_of_the_example_report():
    report = json.loads(demo()["india-cs.json"])["results"][0]["report"]["criteria"]
    asked = {c["rule_id"]: c for c in report if c["verdict"] != "not_applicable"}
    assert [r["id"] for r in HOME["requirements"]] == list(asked)
    for r in HOME["requirements"]:
        same = asked[r["id"]]
        assert (r["verdict"], r["reason"], r["margin"]) == (same["verdict"], same["reason"], same["margin"])
        assert any(r["quote"] in c["quote"] for c in same["citations"])


def test_the_ielts_step_adds_up():
    ielts = HOME["ielts"]
    assert float(ielts["has"]) - float(ielts["asked"]) == float(ielts["margin"]) == 0.5


def test_each_city_misses_one_requirement_and_links_its_page():
    assert [t["city"] for t in HOME["trips"]] == ["Berlin", "Dresden", "Saarbrücken", "Munich"]
    for t in HOME["trips"]:
        missed = [r for r in t["rules"] if r["verdict"] == "does_not_meet"]
        assert len(missed) == (2 if t["early_deadline"] else 1), t["city"]
        assert t["url"].startswith("https://")


def test_every_page_a_stored_answer_names_has_its_sentence():
    named = {c["url"] for a in json.loads(answers()) for c in a["citations"]}
    assert named == HOME["said"].keys()


def test_the_sentences_behind_the_answers_are_the_ones_checked_on_the_pages():
    """CI has no crawled pages. After changing SAID, run the export where data/processed/chunks.jsonl exists (it stops on
    a sentence that is not on its page), then update this hash."""
    assert hashlib.sha256(json.dumps(SAID, sort_keys=True).encode()).hexdigest() == "5678a10473bbca320aaf5f467e8a1fab371672bbe68bb1af58e54bf0b4103bda"


def test_a_sentence_that_is_not_in_its_source_stops_the_export():
    with pytest.raises(ValueError, match="in no citation"):
        quoted({"rule_id": "aps", "citations": [{"quote": "Send the form.", "doc_id": "d"}]}, "Send the money.", {"d": {"url": "u"}})
    check_said({"d": "one two"}, [{"doc_id": "d", "text": "one\n"}, {"doc_id": "d", "text": "two"}])
    with pytest.raises(ValueError, match="not on the page"):
        check_said({"d": "two one"}, [{"doc_id": "d", "text": "one two"}])


def test_a_second_missing_requirement_stops_the_export():
    missed = [{"rule_id": r, "verdict": "does_not_meet", "reason": None} for r in ("aps", "vpd")]
    with pytest.raises(ValueError, match="expected only aps"):
        trip("Berlin", "x", "aps", missed, {})


def test_a_normal_deadline_that_is_not_open_stops_the_export():
    criteria = [{"rule_id": "aps", "verdict": "does_not_meet", "reason": None, "required": "", "citations": []},
                {"rule_id": "deadline_winter_early", "verdict": "does_not_meet", "reason": None, "required": "apply by 2026-11-15"},
                {"rule_id": "deadline_winter", "verdict": "unknown", "reason": "missing_fact", "required": "apply by 2027-05-15"}]
    with pytest.raises(ValueError, match="normal one is not open"):
        trip("Saarbrücken", "x", "aps", criteria, {})
