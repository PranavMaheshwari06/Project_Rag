"""Coverage pointer for refused questions (no LLM). A question that names a German university outside the
registry, or another country, gets a short fixed note with official links instead of the bare refusal sentence.
The answer stays refused, so the refusal numbers keep their meaning.

Two rules, by what a false hit costs. `detect_scope` is wide: it only rewords a refusal that already happened.
`clear_scope` is narrow: it refuses before any search or model call, so a name that is only the student's own
background ("my degree is from the UK") must not match."""

import re
from collections.abc import Callable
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

# German universities the long tail will add first; a name here is "not covered yet" until it is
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

# the student's own background, and phrases that only look like a university's name: a note about them is wrong.
# Every form is anchored to the student or the qualification, because a bare
# "from X" or "studied at X" is often the thing being asked about
OWN_PLACE = rf"(?:{COUNTRIES}|american|british|uk|usa?)\b"
# an institution as one writes one's own ("Mumbai University", "the University of Delhi"). No verb or full stop
# inside, so a match does not run on into the question
OWN_SCHOOL = (r"(?:(?!(?:to|for|and|do|does|is|can|i)\b)[\w'-]+ ){0,3}?"
              r"(?:university|universit(?:ä|ae)t|college|institute|hochschule)(?: of(?: [\w-]+){1,2})?")
OWN = rf"(?:the |a |an )?(?:{OWN_PLACE}|{OWN_SCHOOL})"
OWN_BACKGROUND = (
    # "my degree is from Mumbai University", "a bachelor's from the UK", "I am from ..."
    r"\b(?:i am|i'm|degree(?: is| was)?|bachelor'?s?(?: degree)?(?: is| was)?|diploma|graduated?|transcripts?)"
    rf" from {OWN}"
    # "I studied at the University of Delhi", "I did my bachelor's at Anna University"
    rf"|\bi (?:have )?(?:studied|graduated|did|finished|completed)(?: [\w'-]+){{0,3}}? (?:at|in|from) {OWN}"
    # a past offer abroad: "I was admitted for a master's in the UK" (w31), "I got an offer from a US university"
    rf"|\bi (?:was|got|had|have been) (?:admitted|accepted|offered|an offer)(?: [\w'-]+){{0,4}}? (?:in|to|from|at|by) (?:the |an? )?{OWN_PLACE}"
    # "I have a US bachelor's", "I am a US citizen", "my UK transcripts"
    rf"|\b(?:i have|i hold|i am|i'm|my)(?: an?)? {OWN_PLACE}"
    r" (?:bachelor'?s?|degree|diploma|citizen|passport|national|transcripts?)\b"
    # "I live in France", not "can I live in France"
    r"|(?<!can )(?<!could )(?<!should )\bi(?: am|'m)? (?:currently )?(?:live|living|based|working|studying) in "
    rf"(?:the )?{OWN_PLACE}"
    # not a university's name
    r"|\bgerman (?:university|universities|uni)\b(?! (?:of|in)\b)|\buni[- ]assist\b"
    r"|\buniversity entrance qualification\b")

# German university cities outside the registry
# A fixed list: a university missing here is answered as if the rule did not exist, so add its city
CITY = (r"(?:hamburg|k(?:ö|oe)ln|cologne|bonn|t(?:ü|ue)bingen|mannheim|heidelberg|freiburg|g(?:ö|oe)ttingen"
        r"|m(?:ü|ue)nster|frankfurt|w(?:ü|ue)rzburg|erlangen|n(?:ü|ue)rnberg|nuremberg|hann?over|bremen|kiel|leipzig"
        r"|jena|halle|magdeburg|rostock|greifswald|potsdam|chemnitz|passau|regensburg|konstanz|ulm|augsburg"
        r"|bayreuth|bamberg|marburg|gie(?:ß|ss)en|mainz|trier|siegen|paderborn|bielefeld|bochum|dortmund|duisburg"
        r"|essen|d(?:ü|ue)sseldorf|wuppertal|braunschweig|oldenburg|osnabr(?:ü|ue)ck|kassel|kaiserslautern"
        r"|l(?:ü|ue)beck|hohenheim|ilmenau|fulda|deggendorf|ingolstadt|reutlingen|esslingen|cottbus|freiberg)")
# an uncovered university by name. Some names carry a covered city ("LMU Munich"), so the match is removed before
# looking for a covered university.
UNCOVERED_NAME = (rf"\b(?:university of|universit(?:ä|ae)t|uni|tu|hochschule) {CITY}\b"
                  rf"|\b{CITY} (?:university|universit(?:ä|ae)t|uni)\b|\b(?:fau|rptu|ovgu|tuhh)\b"
                  r"|\bhochschule (?:münchen|munich|darmstadt)\b|\b(?:munich|darmstadt) university of applied sciences"
                  r"|\blmu(?: munich| münchen)?\b|\bludwig.maximilian\w*|\bhumboldt.universit\w*(?: zu)?(?: berlin)?"
                  r"|\b(?:fu|hu) berlin\b|\bfreie universit\w*(?: berlin)?")
