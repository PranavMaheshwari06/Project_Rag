"""Turns retrieval output into a grounded answer. Refuses outright when the
top rerank score is under the configured threshold — a weak best hit means the
corpus doesn't cover the question, and stitching something together anyway is
how RAG systems hallucinate.

Answer contract (Phase 8): an LLM answer counts only if at least one [n] marker
points at a real evidence slot. A reply without one gets exactly one repair call;
still uncited, it becomes the refusal. Every refusal says who refused."""

import logging
import re
from dataclasses import dataclass, field
from typing import Literal

from core.config import Settings
from core.exceptions import TooManyRequestsError, UpstreamError
from generation.llm_client import LLMClient
from generation.citation_mapper import map_citations
from generation.coverage import clear_scope
from generation.prompt_builder import REFUSAL_TEXT, REPAIR_CITE, SYSTEM_PROMPT, build_messages, leaks_prompt
from generation.conversation import (
    NOT_IN_PAGES,
    OFF_TOPIC,
    REPLIES,
    conversation_reply,
    off_topic,
    other_programme,
    states_verdict,
)
from schemas.answer import Scope
from schemas.common import Chunk, RetrievedChunk

log = logging.getLogger(__name__)

SENTENCE_RE = re.compile(r"(?<=[.!?])\s+")  # also the answer eval's splitter: change it there on purpose
# quoted answers do not cut after "e.g.": the rest of the sentence would be lost
QUOTE_SENTENCE_RE = re.compile(r"(?<=[.!?])(?<!\be\.g\.)(?<!\bi\.e\.)(?<!\bapprox\.)(?<!\bca\.)\s+", re.I)
FENCE_RE = re.compile(r"^\s*(```|~~~)")
LEAD_RE = re.compile(r"^[\s\-*•\"'“(]+")  # list markers and opening punctuation before a sentence's first word
# a plain lower-case first word; "uni-assist" and "e-mail" are names, not a continuation
CONTINUES_RE = re.compile(r"[a-zäöüß]+\b(?![-'’])")
STOPWORDS = frozenset(
    "a an the is are was were be been being do does did to of in on for with and or "
    "not no how what when where which who why can could should would you your it its "
    "this that these those as at by from i my we our".split()
)


# gate: outside the data, so no model was asked: top score under the threshold, or `fixed_reply` knew it already | model: the LLM gave the refusal text |
# uncited: no valid marker after the one repair |
# extractive: the no-LLM fallback found no sentence |
# guardrail: the answer repeats the system prompt (an injection got through)
# redirect: a chance or eligibility question, or a reply that gave a verdict: sent to the eligibility check
# (generation.conversation)
RefusalReason = Literal["gate", "model", "uncited", "extractive", "guardrail", "redirect"]


@dataclass
class AnswerDraft:
    text: str
    refused: bool
    mode: str  # "llm" | "extractive" | "refusal" | "conversation"
    evidence: list[Chunk] = field(default_factory=list)
    refusal_reason: RefusalReason | None = None
    scope: Scope | None = None  # set only when `fixed_reply` refused for it
    cacheable: bool = True  # False: the model failed, or its reply was replaced, and a retry may do better


def _refusal(reason: RefusalReason, scope: Scope | None = None, text: str = REFUSAL_TEXT) -> AnswerDraft:
    return AnswerDraft(text=text, refused=True, mode="refusal", refusal_reason=reason, scope=scope)


def fixed_reply(query: str) -> AnswerDraft | None:
    """The reply to a question that needs no search and no model, or None. Callers skip it for pasted text: a paste
    may be the very page of an uncovered university."""
    if scope := clear_scope(query):
        return _refusal("gate", scope)
    if reply := conversation_reply(query):
        # a redirect declines to estimate chances, so it counts as a refusal and is never escalated
        return AnswerDraft(text=reply[1], refused=reply[0] == "redirect", mode="conversation",
                           refusal_reason="redirect" if reply[0] == "redirect" else None)
    return _refusal("gate", text=OFF_TOPIC) if other_programme(query) else None


def content_words(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9_]+", text.lower()) if w not in STOPWORDS}


