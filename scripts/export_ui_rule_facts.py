"""Write frontend/src/generated/rule-facts.json: programme slug -> rule id -> the profile facts the rule reads, in the
order it reads them. The report uses it to name the open question behind a "missing" result: the same rule id reads
different facts at each university, so the page must not guess. No verdict and no value is in it. Left out: the credit
unit a subject-credits rule also needs, because the form asks for no subject credits.
tests/test_ui_rule_facts.py fails when stale.

Usage: export_ui_rule_facts.py (or `make ui-contract`)."""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from core.config import load_settings  # noqa: E402
from eligibility.finance import load_finance  # noqa: E402
from eligibility.rules import (  # noqa: E402
    BlockedAccount,
    Check,
    Deadline,
    Group,
    In,
    Maximum,
    MaxAge,
    Minimum,
    NotPublished,
    UniversityReview,
    When,
    load_ruleset,
)

OUT = "frontend/src/generated/rule-facts.json"


def facts(check: Check) -> list[str]:
    """Dotted profile paths, repeats included; a document is named by its key ("documents.vpd")."""
    if isinstance(check, When):
        return facts(check.when) + facts(check.then)
    if isinstance(check, Group):
        return [f for child in check.children for f in facts(child)]
    if isinstance(check, BlockedAccount):
        return ["funds"]
    if isinstance(check, In) and check.fact == "documents":
        return [f"documents.{v}" for v in check.values]
    if isinstance(check, (Minimum, Maximum, In, MaxAge)):
        return [check.fact]
    if isinstance(check, (Deadline, NotPublished, UniversityReview)):
        return []
    raise TypeError(f"a check type this export does not know: {type(check).__name__}")


def rules_by_programme() -> dict[str, list]:
    settings = load_settings()
    finance = load_finance(settings.resolve(settings.paths.finance_rules_path)).rules
    slugs = sorted(p.stem for p in settings.resolve(settings.paths.rules_dir).glob("*.json"))
    return {slug: load_ruleset(settings, slug)[0].rules + finance for slug in slugs}


def render() -> str:
    out = {}
    for slug, rules in rules_by_programme().items():
        # every language test is one question of the form, whichever test and part the rule names
        read = {r.id: list(dict.fromkeys("language" if f.startswith("language.") else f for f in facts(r.check))) for r in rules}
        out[slug] = {rule_id: found for rule_id, found in read.items() if found}
    return json.dumps(out, indent=1, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    (ROOT / OUT).write_text(render(), encoding="utf-8")
    print(f"wrote {OUT}")
