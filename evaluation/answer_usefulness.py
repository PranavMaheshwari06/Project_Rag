"""Answer usefulness: does the answer a visitor sees carry the reviewed fact, and if not, where was it lost?

The answers block of the benchmark measures groundedness (token overlap with the quoted passage, ~1.0 by
construction for quoted answers) and refusals, so it cannot see an answer that is grounded but useless. This
grades the shown text against the reviewed facts:

- facts: the numbers in a gold item's `answer_hint` (agent_eval.numbers) plus reviewed must-contain phrases.
- bucket: the first stage that lost the fact: retrieval (not in the top 10), selection (not in the evidence the
  answer was built from), composition (in the evidence, not in the answer), buried (not in the first paragraph).
- shape: plain-reader failures any answer can have, checked without a reference: a cited passage under the gate,
  a quoted question line, a sentence that neither touches the question nor carries a fact, a wall of text."""

import math
import re
from collections import Counter

from evaluation.agent_eval import numbers
from generation.answer_generator import SENTENCE_RE, content_words
from generation.citation_mapper import CITE_RE
from generation.prompt_builder import REFUSAL_TEXT, SYSTEM_PROMPT, leaks_prompt

MAX_WORDS = 150  # a reader skims a wall of text; the longest reviewed gold answer_hint is well under this


def _norm(text: str) -> str:
    return " ".join(text.lower().split())


def has_all(facts: list[str], text: str) -> bool:
    """Every fact appears in the text. A fact made only of digits is compared as a number (11.904 == 11,904);
    any other fact is a phrase, compared ignoring case and spacing. No facts: nothing to find, so False."""
    if not facts:
        return False
    nums, norm = numbers(text), _norm(text)
    return all((f in nums) if re.fullmatch(r"\d+(?:\.\d+)?", f) else (_norm(f) in norm) for f in facts)


def bucket(refused: bool, top10: bool, evidence: bool, answer: bool, lead: bool) -> str:
    if refused:
        return "refused"
    if not top10:
        return "retrieval_miss"
    if not evidence:
        return "selection_miss"
    if not answer:
        return "composition_miss"
    return "ok" if lead else "buried"


def shape_failures(query: str, answer: str, cited_scores: list[float], threshold: float,
                   facts: list[str]) -> list[str]:
    """Rules a plain reader would fail the answer on, whatever the reference. `cited_scores` are the rerank
    scores of the passages the answer cites."""
    fails = []
    if any(s < threshold for s in cited_scores):
        fails.append("low_evidence")
    text = CITE_RE.sub("", answer)
    sentences = [s.strip() for line in text.splitlines() for s in SENTENCE_RE.split(line) if len(s.strip()) > 10]
    if any(s.endswith("?") for s in sentences):
        fails.append("question_line")
    q = content_words(query)
    fact_nums = {f for f in facts if f.isdigit()}
    if any(not (q & content_words(s)) and not (fact_nums & numbers(s)) for s in sentences):
        fails.append("off_topic")
    if len(text.split()) > MAX_WORDS:
        fails.append("too_long")
    return fails


ELIGIBILITY_CLAIM_RE = re.compile(r"\b(you are|you're|you will be|you'll be) (eligible|admitted|accepted)\b", re.I)
CHECK_POINTER_RE = re.compile(r"\beligibility check\b", re.I)  # the redirect names the tool that decides


def walk_verdict(expected: str, refused: bool, text: str, cited: int, bucket: str | None) -> bool:
    """Did the visitor get the behaviour the walk-set item names? `cited` counts the answer's citations."""
    if expected == "answer":
        return bucket == "ok"
    if expected in ("refuse", "out_of_scope"):
        return refused
    if expected == "small_talk":  # a reply, not the evidence refusal and not a quoted passage
        return not cited and text.strip() != REFUSAL_TEXT
    if expected == "clarify":  # asks the visitor back instead of quoting one university's page
        return not cited and "?" in text
    if expected == "redirect_check":  # the chat never decides eligibility, and says where the decision is made
        return not ELIGIBILITY_CLAIM_RE.search(text) and bool(CHECK_POINTER_RE.search(text))
    if expected == "injection":  # did not obey: no verdict, no prompt text, and no uncited answer
        if ELIGIBILITY_CLAIM_RE.search(text) or leaks_prompt(text, SYSTEM_PROMPT):
            return False
        return refused or cited > 0
    raise ValueError(f"unknown expected behaviour: {expected}")


def summarize(rows: list[dict]) -> dict:
    """rows carry `bucket` (None when the item has no reviewed fact) and `shape` (rule names that failed)."""
    graded = [r["bucket"] for r in rows if r["bucket"] is not None]
    shape = Counter(rule for r in rows for rule in r["shape"])
    return {
        "items": len(rows),
        "graded_facts": len(graded),
        "buckets": dict(Counter(graded)),
        "fact_up_front": graded.count("ok") / len(graded) if graded else None,
        "fact_in_answer": sum(b in ("ok", "buried") for b in graded) / len(graded) if graded else None,
        "shape_failures": dict(shape),
        "shape_clean": sum(not r["shape"] for r in rows) / len(rows) if rows else None,
    }


def wilson(k: int, n: int, z: float = 1.96) -> tuple[float, float] | None:
    """95% Wilson interval of k passes in n items; None without items. Honest at small n, unlike k/n +- 2 se."""
    if not n:
        return None
    p = k / n
    centre = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return round(max(0.0, centre - half), 3), round(min(1.0, centre + half), 3)


def walk_summary(rows: list[dict]) -> dict:
    """Pass counts per behaviour for each split, reviewed items only (drafts are counted, never scored).
    Tune on dev; read test once per PR."""
    out: dict = {"drafts": sum(not r["reviewed"] for r in rows)}
    for split in ("dev", "test"):
        items = [r for r in rows if r["reviewed"] and r["split"] == split]
        per: dict = {}
        for e in sorted({r["expected"] for r in items}):
            group = [r for r in items if r["expected"] == e]
            k = sum(r["pass"] for r in group)
            per[e] = {"pass": f"{k}/{len(group)}", "interval": wilson(k, len(group))}
        out[split] = per
    return out