def _prose_sentences(chunk_text: str) -> list[str]:
    """Sentences from the prose parts of a chunk; code fences don't make
    readable answer material."""
    prose_lines = []
    in_fence = False
    for line in chunk_text.splitlines():
        if FENCE_RE.match(line):
            in_fence = not in_fence
            continue
        if not in_fence and line.strip() and not line.lstrip().startswith("#"):
            prose_lines.append(line.strip())
    sentences = [s.strip() for s in QUOTE_SENTENCE_RE.split(" ".join(prose_lines))]
    # a sentence starting in lower case continues text that is not shown: a chunk cut mid-sentence, or a list whose
    # lead-in was lost in crawling ("- are from an EU/EEA country"). Quoted alone it can say the opposite
    return [s for s in sentences if len(s) > 20 and not CONTINUES_RE.match(LEAD_RE.sub("", s))]


def _extractive_answer(query: str, evidence: list[Chunk], max_sentences: int) -> str:
    """No-LLM mode: pick the query-relevant sentences from each evidence chunk
    and stitch them together with citations."""
    q_words = content_words(query)
    parts = []
    seen: set[str] = set()  # overlapping chunks and pages crawled twice carry the same sentences
    for i, chunk in enumerate(evidence, start=1):
        sentences = [s for s in _prose_sentences(chunk.text) if " ".join(s.lower().split()) not in seen]
        if not sentences:
            continue
        scored = [(len(q_words & content_words(s)), idx, s) for idx, s in enumerate(sentences)]
        picked = sorted(scored, key=lambda t: -t[0])[:max_sentences]
        picked = [p for p in picked if p[0] > 0]
        if not picked and i == 1:
            picked = [scored[0]]  # top-ranked chunk always contributes something
        if not picked:
            continue
        picked.sort(key=lambda t: t[1])  # restore document order
        seen.update(" ".join(s.lower().split()) for _, _, s in picked)
        parts.append(" ".join(s for _, _, s in picked) + f" [{i}]")
    return "\n\n".join(parts) if parts else REFUSAL_TEXT


def generate_answer(query: str, retrieved: list[RetrievedChunk], settings: Settings,
                    llm: LLMClient, pasted: Chunk | None = None) -> AnswerDraft:
    if pasted is None and (fixed := fixed_reply(query)):
        return fixed
    threshold = settings.generation.refusal_threshold
    passed = bool(retrieved) and (retrieved[0].rerank_score or 0.0) >= threshold
    if not passed and pasted is None:
        return _refusal("gate", text=OFF_TOPIC if off_topic(query) else NOT_IN_PAGES)

    # passages that fail the gate are never evidence. The gate says nothing about pasted text, so a paste is not
    # refused by it: it then stands alone, and otherwise comes after the official passages
    evidence = [rc.chunk for rc in retrieved[: settings.generation.max_evidence_chunks]] if passed else []
    if pasted is not None:
        evidence.append(pasted)

    if llm.available:
        try:
            return _llm_answer(query, evidence, llm)
        except (UpstreamError, TooManyRequestsError) as e:  # provider down or a call cap reached: quote the passages
            log.warning("no model answer (%s): quoting passages", type(e).__name__)
            draft = _quoted_answer(query, evidence, settings)
            draft.cacheable = False
            return draft
    return _quoted_answer(query, evidence, settings)


def _llm_answer(query: str, evidence: list[Chunk], llm: LLMClient) -> AnswerDraft:
    messages = build_messages(query, evidence)
    text = llm.complete(messages).strip()
    if text != REFUSAL_TEXT and not map_citations(text, evidence)[1]:  # one repair call, never a loop
        text = llm.complete([*messages, {"role": "assistant", "content": text},
                             {"role": "user", "content": REPAIR_CITE}]).strip()
    if text == REFUSAL_TEXT:
        return _refusal("model")
    if not map_citations(text, evidence)[1]:
        return _refusal("uncited")
    if leaks_prompt(text, SYSTEM_PROMPT):
        return _refusal("guardrail")
    if states_verdict(text):  # only the rules engine decides, and one-shot cannot call it
        return AnswerDraft(text=REPLIES["redirect"], refused=True, mode="refusal", refusal_reason="redirect",
                           cacheable=False)
    return AnswerDraft(text=text, refused=False, mode="llm", evidence=evidence)


def _quoted_answer(query: str, evidence: list[Chunk], settings: Settings) -> AnswerDraft:
    text = _extractive_answer(query, evidence, settings.generation.max_sentences_per_chunk)
    if text == REFUSAL_TEXT:
        return _refusal("extractive")
    return AnswerDraft(text=text, refused=False, mode="extractive", evidence=evidence)
