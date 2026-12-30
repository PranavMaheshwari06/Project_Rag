"""POST /next-steps: the planner. Deterministic, no LLM, no profile: it takes the programmes, the intake and the
requirement ids the eligibility report left unmet or unknown, and returns ordered, cited steps from the rule
files (gaps, deadlines) and the registry's stage pages. A date is given only when a reviewed rule publishes one
for that intake and year; a step several programmes share is listed once, naming them."""

import json
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field

from api.limits import limit_any
from api.middleware.logging_mw import trace
from core.config import get_settings
from core.exceptions import BadRequestError
from eligibility.rules import Deadline, Rule, load_ruleset
from ingestion.registry import Stage, load_registry

router = APIRouter()
STAGES: list[Stage] = ["before_applying", "visa_document", "visa_funds", "arrival", "after_graduation"]
KINDS = ["requirement", "deadline", "page"]  # order inside a stage
NO_DATE = "no date published"
BY_GROUP = "depends on citizenship or degree country: the source gives one date per group"
SLUG_MAX = 100  # longest programme slug is 65 characters; an unknown one is echoed back as not_covered


class NextStepsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")  # no profile field is accepted, so none can be echoed or logged

    slugs: list[Annotated[str, Field(max_length=SLUG_MAX)]] = Field(min_length=1, max_length=50)
    intake: Literal["winter", "summer"]
    starting_year: int = Field(ge=2000, le=2100)
    gaps: dict[str, Annotated[list[str], Field(max_length=100)]] = Field(default={}, max_length=50)  # slug -> rule ids the report marked does_not_meet or unknown


class Source(BaseModel):
    doc_id: str | None = None
    quote: str | None = None
    url: str | None = None


class Step(BaseModel):
    kind: Literal["requirement", "deadline", "page"]
    stage: Stage
    title: str
    programmes: list[str]
    date: str | None = None  # ISO date, only when a source publishes one
    date_note: str | None = None  # why a deadline has no date
    sources: list[Source]


class NextStepsResponse(BaseModel):
    steps: list[Step]
    not_covered: list[str] = []
    notices: list[str] = []


def _deadlines(node):
    """Every Deadline in a check tree, depth first."""
    if isinstance(node, Deadline):
        yield node
    elif isinstance(node, BaseModel):
        for value in node.__dict__.values():
            for child in value if isinstance(value, list) else [value]:
                yield from _deadlines(child)


def _date(rule: Rule, intake: str, year: int) -> tuple[str | None, str | None] | None:
    """(date, note) for a deadline rule of this intake; None if the rule is not one."""
    if not any(d.intake == intake for d in _deadlines(rule.check)):
        return None
    if not isinstance(rule.check, Deadline):
        return None, BY_GROUP
    if rule.check.starting_years is not None and year not in rule.check.starting_years:
        return None, f"{NO_DATE} for {year}"
    return rule.check.close.on(year).isoformat(), None


@router.post("/next-steps", dependencies=[Depends(limit_any)])
def next_steps(body: NextStepsRequest, request: Request) -> NextStepsResponse:
    trace(request, n_targets=len(body.slugs))
    settings = get_settings()
    slugs = list(dict.fromkeys(body.slugs))
    if len(slugs) > settings.eligibility.max_targets:
        raise BadRequestError(f"at most {settings.eligibility.max_targets} programmes per request")
    if set(body.gaps) - set(slugs):
        raise BadRequestError("gaps name a programme that is not in slugs")
    covered = {p.stem for p in settings.resolve(settings.paths.rules_dir).glob("*.json")}  # never a path from input
    registry = load_registry(settings.resolve(settings.paths.registry_path))
    urls = {e.id: str(e.url) for e in registry}
    verified = settings.resolve(settings.paths.verified_dir)

    steps: dict[tuple, Step] = {}  # one step per identical (kind, stage, title, date, note)

    def add(kind, stage, title, slug, sources, date=None, note=None):
        step = steps.setdefault((kind, stage, title, date, note), Step(
            kind=kind, stage=stage, title=title, programmes=[], date=date, date_note=note, sources=[]))
        if slug not in step.programmes:
            step.programmes.append(slug)
        step.sources += [s for s in sources if s not in step.sources]

    def cite(rule: Rule) -> list[Source]:
        return [Source(doc_id=c.doc_id, quote=c.quote, url=urls.get(c.doc_id)) for c in rule.citations]

    universities: dict[str, list[str]] = {}
    stale_slugs: list[str] = []
    not_covered = [s for s in slugs if s not in covered]
    for slug in (s for s in slugs if s in covered):
        record = json.loads((verified / f"{slug}.json").read_text(encoding="utf-8"))["record"]
        universities.setdefault(record["university"], []).append(slug)
        rules, stale = load_ruleset(settings, slug)
        if stale:
            stale_slugs.append(slug)
        gaps = set(body.gaps.get(slug, []))
        if gaps - {r.id for r in rules.rules}:
            raise BadRequestError("a requirement id is not one of this programme's rules")  # never echo it
        dated = 0
        for rule in rules.rules:
            when = _date(rule, body.intake, body.starting_year)
            if when is not None:
                dated += 1
                add("deadline", "before_applying", rule.label, slug, cite(rule), *when)
            elif rule.id in gaps and next(_deadlines(rule.check), None) is None:  # the other intake's deadline: skip
                add("requirement", "before_applying", rule.label, slug, cite(rule))
        if not dated:
            pages = [Source(doc_id=e.id, url=str(e.url)) for e in registry
                     if e.university == record["university"] and e.programme == record["programme"]]
            add("deadline", "before_applying", f"Check the {body.intake} application deadline on the programme page",
                slug, pages, None, NO_DATE)

    for e in registry:
        if e.stage is None:
            continue
        owners = sorted(universities) if e.university is None else [u for u in [e.university] if u in universities]
        for uni in owners:
            for slug in universities[uni]:
                add("page", e.stage, e.title or e.id, slug, [Source(doc_id=e.id, url=str(e.url))])

    ordered = sorted(steps.values(), key=lambda s: (STAGES.index(s.stage), KINDS.index(s.kind), s.date is None,
                                                     s.date or ""))
    for s in ordered:
        s.programmes.sort()
    notices = [f"{s} is not covered yet: no steps are borrowed from a similar programme." for s in not_covered]
    notices += [f"{s}: the official page changed and its rules are being re-reviewed; check the dates on the "
                "official page before relying on them." for s in stale_slugs]
    return NextStepsResponse(steps=ordered, not_covered=not_covered, notices=notices)