# an uncovered university that is only where the student comes from: "my bachelor's from X", "the course at X"
OWN_UNIVERSITY = (r"\b(?:bachelor(?:'?s)?|my degree|exchange(?: semester)?|language course|studied|graduated|taken|took)"
                  rf"(?: [\w'-]+){{0,3}}? (?:from|at) (?:the )?(?:{UNCOVERED_NAME})")
# a bare city counts only where the sentence uses it as a university
CITY_ASKS = rf"\bdoes {CITY} (?:want|require|need|ask|accept)\b"  # also a city office, so it needs a study word
STUDY = r"\b(?:master|msc|ects|gre|gpa|ielts|toefl)"
# another country as the destination: "to study in X", "for a master's in X", "does X want".
# Only a field of study may stand in between: any looser and "a master's in AI while living in the US" matches
FIELD = r"(?: (?:computer science|data science|informatics|cs|ai|artificial intelligence|machine learning))"
# "Masters at Hamburg", or typed like a search: "Mannheim data science masters"
MASTER_AT_CITY = (rf"\b(?:master(?:'?s)?|msc|program(?:me)?) at {CITY}\b"
                  rf"|^{CITY}(?:{FIELD})? (?:master'?s?|msc|admission|deadline)\b")
ABROAD = rf"(?:the )?(?:{COUNTRIES}|uk|usa?)\b"
DESTINATION = (rf"\bto study{FIELD}? in {ABROAD}"
               rf"|\bfor(?: an?)?{FIELD}? (?:master'?s?|msc)(?: degree| program(?:me)?)?(?: in{FIELD})? in {ABROAD}"
               rf"|\bdoes {ABROAD} (?:want|require|need|ask|charge)\b"
               # typed like a search: "masters in computer science in X", "data science masters fees in X"
               rf"|^(?:study|(?:{FIELD[4:-1]} )?(?:master'?s?|msc|ms)(?: in{FIELD})?(?: [a-z]+)?) in {ABROAD}(?!.*\b(?:i|my)\b)")
# life in Germany or the student's past, whatever country the question names
NOT_ABROAD = (rf"{GERMANY}|uni-?assist|residence permit|exchange|erasmus|semester|travel"
              r"|\bi(?:'ve| have)? (?:did|took|taken|went|came|moved|applied|studied|finished|completed)\b")

MESSAGES = {
    "uncovered_university": (
        "I'm not sure about this one: that university isn't covered here yet. Kindly refer to the official "
        f"programme database: {DAAD_PROGRAMMES_URL}. The general German rules (APS, uni-assist, visa) still apply."),
    # true whether the country is the target or only the student's background, so no rule has to guess which
    "other_country": (
        "I don't have information on studying outside Germany. This assistant covers English-taught master's "
        "programmes in Germany only, so please refer to that country's official education and immigration pages. "
        "If you are asking about applying to Germany, name the university or programme and I will look it up in "
        "the official pages I cover."),
}
GERMANY_LINK = "de/rules/daad-requirements-overview"  # for the "applying to Germany" reading of the message


def _without_own_background(rule: Callable[[str], Scope | None], query: str) -> Scope | None:
    # spacing is folded as the answer cache folds it, so spacing alone cannot change what a rule says
    query = " ".join(query.split()).replace("\u2019", "'")
    if rule(query) is None:
        return None
    # the cut only ever takes a scope away: the words cut ("German universities", TUM) may be what kept one away
    return rule(re.sub(OWN_BACKGROUND, " ", query, flags=re.IGNORECASE))


def clear_scope(query: str) -> Scope | None:
    """The scope only when the question is plainly about it."""
    return _without_own_background(_strict_scope, query)


def detect_scope(query: str) -> Scope | None:
    return _without_own_background(_wide_scope, query)


def _strict_scope(query: str) -> Scope | None:
    text = re.sub(OWN_UNIVERSITY, " ", query.lower())
    rest = re.sub(UNCOVERED_NAME, " ", text)
    if any(re.search(p, rest) for p in UNIVERSITIES.values()):
        return None  # a covered university is asked about too
    if rest != text or re.search(MASTER_AT_CITY, text) or (re.search(CITY_ASKS, text) and re.search(STUDY, text)):
        return "uncovered_university"
    if re.search(DESTINATION, text) and not re.search(NOT_ABROAD, text):
        return "other_country"
    return None


def _wide_scope(query: str) -> Scope | None:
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


def coverage_note(query: str, settings: Settings, scope: Scope | None = None) -> CoverageNote | None:
    """`scope` is given when `clear_scope` is what refused: the wide rule need not recognise the same question."""
    scope = scope or detect_scope(query)
    if scope is None:
        return None
    urls = _registry_urls(settings.paths.registry_path)
    if scope == "uncovered_university":
        links = [Link(title="DAAD international programmes database", url=DAAD_PROGRAMMES_URL)]
        links += [Link(title=title, url=urls[rid]) for rid, title in REGISTRY_LINKS.items() if rid in urls]
    else:  # German pages only: another country's portal is that country's to name
        links = [Link(title=REGISTRY_LINKS[GERMANY_LINK], url=urls[GERMANY_LINK])] if GERMANY_LINK in urls else []
    return CoverageNote(scope=scope, message=MESSAGES[scope], links=links)
