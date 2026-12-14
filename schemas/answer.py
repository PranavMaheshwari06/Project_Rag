from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from schemas.common import RetrievedChunk
from schemas.search import Filters


class AnswerRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")  # a misspelt field is an error, not dropped

    query: str = Field(min_length=1, max_length=1000)
    filters: Filters | None = None


class Citation(BaseModel):
    marker: int
    chunk_id: str
    url: str
    title: str
    section_path: str


Scope = Literal["uncovered_university", "other_country"]


class Link(BaseModel):
    title: str
    url: str


class CoverageNote(BaseModel):
    """A refused question about an uncovered university or another country: fixed text and official links
    (generation.coverage)."""
    scope: Scope
    message: str
    links: list[Link]


class AnswerResponse(BaseModel):
    request_id: str
    query: str
    answer: str
    refused: bool
    mode: str  # "llm" | "extractive" | "refusal"
    # who refused; None when answered (see generation.answer_generator.RefusalReason)
    refusal_reason: Literal["gate", "model", "uncited", "extractive", "guardrail", "redirect"] | None = None
    citations: list[Citation]
    chunks: list[RetrievedChunk]
    latency_ms: dict[str, float]
    cached: bool = False  # served from the response cache: no retrieval, no LLM call
    coverage: CoverageNote | None = None  # set only on a refusal that names an uncovered university or country
