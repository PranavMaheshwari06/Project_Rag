from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from agent.loop import Step
from eligibility.profile import Profile
from schemas.answer import Citation, CoverageNote
from schemas.search import Filters


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")  # a misspelt field is an error, not dropped

    query: str = Field(min_length=1, max_length=1000)
    filters: Filters | None = None  # one-shot retrieval only; the agent chooses its own lookups
    mode: Literal["oneshot", "agent", "auto"] = "auto"  # auto: one-shot, then the agent if it refuses
    # the student's own profile, for check_eligibility only: never sent to the model, logged or cached
    profile: Profile | None = None
    profile_confirmed: bool = False
    intake: Literal["winter", "summer"] | None = None
    starting_year: int | None = Field(default=None, ge=2000, le=2100)
    # text the student pasted (a programme page, say): one unverified passage for one-shot, never cached, logged or
    # escalated to the agent. Its length limit (generation.user_source_max_chars) is checked by the route
    user_source: str | None = None

    @model_validator(mode="after")
    def _confirmed(self):
        if self.profile is not None and not self.profile_confirmed:
            raise ValueError("a profile is used only after the student confirms it (profile_confirmed: true)")
        return self

    @model_validator(mode="after")
    def _pasted_text_is_one_shot(self):
        if self.user_source is not None:
            if not self.user_source.strip():
                raise ValueError("user_source is empty")
            if self.mode == "agent" or self.profile is not None:
                raise ValueError("pasted text is answered by one-shot only: send it without a profile, "
                                 "and not in agent mode")
        return self


# --- the stream's events (POST /chat/stream): the `data:` JSON of each event name. extra="forbid", so a field the
# route adds without adding it here fails the tests that check every streamed event (tests/test_prod_chat_stream.py)
class _Event(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SourceChunk(_Event):
    chunk_id: str
    doc_id: str
    title: str
    section_path: str
    url: str
    rerank_score: float | None


class SourcesEvent(_Event):
    chunks: list[SourceChunk]


# one-shot refusal reasons (schemas.answer.AnswerResponse) plus the agent's stop reasons that refuse
RefusalReason = Literal["gate", "model", "uncited", "extractive", "guardrail", "redirect", "budget", "bad_output"]


class EscalatedEvent(_Event):
    refusal_reason: RefusalReason | None


class StepEvent(Step):
    model_config = ConfigDict(extra="forbid")


class Usage(_Event):
    llm_calls: int
    prompt_tokens: int
    completion_tokens: int
    model: str | None


class AnswerEvent(_Event):
    answered_by: Literal["oneshot", "agent"]
    text: str
    refused: bool
    refusal_reason: RefusalReason | None
    citations: list[Citation]
    cached: bool
    quoted: bool  # passages quoted from the pages, not an answer written by the model
    used_pasted_text: bool
    coverage: CoverageNote | None
    usage: Usage


class ErrorEvent(_Event):
    detail: str


class ChatStreamEvents(_Event):
    """Event name -> its data. Not sent as such: it names each event's type for the UI's generated client."""
    sources: SourcesEvent
    escalated: EscalatedEvent
    step: StepEvent
    answer: AnswerEvent
    error: ErrorEvent


EVENT_MODELS: dict[str, type[BaseModel]] = {n: f.annotation for n, f in ChatStreamEvents.model_fields.items()}
