"""Coverage pointer for refused questions (no LLM). A question that names a German university outside the
registry, or another country, gets a short fixed note with official links instead of the bare refusal sentence.
The answer stays refused, so the refusal numbers keep their meaning."""

import re
from functools import lru_cache
from pathlib import Path

from core.config import Settings
from ingestion.registry import load_registry
from retrieval.filters import OTHER_INSTITUTIONS, UNIVERSITIES
from schemas.answer import CoverageNote, Link, Scope

# checked live on 2026-11-30; the one link not taken from sources/registry.yaml
DAAD_PROGRAMMES_URL = "https://www2.daad.de/deutschland/studienangebote/international-programmes/en/"
# registry id -> link title, in display order
REGISTRY_LINKS = {"de/rules/daad-requirements-overview": "DAAD: requirements for studying in Germany",
                  "de/rules/uni-assist-apply-in-6-steps": "uni-assist: apply in 6 steps"}

# ponytail: German universities the long tail will add first; a name here is "not covered yet" until it is
LONG_TAIL = r"\bbonn\b|t(ü|ue)bingen|mannheim|heidelberg"
# an institution word next to a capitalised name ("Universität Hamburg", "University of Cologne", "Leipzig
# University"), so "does the university need ..." does not count
INSTITUTION = (r"\b(Universit\w*|Hochschule|Uni)\s+(of\s+)?[A-ZÄÖÜ]"
               r"|\b[A-ZÄÖÜ][\wäöüß-]+\s+(University|Universität|Hochschule)\b")
# study destinations, not home countries: "my degree is from India" must not trip it. Case-sensitive acronyms,
# so the pronoun "us" never matches.
COUNTRIES = (r"netherlands|holland|united kingdom|britain|england|scotland|ireland|united states|america\b|canada"
             r"|australia|new zealand|france|austria|switzerland|sweden|denmark|finland|norway|italy|spain")
ACRONYMS = r"\b(UK|US|USA)\b"
GERMANY = r"german|deutschland"

MESSAGES = {
    "uncovered_university": (
        "I'm not sure about this one: that university isn't covered here yet. Kindly refer to the official "
        f"programme database: {DAAD_PROGRAMMES_URL}. The general German rules (APS, uni-assist, visa) still apply."),
    "other_country": ("I'm not sure about this one: I only cover studying in Germany. Kindly check that country's "
                      "official sources."),
}


def detect_scope(query: str) -> Scope | None:
    text = query.lower()
    covered = any(re.search(p, text) for p in UNIVERSITIES.values())
    if (re.search(OTHER_INSTITUTIONS, text) or re.search(LONG_TAIL, text)
            or (re.search(INSTITUTION, query) and not covered)):
        return "uncovered_university"
    if not covered and not re.search(GERMANY, text) and (re.search(COUNTRIES, text) or re.search(ACRONYMS, query)):
        return "other_country"
    return None


@lru_cache(maxsize=4)
def _registry_urls(path: str) -> dict[str, str]:
    return {e.id: str(e.url) for e in load_registry(Path(path))}


def coverage_note(query: str, settings: Settings) -> CoverageNote | None:
    scope = detect_scope(query)
    if scope is None:
        return None
    links = []
    if scope == "uncovered_university":
        urls = _registry_urls(settings.paths.registry_path)
        links = [Link(title="DAAD international programmes database", url=DAAD_PROGRAMMES_URL)]
        links += [Link(title=title, url=urls[rid]) for rid, title in REGISTRY_LINKS.items() if rid in urls]
    return CoverageNote(scope=scope, message=MESSAGES[scope], links=links)
