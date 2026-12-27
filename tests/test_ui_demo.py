"""frontend/src/generated/demo/*.json are real engine responses the UI shows while the server sleeps: they must match what
/eligibility/check sends now, and the TUM report must keep its agreed verdicts."""

import json
from pathlib import Path

from api.routes.eligibility import CheckResponse
from scripts.export_ui_demo import OUT, REQUEST, render

ROOT = Path(__file__).resolve().parent.parent


def test_committed_demos_match_the_route():
    committed = {p.name: p.read_text(encoding="utf-8") for p in (ROOT / OUT).glob("*.json")}
    assert committed == render(), "stale: run `make ui-contract` and commit frontend/src/generated/demo"


def test_demo_is_a_valid_response_for_a_fixed_date():
    response = CheckResponse.model_validate_json(render()["india-cs.json"])
    assert REQUEST["as_of"] == "2026-12-01"
    assert response.request_id == "demo"
    assert [r.slug for r in response.results] == REQUEST["targets"]
    assert all(r.status == "checked" for r in response.results)


def test_demo_keeps_the_acceptance_case_for_tum():
    tum = json.loads(render()["india-cs.json"])["results"][0]["report"]
    assert tum["headline"] == "needs_information_or_review"
    assert tum["readiness"]["headline"] == "items_still_needed"
    assert tum["finance"]["headline"] == "needs_information_or_review"
    got = {c["rule_id"]: (c["verdict"], c["reason"]) for c in tum["criteria"] if c["verdict"] != "not_applicable"}
    meets, by_student, by_university = ("meets", None), ("unknown", "missing_fact"), ("unknown", "university_review")
    assert got == {"gre_or_gate": meets, "vpd": meets, "deadline_winter": meets, "english": meets,
                   "aps": ("does_not_meet", None), "blocked_account_first_year": by_student,
                   "degree": by_university, "aptitude_assessment": by_university}


def test_every_demo_programme_has_a_name_and_its_official_page():
    names = json.loads(render()["programmes.json"])
    assert set(REQUEST["targets"]) <= names.keys()
    assert all(n["university"] and n["programme"] and n["url"].startswith("https://") for n in names.values())
    assert len({n["url"] for n in names.values()}) == len(names)


def test_the_home_page_example_is_the_missing_certificate_with_its_page():
    proof = json.loads(render()["proof.json"])
    report = json.loads(render()["india-cs.json"])["results"][0]["report"]
    aps = next(c for c in report["criteria"] if c["rule_id"] == "aps")
    assert aps["verdict"] == "does_not_meet"
    assert (proof["label"], proof["quote"]) == (aps["label"], aps["citations"][0]["quote"])
    assert proof["url"].startswith("https://www.cit.tum.de/")
