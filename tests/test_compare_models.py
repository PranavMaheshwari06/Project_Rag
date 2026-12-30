"""The model comparison: every arm gets the saved passages, and the counts mean what their names say."""

import pytest

from generation.prompt_builder import REFUSAL_TEXT
from scripts.compare_models import from_memory, paired, passages, questions, summarize
from schemas.common import Chunk


def row(arm="m", set_="gold", **kw):
    base = {"arm": arm, "set": set_, "qid": "x", "calls": 1, "seconds": 2.0, "prompt_tokens": 100, "refused": False,
            "mode": "llm", "refusal_reason": None, "has_fact": False, "up_front": False, "answer": "a b [1]"}
    return {**base, **kw}


def test_only_reviewed_traps_and_gold_items_are_asked():
    ranking = [{"set": "gold", "qid": "a01"}, {"set": "walk", "qid": "w1"}, {"set": "walk", "qid": "w2"}, {"set": "walk", "qid": "w3"}]
    walk = [{"wid": "w1", "expected": "refuse", "reviewed_by": "human"}, {"wid": "w2", "expected": "refuse"},
            {"wid": "w3", "expected": "answer", "reviewed_by": "human"}]
    assert [(q["qid"], q["facts"]) for q in questions(ranking, walk, {"a01": ["31 May"]})] == [("a01", ["31 May"]), ("w1", [])]


def test_a_stale_ranking_fails_instead_of_dropping_a_passage():
    chunk = Chunk(chunk_id="c1", doc_id="d", source="s", title="t", section_path="t", url="https://example.dev", text="t", token_count=1)
    assert passages({"scores": [{"chunk_id": "c1", "score": 0.9}]}, {"c1": chunk})[0].rerank_score == 0.9
    with pytest.raises(KeyError):
        passages({"scores": [{"chunk_id": "gone", "score": 0.9}]}, {"c1": chunk})


def test_the_counts():
    rows = [
        row(has_fact=True, up_front=True),
        row(calls=2, has_fact=True),  # cited only after the repair
        row(calls=2, refused=True, mode="refusal", refusal_reason="uncited"),  # never cited
        row(refused=True, mode="refusal", refusal_reason="model"),  # an honest "I don't know" is no citation fault
        row(set_="walk"), row(set_="walk", refused=True, mode="refusal", refusal_reason="model"),
        row(arm="quoted", calls=0, mode="extractive"),
    ]
    out = summarize(rows)
    m = out["m"]
    assert (m["fact_in_answer"]["count"], m["fact_up_front"]["count"], m["false_refusals"]["count"]) == (2, 1, 2)
    assert (m["cited_first_try"]["count"], m["cited"]["count"], m["cited"]["of"]) == (2, 3, 4)
    assert (m["traps_answered"]["count"], m["traps_answered"]["of"], m["calls"]) == (1, 2, 8)
    assert out["quoted"]["seconds_p50"] is None and out["quoted"]["calls"] == 0


class Says:
    def __init__(self, text):
        self.text, self.seen = text, None

    def complete(self, messages, json_mode=False):
        self.seen = messages
        return self.text


def test_the_model_alone_gets_no_passage_and_is_graded_on_the_same_facts():
    llm = Says("The deadline is 31 May.")
    assert from_memory("When?", ["31 May"], llm)["bucket"] == "ok"
    assert [m["role"] for m in llm.seen] == ["system", "user"] and llm.seen[1]["content"] == "When?"
    assert from_memory("When?", ["15 July"], llm)["bucket"] == "missing"
    assert from_memory("When?", ["31 May"], Says(REFUSAL_TEXT + " Ask them."))["refused"]


def test_the_difference_is_paired_by_question():
    rows = [row(qid="a", has_fact=True), row(qid="b", has_fact=True), row(qid="c"),
            row(arm="m, 0 passages", qid="a"), row(arm="m, 0 passages", qid="b", has_fact=True),
            row(arm="m, 0 passages", qid="only here", has_fact=True), row(arm="m, 0 passages", set_="walk", qid="c")]
    assert {k: v for k, v in paired(rows, "m")["m, 0 passages"].items() if k != "interval"} == {
        "n": 2, "won": 0, "lost": 1, "diff": -0.5}
