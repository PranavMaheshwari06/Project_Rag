"""The blind test runs once, on reviewed labels and committed code. No model, no network."""

import pytest

from scripts.blind_test import BLIND, NEW_PAGES, PARSER_FIX, has_facts, load_jsonl, summaries, summarize, why_not

STAMP = {"commit": "c1", "questions_sha256": "q1"}
ITEM = {"qid": "h01", "facts": ["May 31|31 May"], "evidence": [{"doc_id": "d", "quote": "x"}], "reviewed_by": "human"}


def test_a_reviewed_set_on_committed_code_may_run_and_resume():
    assert why_not([ITEM], [], STAMP, finished=False, dirty=False) is None
    assert why_not([ITEM], [{"qid": "h01", **STAMP}], STAMP, finished=False, dirty=False) is None


@pytest.mark.parametrize("change, state, reason", [
    ({}, {"finished": True}, "already been run"),
    ({}, {"dirty": True}, "commit the code"),
    ({"reviewed_by": "model"}, {}, "not been reviewed"),
    ({"evidence": []}, {}, "needs facts and a quote"),
    ({}, {"stored": [{"qid": "h01", **STAMP, "commit": "older"}]}, "another commit"),
    ({}, {"stored": [{"qid": "h01", **STAMP, "questions_sha256": "edited"}]}, "other questions"),
])
def test_anything_that_would_spoil_the_result_stops_the_run(change, state, reason):
    args = {"stored": [], "finished": False, "dirty": False, **state}
    assert reason in why_not([{**ITEM, **change}], args["stored"], STAMP, args["finished"], args["dirty"])


def test_a_fact_may_be_written_in_any_accepted_way_but_every_fact_is_needed():
    assert has_facts(["6.5", "Schengen|tourist"], "At least 6.5, and no tourist visa.")
    assert not has_facts(["6.5", "Schengen|tourist"], "At least 6.5.") and not has_facts([], "anything")


def test_a_refusal_never_counts_as_an_answer():
    trap = {"qid": "h02", "expect_refusal": True}
    rows = [{"qid": "h01", "refused": True, "text": "Not sure about 31 May.", "usage": None},
            {"qid": "h02", "refused": True, "text": "no", "usage": {"llm_calls": 2}}]
    s = summarize([ITEM, trap], rows)
    assert (s["fact_in_answer"]["count"], s["false_refusals"]["count"], s["declined"]["count"]) == (0, 1, 1)
    assert s["llm_calls"] == 2


def test_the_score_is_also_given_without_the_questions_that_changed_the_corpus():
    """Those questions showed which pages were missing, so their answers are not independent evidence."""
    qids = ["h01", *NEW_PAGES, *PARSER_FIX]
    rows = [{"qid": q, "refused": False, "text": "31 May" if q != "h01" else "no idea", "usage": None} for q in qids]
    s = summaries([{**ITEM, "qid": q} for q in qids], rows)
    counts = {name: (part["fact_in_answer"]["count"], part["fact_in_answer"]["of"]) for name, part in s.items()}
    assert counts == {"all": (5, 6), "without_new_pages": (1, 2), "without_new_pages_and_parser_fix": (0, 1)}


def test_the_committed_set_is_ready_to_run():
    """Every label reviewed, every answerable question with its facts and a quote."""
    assert why_not(load_jsonl(BLIND), [], STAMP, finished=False, dirty=False) is None


def test_the_excluded_questions_are_in_the_blind_set():
    assert {*NEW_PAGES, *PARSER_FIX} <= {i["qid"] for i in load_jsonl(BLIND)}
