"""GET /programmes: the programmes with a verified record and a rule file. Read only from committed data;
nothing in the request chooses a path."""

import json
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict

from api.limits import limit_any
from core.config import get_settings
from eligibility.rules import load_ruleset

router = APIRouter()


class Programme(BaseModel):
    model_config = ConfigDict(extra="forbid")

    slug: str
    university: str
    programme: str
    degree: str  # the awarded degree, as the programme name starts ("M.Sc.")
    tier: Literal["human", "second_pass"]
    rules_stale: bool  # the record changed after its rules were reviewed: the report says so
    language_of_instruction: str | None  # the record's words, None when not published
    intakes: list[Literal["winter", "summer"]] | None  # from the cited deadlines; None when none are stated
    source_doc_ids: list[str]


class ProgrammesResponse(BaseModel):
    programmes: list[Programme]


@router.get("/programmes", dependencies=[Depends(limit_any)])
def programmes() -> ProgrammesResponse:
    settings = get_settings()
    verified = settings.resolve(settings.paths.verified_dir)
    out = []
    for slug in sorted(p.stem for p in settings.resolve(settings.paths.rules_dir).glob("*.json")):
        wrapper = json.loads((verified / f"{slug}.json").read_text(encoding="utf-8"))
        record = wrapper["record"]
        _, stale = load_ruleset(settings, slug)
        intakes = sorted({d["intake"] for d in record["deadlines"].get("value") or []})
        out.append(Programme(
            slug=slug, university=record["university"], programme=record["programme"],
            degree=record["programme"].split(" ", 1)[0], tier=wrapper["tier"], rules_stale=stale,
            language_of_instruction=record["language_of_instruction"].get("value"),
            intakes=intakes or None, source_doc_ids=record["source_doc_ids"]))
    return ProgrammesResponse(programmes=out)
