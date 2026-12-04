"""data/eligibility/countries.json is the Check form's country list. The engine compares a rule's country names
literally, so every country the data names must be selectable under a spelling the rule holds."""

import json
import unicodedata
from pathlib import Path

from scripts.export_ui_countries import OUT, SOURCE, render

ROOT = Path(__file__).resolve().parent.parent
COUNTRIES = json.loads((ROOT / SOURCE).read_text(encoding="utf-8"))
GROUPS = json.loads((ROOT / "data/eligibility/country_groups.json").read_text(encoding="utf-8"))
# other spellings the university pages use; the group aliases cover the rest (uk, usa, england, ...)
PAGE_SPELLINGS = {
    "the bahamas": "Bahamas",
    "antigua & barbuda": "Antigua and Barbuda",
    "trinidad & tobago": "Trinidad and Tobago",
    "st kitts and nevis": "Saint Kitts and Nevis",
    "saint kitts & nevis": "Saint Kitts and Nevis",
    "st lucia": "Saint Lucia",
    "st vincent and the grenadines": "Saint Vincent and the Grenadines",
    "saint vincent": "Saint Vincent and the Grenadines",
}


def _country_checks(node):
    if isinstance(node, dict):
        if node.get("type") == "in" and node.get("fact") in ("citizenships", "degree_country", "school_country", "visa_country"):
            yield [v for v in node["values"] if not v.startswith("@")]
        for child in node.values():
            yield from _country_checks(child)
    elif isinstance(node, list):
        for child in node:
            yield from _country_checks(child)


def _sort_key(name: str) -> str:
    return unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().casefold()


def test_committed_export_matches_the_source():
    assert (ROOT / OUT).read_text(encoding="utf-8") == render(), "stale: run `make ui-contract` and commit the file"
    assert json.loads(render()) == COUNTRIES


def test_list_is_sorted_and_unique():
    assert len(COUNTRIES) > 190
    assert COUNTRIES == sorted(set(COUNTRIES), key=_sort_key)


def test_every_group_and_alias_name_is_selectable():
    named = {m for g in GROUPS["groups"].values() for m in g["members"] + g["uncertain"]} | set(GROUPS["aliases"].values())
    assert not named - set(COUNTRIES)


def test_every_rule_country_is_selectable_under_a_spelling_that_rule_holds():
    files = [*(ROOT / "data/eligibility/rules").glob("*.json"), ROOT / "data/eligibility/finance.json"]
    checks = [(f.name, values) for f in files for values in _country_checks(json.loads(f.read_text(encoding="utf-8")))]
    assert len(checks) > 10
    spellings = GROUPS["aliases"] | PAGE_SPELLINGS
    for name, values in checks:
        for value in values:
            listed = spellings.get(value.casefold(), value)
            assert listed in COUNTRIES, f"{name}: {value!r} cannot be selected"
            assert listed in values, f"{name}: the form sends {listed!r}, the rule only holds {value!r}"
