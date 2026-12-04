"""Eligibility endpoints. /eligibility/check needs no LLM and no key: it runs the
deterministic engine on a confirmed profile. /profile/parse turns pasted text
into an unconfirmed draft. Neither logs nor stores profile text or fields."""

import logging
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field

from api.dependencies import get_llm_client
from api.limits import limit_any, limit_llm
from api.middleware.logging_mw import trace
from core.config import get_settings
from core.exceptions import BadRequestError, ServiceUnavailableError, TooManyRequestsError, UpstreamError
from eligibility.engine import check_eligibility
from eligibility.finance import load_finance
from eligibility.grade import GradeConversion, convert_grade
from eligibility.parse import ParsedProfile, ParseError, parse_profile
from eligibility.profile import Profile
from eligibility.report import Report
from eligibility.rules import load_ruleset, record_tier

log = logging.getLogger(__name__)
router = APIRouter()
SLUG_MAX = 100  # longest programme slug is 65 characters; an unknown one is echoed back as not_covered


class CheckRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")  # a misspelt field is an error, not dropped

    profile: Profile
    profile_confirmed: Literal[True]  # a parsed draft is checked only after the student confirms it
    country: str
    intake: Literal["winter", "summer"]
    starting_year: int = Field(ge=2000, le=2100)
    as_of: date
    targets: list[Annotated[str, Field(max_length=SLUG_MAX)]] = Field(min_length=1)


class TargetResult(BaseModel):
    slug: str
    status: Literal["checked", "not_covered", "rules_stale"]
    headline: str
    report: Report | None = None


class CheckResponse(BaseModel):
    request_id: str
    results: list[TargetResult]
    notices: list[str] = []
    # the student's grade on the German scale: shown as information, never an input to a rule
    grade_estimate: GradeConversion | None = None


class ParseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")  # a misspelt field is an error, not dropped

    text: str = Field(min_length=1)


@router.post("/eligibility/check", dependencies=[Depends(limit_any)])
def check(body: CheckRequest, request: Request) -> CheckResponse:
    trace(request, n_targets=len(body.targets))
    settings = get_settings()
    request_id = getattr(request.state, "request_id", "-")
    if body.country.strip().casefold() != "germany":
        return CheckResponse(request_id=request_id, results=[], notices=[
            "This tool covers Germany only. For other countries, use that country's official study portal."])
    targets = list(dict.fromkeys(body.targets))
    if len(targets) > settings.eligibility.max_targets:
        raise BadRequestError(f"at most {settings.eligibility.max_targets} programmes per request")
    covered = {p.stem for p in settings.resolve(settings.paths.rules_dir).glob("*.json")}  # never a path from the request
    finance = load_finance(settings.resolve(settings.paths.finance_rules_path))
    results, notices = [], []
    for slug in targets:
        if slug not in covered:
            results.append(TargetResult(slug=slug, status="not_covered", headline="not_covered"))
            notices.append(f"{slug} is not covered yet: no requirements are borrowed from a similar programme. "
                           "Check the university's own page.")
            continue
        rules, stale = load_ruleset(settings, slug)
        try:
            report = check_eligibility(body.profile, rules, stale, as_of=body.as_of, tier=record_tier(settings, slug),
                                       intake=body.intake, starting_year=body.starting_year, finance=finance)
        except ArithmeticError:  # a number no degree has (1E+999999999): the student's input, not our failure
            raise BadRequestError("a number in the profile is out of range")
        results.append(TargetResult(slug=slug, status="rules_stale" if stale else "checked",
                                    headline=report.headline, report=report))
    g = body.profile.grade
    try:
        estimate = convert_grade(g.best, g.passing, g.obtained) if g else None
    except ArithmeticError:  # display only: a scale too large to compute loses the estimate, never the check
        estimate = None
    return CheckResponse(request_id=request_id, results=results, notices=notices, grade_estimate=estimate)


@router.post("/profile/parse", dependencies=[Depends(limit_llm)])
def parse(body: ParseRequest, request: Request, llm=Depends(get_llm_client)) -> ParsedProfile:
    trace(request, text_len=len(body.text))
    limit = get_settings().eligibility.parse_max_chars
    if len(body.text) > limit:
        raise BadRequestError(f"the text is longer than {limit} characters")
    if not llm.available:
        raise ServiceUnavailableError("profile parsing needs an LLM key on the server; enter the profile manually")
    try:
        return parse_profile(body.text, llm)
    except TooManyRequestsError:
        raise  # the daily call cap stopped the request mid-way: its own fixed message, not a provider error
    except ParseError:
        raise UpstreamError("the model did not return a usable draft; enter the profile manually")
    except Exception as e:  # provider errors may echo the prompt: answer without any of it, log the type only
        log.warning("profile parse failed: %s", type(e).__name__)
        raise UpstreamError("the profile parser is unavailable right now; enter the profile manually")
