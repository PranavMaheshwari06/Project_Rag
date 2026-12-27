"""frontend/src/generated/rule-facts.json tells the report which open question is behind a "missing" result. If a fact is
absent from it, the report cannot name the question; so for each `missing_fact` of the real engine, on the profiles
below, at least one listed fact must still be open."""

import itertools
from datetime import date
from pathlib import Path

import pytest

from eligibility.engine import Target, evaluate, resolve
from eligibility.profile import Profile
from scripts.export_ui_rule_facts import OUT, facts, render, rules_by_programme

ROOT = Path(__file__).resolve().parent.parent

COUNTRY = [{}, {"degree_country": "India"}, {"degree_country": "India", "citizenships": ["India"], "school_country": "India", "visa_country": "India"},
           {"degree_country": "Spain", "citizenships": ["Spain"]}]
ENGLISH = [{}, {"language": []}, {"language": [{"test": "IELTS", "overall": "5.5"}]}, {"language": [{"test": "CAE"}]}]
TESTS = [{}, {"gre": "none"}, {"gre": {"quant": "166"}}, {"gre": "none", "gate": {"paper": "CS"}}]
REST = [{}, {"total_credits": "180"}, {"credit_unit": "ECTS", "documents": ["vpd"], "funds": []}]


def test_committed_file_matches_the_rules():
    assert (ROOT / OUT).read_text(encoding="utf-8") == render(), "stale: run `make ui-contract`"


def _open(profile: Profile, fact: str) -> bool:
    if fact == "funds" or fact.startswith("documents."):
        return getattr(profile, fact.split(".")[0]) is None
    return resolve(profile, fact) is None


@pytest.mark.parametrize("intake", ["winter", "summer"])
def test_every_missing_fact_names_a_fact_that_is_really_missing(intake):
    target = Target(as_of=date(2026, 12, 1), intake=intake, starting_year=2027)
    programmes = rules_by_programme()
    seen = 0
    for parts in itertools.product(COUNTRY, ENGLISH, TESTS, REST):
        profile = Profile(**{k: v for part in parts for k, v in part.items()})
        for slug, rules in programmes.items():
            for rule in rules:
                if evaluate(rule.check, profile, target=target).reason != "missing_fact":
                    continue
                seen += 1
                assert any(_open(profile, f) for f in facts(rule.check)), (slug, rule.id, parts)
    assert seen > 1000
