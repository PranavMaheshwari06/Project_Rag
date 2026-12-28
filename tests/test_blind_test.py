"""The blind test runs once, on reviewed labels and committed code. No model, no network."""

import pytest

from scripts.blind_test import has_facts, summarize, why_not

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
