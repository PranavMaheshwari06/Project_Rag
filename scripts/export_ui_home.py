"""Write frontend/src/generated/home.json: every result and quoted sentence the home page shows. The results are real POST
/eligibility/check responses for the synthetic example applicant, so the page can show them while the server sleeps. The
page may cut a quoted sentence shorter, never reword it: each one must be part of a citation the engine returned. The
sentences behind the stored answers are compared with the crawled pages where those exist (they are not in the public
repository). tests/test_ui_home.py fails when the file is stale.

Usage: export_ui_home.py (or `make ui-contract`)."""

import json
import logging
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from unittest.mock import patch  # noqa: E402

from fastapi.testclient import TestClient  # noqa: E402

from api.main import create_app  # noqa: E402
from core.config import load_settings  # noqa: E402
from scripts.export_ui_demo import PROFILE, REQUEST  # noqa: E402
from scripts.export_ui_sources import render as sources  # noqa: E402

OUT = "frontend/src/generated/home.json"
CHUNKS = "data/processed/chunks.jsonl"
TUM = "tum-m-sc-informatics"
# the cities where the example applicant misses exactly one requirement: city -> programme and that requirement
TRIPS = {"Berlin": ("tu-berlin-m-sc-computer-science", "suitability_form"),
         "Dresden": ("tu-dresden-m-sc-computer-science", "aps"),
         "Saarbrücken": ("saarland-university-m-sc-data-science-and-artificial-intelligence", "aps"),
         "Munich": (TUM, "aps")}
# the part of the official sentence shown for each TUM requirement; None = the whole sentence
SHOWN = {
    "degree": None,
    # the example applicant meets this one through GATE, not through the GRE sentence cited first
    "gre_or_gate": "Alternatively, students can submit a scorecard of the Indian GATE test (Computer Science; for M.Sc. CSE "
                   "the Mechanical Engineering Test will also be accepted). The minimal qualifying score of the respective "
                   "year is necessary.",
    "english": "IELTS Academic with a minimum overall band score of 6.5.",
    "aptitude_assessment": None,
    "aps": None,
    "vpd": None,
    "deadline_winter": None,
    "blocked_account_first_year": None,
}
# the sentence behind each page that a stored answer (answers.json) names
FEE = "The APS processing fee is non-refundable once paid, regardless of the outcome of the verification procedure."
SAID = {"de/rules/aps-india-home": FEE, "de/rules/aps-india-faqs": FEE,
        "de/rules/aps-india-leaflet-graduates-2026": f"The verification fee amounts to 18,000/- INR. {FEE}",
        "de/rwth/ds-msc/application": "For an IELTS test, note that it must be the academic IELTS test, not the general IELTS test.",
        "de/rules/foreign-office-blocked-account": "If your visa application was rejected, the rejection notice is sufficient "
                                                   "to lift the blocking notice."}


def quoted(criterion: dict, part: str | None, docs: dict) -> dict:
    """The sentence as shown and its page; stops when the engine no longer cites it."""
    for c in criterion["citations"]:
        if part is None or part in c["quote"]:
            return {"quote": part or c["quote"], "url": docs[c["doc_id"]]["url"]}
    raise ValueError(f"{criterion['rule_id']}: the shown sentence is in no citation")


def check_said(said: dict[str, str], chunks: list[dict]) -> None:
    pages: dict[str, str] = {}
    for c in chunks:
        pages[c["doc_id"]] = f"{pages.get(c['doc_id'], '')} {c['text']}"
    for doc, quote in said.items():
        if quote not in " ".join(pages.get(doc, "").split()):
            raise ValueError(f"not on the page {doc}: {quote}")


def trip(city: str, slug: str, missing: str, criteria: list[dict], docs: dict) -> dict:
    # "not_published" only says that no minimum exists: it asks nothing of the applicant
    asked = [c for c in criteria if c["verdict"] not in ("not_applicable", "not_published")]
    failed = {c["rule_id"]: c for c in asked if c["verdict"] == "does_not_meet"}
    early = failed.pop("deadline_winter_early", None)  # a missed early date is no gap: the normal one is open
    if list(failed) != [missing]:
        raise ValueError(f"{slug}: expected only {missing} to be missing, got {list(failed)}")
    day = lambda c: c["required"].removeprefix("apply by ")  # noqa: E731
    normal = next(c for c in asked if c["rule_id"] == "deadline_winter") if early else None
    if normal and normal["verdict"] != "meets":
        raise ValueError(f"{slug}: the early deadline is missed and the normal one is not open: {normal['verdict']}")
    return {"city": city, "slug": slug, "missing": missing, "url": quoted(failed[missing], None, docs)["url"],
            "early_deadline": {"missed": day(early), "open": day(normal)} if early else None,
            "rules": [{k: c[k] for k in ("verdict", "reason")} for c in asked]}


def render() -> str:
    docs = json.loads(sources())["docs"]
    profile = json.loads((ROOT / PROFILE).read_text(encoding="utf-8"))
    # a fresh settings copy: the shared cached one may point at test fixtures
    with patch("api.routes.eligibility.get_settings", load_settings):
        client = TestClient(create_app())
        r = client.post("/eligibility/check", json={"profile": profile, **REQUEST, "targets": [s for s, _ in TRIPS.values()]})
        r.raise_for_status()
        listed = client.get("/programmes")
        listed.raise_for_status()
    reports = {x["slug"]: x["report"]["criteria"] for x in r.json()["results"]}
    tum = [c for c in reports[TUM] if c["verdict"] != "not_applicable"]
    if [c["rule_id"] for c in tum] != list(SHOWN):
        raise ValueError(f"the requirements of {TUM} changed: {[c['rule_id'] for c in tum]}")
    if (ROOT / CHUNKS).exists():
        with (ROOT / CHUNKS).open(encoding="utf-8") as f:
            check_said(SAID, [json.loads(line) for line in f])
    english = next(c for c in tum if c["rule_id"] == "english")
    pages = next(p["source_doc_ids"] for p in listed.json()["programmes"] if p["slug"] == TUM)
    body = {
        "as_of": REQUEST["as_of"],  # the deadline results hold for this day
        "pages": len(docs),
        "trips": [trip(city, slug, missing, reports[slug], docs) for city, (slug, missing) in TRIPS.items()],
        "tum_pages": [docs[d]["url"] for d in pages],
        "ielts": {"asked": english["required"].removeprefix(">= "), "has": profile["language"][0]["overall"], "margin": english["margin"]},
        "requirements": [{"id": c["rule_id"], "verdict": c["verdict"], "reason": c["reason"], "margin": c["margin"],
                          **quoted(c, SHOWN[c["rule_id"]], docs)} for c in tum],
        "said": {docs[d]["url"]: quote for d, quote in SAID.items()},
    }
    return json.dumps(body, indent=2, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    logging.disable(logging.INFO)  # the app logs each request; only the summary line matters here
    (ROOT / OUT).write_text(render(), encoding="utf-8")
    print(f"wrote {OUT}")
