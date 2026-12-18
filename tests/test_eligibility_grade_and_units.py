"""Grade scale and credit-unit correctness (2026-12-04).

A grade must lie on its own scale; subject credits are compared only in ECTS and
never converted; the German-grade estimate is shown but never decides a rule."""

from decimal import Decimal as D

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from api.main import create_app
from eligibility.engine import check_eligibility, evaluate
from eligibility.grade import convert_grade
from eligibility.profile import Grade, Profile
from eligibility.rules import Rule, RuleSet

GRADE_MSG = "Your grade must lie between the lowest passing grade and the best grade."
CITE = {"doc_id": "de/x/y", "quote": "q"}
CORE = {"type": "min", "fact": "subject_credits.core_courses", "value": "60"}


def ev(check, **facts):
    rule = Rule.model_validate({"id": "r", "label": "l", "check": check, "citations": [CITE]})
    return evaluate(rule.check, Profile(**facts))


# --- the grade lies on its own scale ----------------------------------------------------
@pytest.mark.parametrize("obtained,best,passing", [
    ("100", "100", "50"), ("50", "100", "50"), ("75.5", "100", "50"),  # higher is better
    ("1.0", "1.0", "4.0"), ("4.0", "1.0", "4.0"), ("2.3", "1.0", "4.0"),  # lower is better
])
def test_grade_on_its_scale_is_accepted(obtained, best, passing):
    assert Grade(obtained=obtained, best=best, passing=passing).obtained == D(obtained)


@pytest.mark.parametrize("obtained,best,passing", [
    ("120", "100", "50"),  # above best: would pass Saarland's 75% rule
    ("40", "100", "50"),  # below passing
    ("8.1", "4", "2"),  # a 10-point CGPA typed with a 4-point scale
    ("0.7", "1.0", "4.0"),  # better than the best on a lower-is-better scale
    ("0", "0", "0"),  # best == passing: no scale at all
    ("4", "4", "4"),
])
def test_grade_off_its_scale_is_rejected(obtained, best, passing):
    with pytest.raises(ValidationError, match=GRADE_MSG):
        Grade(obtained=obtained, best=best, passing=passing)


def test_check_with_an_off_scale_grade_is_a_422_not_a_verdict(monkeypatch):
    import api.routes.eligibility as route
    from core.config import load_settings

    monkeypatch.setattr(route, "get_settings", load_settings)
    tc = TestClient(create_app())
    body = {"profile": {"grade": {"obtained": "120", "best": "100", "passing": "50"}},
            "country": "Germany", "intake": "winter", "starting_year": 2027, "as_of": "2027-05-01",
            "targets": ["saarland-university-m-sc-computer-science"], "profile_confirmed": True}
    r = tc.post("/eligibility/check", json=body)
    assert r.status_code == 422
    assert r.json()["detail"][0]["loc"] == ["body", "profile", "grade"]  # the form puts it beside the grade box
    assert GRADE_MSG in r.text and "120" not in str(r.json()["detail"])  # not r.text: the random request id can hold "120"


# --- the converter --------------------------------------------------------------------
@pytest.mark.parametrize("best,passing", [("10", "5"), ("100", "50"), ("1.0", "4.0"), ("4", "1")])
def test_conversion_endpoints_monotonic_and_bounded(best, passing):
    best, passing = D(best), D(passing)
    assert convert_grade(best, passing, best).german == 1
    assert convert_grade(best, passing, passing).german == 4
    steps = [passing + (best - passing) * D(i) / 20 for i in range(21)]  # passing -> best
    german = [convert_grade(best, passing, g).german for g in steps]
    assert all(D(1) <= g <= D(4) for g in german)
    assert german == sorted(german, reverse=True)  # a better grade never gives a worse estimate


@pytest.mark.parametrize("best,passing,obtained,shown", [
    ("10", "5", "8.1", "2.14"),  # exact: 1 + 3 * 1.9 / 5
    ("12", "1", "11", "1.28"),  # 1.2727...: rounded toward the worse grade, never 1.27
    ("10", "5", "10", "1.00"),
    ("1.0", "4.0", "4.0", "4.00"),
])
def test_shown_estimate_is_two_decimals_rounded_toward_the_worse_grade(best, passing, obtained, shown):
    r = convert_grade(D(best), D(passing), D(obtained))
    assert str(r.german_rounded) == shown and r.german_rounded >= r.german


# --- subject credits only in ECTS -----------------------------------------------------
def test_non_ects_subject_credits_are_never_compared():
    r = ev(CORE, credit_unit="other", subject_credits={"core_courses": D(160)})
    assert r.verdict == "unknown" and r.reason == "credits_not_ects" and r.margin is None


def test_subject_credits_without_a_unit_are_missing():
    r = ev(CORE, subject_credits={"core_courses": D(60)})
    assert r.verdict == "unknown" and r.reason == "missing_fact"


@pytest.mark.parametrize("credits,verdict", [("60", "meets"), ("59.5", "does_not_meet"), ("75", "meets")])
def test_ects_subject_credits_compare_as_before(credits, verdict):
    assert ev(CORE, credit_unit="ECTS", subject_credits={"core_courses": D(credits)}).verdict == verdict


def test_unit_guard_does_not_touch_total_credits():
    assert ev({"type": "min", "fact": "total_credits", "value": "180"},
              credit_unit="other", total_credits=D(200)).verdict == "meets"  # rules route that one themselves


def test_report_tells_the_student_the_university_converts():
    rules = RuleSet.model_validate({
        "slug": "x", "record_sha256": "0" * 64,
        "rules": [{"id": "core", "label": "60 ECTS core courses", "check": CORE, "citations": [CITE],
                   "severity": "hard"}]})
    report = check_eligibility(Profile(credit_unit="other", subject_credits={"core_courses": D(160)}), rules, False)
    c = report.criteria[0]
    assert c.verdict == "unknown" and c.reason == "credits_not_ects"
    assert report.headline != "likely_eligible"
    assert "converts your credits" in (c.action or "")


def test_report_asks_for_the_unit_when_credits_are_given_without_one():
    rules = RuleSet.model_validate({
        "slug": "x", "record_sha256": "0" * 64,
        "rules": [{"id": "core", "label": "60 ECTS core courses", "check": CORE, "citations": [CITE],
                   "severity": "hard"}]})
    given = check_eligibility(Profile(subject_credits={"core_courses": D(60)}), rules, False).criteria[0]
    assert given.reason == "missing_fact" and given.action == "Give the unit of your credits (ECTS or another unit): 60 ECTS core courses."
    absent = check_eligibility(Profile(credit_unit="ECTS"), rules, False).criteria[0]
    assert absent.action == "Provide the missing fact for: 60 ECTS core courses."


# --- the estimate in the check response -----------------------------------------------
def test_check_response_carries_the_estimate_as_strings_and_null_without_a_grade(monkeypatch):
    import api.routes.eligibility as route
    from core.config import load_settings

    monkeypatch.setattr(route, "get_settings", load_settings)
    tc = TestClient(create_app())
    body = {"profile": {"grade": {"obtained": "8.1", "best": "10", "passing": "5"}},
            "country": "Germany", "intake": "winter", "starting_year": 2027, "as_of": "2027-05-01",
            "targets": ["saarland-university-m-sc-computer-science"], "profile_confirmed": True}
    est = tc.post("/eligibility/check", json=body).json()["grade_estimate"]
    assert est["german"] == "2.14" and est["german_rounded"] == "2.14" and est["estimate"] is True
    assert est["formula"] == "1 + 3 * (best - obtained) / (best - passing)"
    assert tc.post("/eligibility/check", json={**body, "profile": {}}).json()["grade_estimate"] is None



def test_an_estimate_that_overflows_is_dropped_never_the_check(monkeypatch):
    import api.routes.eligibility as route
    from core.config import load_settings

    monkeypatch.setattr(route, "get_settings", load_settings)
    tc = TestClient(create_app())
    body = {"profile": {"grade": {"obtained": "0", "best": "9E+999999", "passing": "-9E+999999"}},
            "country": "Germany", "intake": "winter", "starting_year": 2027, "as_of": "2027-05-01",
            "targets": ["saarland-university-m-sc-computer-science"], "profile_confirmed": True}
    r = tc.post("/eligibility/check", json=body)
    assert r.status_code == 200 and r.json()["grade_estimate"] is None and r.json()["results"][0]["report"]


@pytest.mark.parametrize("grade", [
    {"obtained": "120", "best": "100", "passing": "150"},  # best 100 but lower is better: not a percentage
    {"obtained": "0.001", "best": "0", "passing": "0.001"},  # best 0: no percentage at all
])
def test_percent_of_best_is_unknown_unless_higher_is_better(grade):
    r = ev({"type": "min", "fact": "grade.percent_of_best", "value": "75"}, grade=grade)
    assert r.verdict == "unknown" and r.reason == "missing_fact"


def test_a_parsed_off_scale_grade_is_dropped_not_the_whole_draft():
    import json

    from eligibility.parse import parse_profile

    class OneReply:
        calls = 0

        def complete(self, messages, json_mode=False):
            self.calls += 1
            return json.dumps({"profile": {"degree_country": "India",
                                           "grade": {"obtained": "8.1", "best": "4", "passing": "2"}},
                               "spans": {"degree_country": "studied in India", "grade": "CGPA 8.1 out of 4"}})

    llm = OneReply()
    p = parse_profile("I studied in India, CGPA 8.1 out of 4.", llm)
    assert p.draft.grade is None and p.draft.degree_country == "India"
    assert "grade" in p.dropped and "grade" in p.missing and llm.calls == 1  # no repair call spent on it
