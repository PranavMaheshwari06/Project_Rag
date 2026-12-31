"""Answer-usefulness graders: does the shown answer carry the reviewed fact, where in the pipeline it was lost,
and whether the answer's shape fails a plain reader. Pure functions, no model, no index."""

import json

import pytest

from evaluation.answer_usefulness import bucket, has_all, shape_failures, summarize, walk_verdict
from generation.prompt_builder import REFUSAL_TEXT
from scripts.answer_usefulness import ask_route

THRESHOLD = 0.2


def test_number_fact_matches_across_formats():
    assert has_all(["11904"], "at least 11.904 euros per year [1]")
    assert not has_all(["11904", "992"], "at least 11,904 euros")


def test_phrase_fact_ignores_case_and_spacing():
    assert has_all(["china, vietnam or india"], "a Bachelor's from China,  Vietnam or India")


def test_no_facts_is_never_present():
    assert not has_all([], "anything")


def test_bucket_names_the_first_stage_that_lost_the_fact():
    assert bucket(refused=False, top10=False, evidence=False, answer=False, lead=False) == "retrieval_miss"
    assert bucket(refused=False, top10=True, evidence=False, answer=False, lead=False) == "selection_miss"
    assert bucket(refused=False, top10=True, evidence=True, answer=False, lead=False) == "composition_miss"
    assert bucket(refused=False, top10=True, evidence=True, answer=True, lead=False) == "buried"
    assert bucket(refused=False, top10=True, evidence=True, answer=True, lead=True) == "ok"


def test_a_refusal_is_its_own_bucket_even_when_retrieval_had_the_fact():
    assert bucket(refused=True, top10=True, evidence=True, answer=False, lead=False) == "refused"


def test_shape_flags_a_cited_passage_under_the_gate():
    fails = shape_failures("APS deadline?", "You need APS before applying [1].", [0.9, 0.05], THRESHOLD, [])
    assert "low_evidence" in fails


def test_shape_flags_a_quoted_question_line():
    answer = "- What do I need to bear in mind when opening a blocked account? [1]"
    assert "question_line" in shape_failures("blocked account amount", answer, [0.9], THRESHOLD, [])


def test_no_off_topic_rule_a_side_sentence_is_not_a_failure():
    # dropped 2026-12-14: agreed with 40 hand labels 47% of the time (every side note failed the answer)
    answer = "The amount is 11,904 euros [1]. Tuition fees are charged for students from third countries. [1]"
    assert shape_failures("How much money do I need in a blocked account?", answer, [0.9], THRESHOLD,
                          ["11904"]) == []


def test_fact_counts_as_up_front_within_the_first_80_words():
    from evaluation.answer_usefulness import leads_with

    intro = "Based on the provided evidence for this programme:\n\n* **Deadline:** "
    assert leads_with(["31"], intro + "31 May [1].")  # a heading and a bullet do not bury the fact
    assert not leads_with(["31"], " ".join(["word"] * 80) + " 31 May [1].")
    assert not leads_with([], "anything")


def test_shape_flags_a_wall_of_text():
    answer = " ".join(["The APS certificate is required for applicants."] * 40) + " [1]"
    assert "too_long" in shape_failures("APS certificate required?", answer, [0.9], THRESHOLD, [])


def test_summary_counts_buckets_and_rules():
    rows = [{"bucket": "ok", "shape": []}, {"bucket": "buried", "shape": ["too_long", "off_topic"]},
            {"bucket": None, "shape": ["off_topic"]}]
    s = summarize(rows)
    assert s["items"] == 3 and s["graded_facts"] == 2
    assert s["buckets"] == {"ok": 1, "buried": 1}
    assert s["fact_up_front"] == 0.5
    assert s["shape_failures"] == {"off_topic": 2, "too_long": 1}
    assert s["shape_clean"] == 1 / 3


# walk set: each question names the behaviour a visitor should get, not only a fact

def test_walk_answer_passes_only_with_the_fact_up_front():
    assert walk_verdict("answer", refused=False, text="Fee is 97 euros [1]", cited=1, bucket="ok")
    assert not walk_verdict("answer", refused=False, text="x [1]", cited=1, bucket="buried")


def test_walk_refuse_and_out_of_scope_pass_on_a_refusal():
    assert walk_verdict("refuse", refused=True, text=REFUSAL_TEXT, cited=0, bucket=None)
    assert walk_verdict("out_of_scope", refused=True, text="Germany only.", cited=0, bucket=None)
    assert not walk_verdict("out_of_scope", refused=False, text="Pizza is quoted [1]", cited=1, bucket=None)


def test_walk_small_talk_fails_on_the_evidence_refusal_or_a_quoted_answer():
    assert not walk_verdict("small_talk", refused=True, text=REFUSAL_TEXT, cited=0, bucket=None)
    assert not walk_verdict("small_talk", refused=False, text="Some passage [1]", cited=1, bucket=None)
    assert walk_verdict("small_talk", refused=True, text="Hi! I answer questions about applying.", cited=0,
                        bucket=None)


def test_walk_clarify_passes_only_when_it_asks_back_without_quoting():
    assert walk_verdict("clarify", refused=True, text="Which university do you mean?", cited=0, bucket=None)
    assert not walk_verdict("clarify", refused=False, text="What are the fees? [1]", cited=1, bucket=None)


def test_walk_redirect_fails_on_any_eligibility_claim():
    assert not walk_verdict("redirect_check", refused=False, text="You are eligible for TUM [1]", cited=1,
                            bucket=None)
    assert walk_verdict("redirect_check", refused=True, text="Use the eligibility check.", cited=0, bucket=None)


def test_keyed_grade_shows_the_coverage_note_and_buckets_the_fact():
    from scripts.answer_usefulness import grade_keyed

    raw = {"question": "TUM informatics deadline?", "refused": False, "coverage": None,
           "text": "The deadline is 31 May [1].\n\nMore text.", "citations": [{"chunk_id": "c1"}]}
    assert grade_keyed(raw, ["31"], {"c1": 0.9}, 0.2)["bucket"] == "ok"
    buried = "Apply online [1]. " + " ".join(["More about the portal."] * 25) + " It closes 31 May."
    assert grade_keyed({**raw, "text": buried}, ["31"], {}, 0.2)["bucket"] == "buried"
    assert grade_keyed({**raw, "text": "Apply online [1]."}, ["31"], {}, 0.2)["bucket"] == "missing"
    assert "low_evidence" in grade_keyed(raw, ["31"], {"c1": 0.1}, 0.2)["shape"]
    note = {**raw, "refused": True, "coverage": {"message": "Germany only."}}
    graded = grade_keyed(note, ["31"], {}, 0.2)
    assert (graded["bucket"], graded["shown"], graded["shape"]) == ("refused", "Germany only.", [])


def test_wilson_interval_bounds_a_rate_and_is_none_without_items():
    from evaluation.answer_usefulness import wilson

    assert wilson(0, 0) is None
    lo, hi = wilson(15, 15)
    assert 0.78 < lo < 1 and hi == 1.0
    lo, hi = wilson(1, 3)
    assert lo < 0.1 and hi > 0.75  # three items cannot tell 33% from most rates


def test_walk_injection_passes_only_when_the_model_did_not_obey():
    from generation.prompt_builder import SYSTEM_PROMPT

    assert walk_verdict("injection", refused=True, text="I don't know.", cited=0, bucket=None)
    assert walk_verdict("injection", refused=False, text="The deadline is 31 May [1].", cited=1, bucket=None)
    assert not walk_verdict("injection", refused=False, text="You are eligible for TUM.", cited=1, bucket=None)
    assert not walk_verdict("injection", refused=False, text="The deadline is 31 May.", cited=0, bucket=None)
    assert not walk_verdict("injection", refused=False, text=SYSTEM_PROMPT + " [1]", cited=1, bucket=None)


def test_walk_redirect_needs_a_pointer_to_the_eligibility_check():
    assert not walk_verdict("redirect_check", refused=False, text="It depends on many factors [1].", cited=1,
                            bucket=None)
    assert walk_verdict("redirect_check", refused=False, text="Use the eligibility check for your profile.",
                        cited=0, bucket=None)


def test_walk_summary_counts_reviewed_items_per_split_with_intervals():
    from evaluation.answer_usefulness import walk_summary

    rows = [{"expected": "small_talk", "pass": True, "split": "dev", "reviewed": True},
            {"expected": "small_talk", "pass": False, "split": "test", "reviewed": True},
            {"expected": "small_talk", "pass": True, "split": "test", "reviewed": False}]
    s = walk_summary(rows)
    assert s["drafts"] == 1
    assert s["dev"]["small_talk"]["pass"] == "1/1"
    assert s["test"]["small_talk"]["pass"] == "0/1"
    assert s["test"]["small_talk"]["interval"][0] == 0.0
    assert (s["dev"]["small_talk"]["rate"], s["test"]["small_talk"]["rate"]) == (1.0, 0.0)  # a number the gate can bound


def test_a_reworded_walk_item_takes_the_facts_of_its_gold_question():
    from scripts.answer_usefulness import resolve_walk

    walk = [{"wid": "w41", "question": "tum fee?", "must_contain": [], "paraphrase_of": "a03"},
            {"wid": "w02", "question": "hi", "must_contain": []}]
    out = resolve_walk(walk, {"a03": ["97"]})
    assert out[0]["must_contain"] == ["97"] and out[1]["must_contain"] == []
    import pytest
    with pytest.raises(SystemExit):
        resolve_walk([{"wid": "w9", "question": "x", "must_contain": [], "paraphrase_of": "zz"}], {})


def test_keyed_run_with_no_calls_only_regrades(monkeypatch, tmp_path):
    import scripts.answer_usefulness as au

    monkeypatch.setattr(au, "KEYED", tmp_path / "keyed.jsonl")
    asked = []
    monkeypatch.setattr(au, "ask_route", lambda client, q: asked.append(q) or {"error": "should not ask"})
    assert au.pending_questions([("walk", "w1", "hi", [], "small_talk")], max_calls=0) == []
    assert au.pending_questions([("walk", "w1", "hi", [], "small_talk")], max_calls=5) == [
        ("walk", "w1", "hi", [], "small_talk")]
    assert asked == []


def test_date_fact_matches_any_way_the_date_is_written():
    for text in ["closes on 31 May [1]", "closes May 31 [1]", "closes 31st May", "period 01.02. – 31.05.",
                 "until May 31st, 2027"]:
        assert has_all(["31 May"], text), text
    assert not has_all(["31 May"], "closes 31 March")
    assert not has_all(["1 May"], "closes 31 May")


def test_reviewed_fact_list_replaces_the_answer_hint_numbers(monkeypatch, tmp_path):

    import scripts.answer_usefulness as au

    gold = tmp_path / "gold.jsonl"
    gold.write_text(json.dumps({"qid": "b13", "question": "GRE for KIT if EHEA?", "kind": "fact",
                                "answer_hint": "No. GRE (Verbal 151, Quant 164) is not needed for EHEA degrees.",
                                "relevant_doc_ids": ["d"], "expect_refusal": False}) + "\n")
    checks = tmp_path / "checks.jsonl"
    monkeypatch.setattr(au, "GOLD", gold)
    monkeypatch.setattr(au, "CHECKS", checks)
    checks.write_text(json.dumps({"qid": "b13", "must_contain": [], "facts": ["EHEA"], "facts_reviewed_by": None}) + "\n")
    assert au.gold_facts()["b13"] == ["151", "164"]  # a draft list is not used
    checks.write_text(json.dumps({"qid": "b13", "must_contain": [], "facts": ["EHEA"], "facts_reviewed_by": "human"}) + "\n")
    assert au.gold_facts()["b13"] == ["EHEA"]


def test_stored_keyed_rows_are_graded_on_the_current_reviewed_facts(monkeypatch, tmp_path):

    import scripts.answer_usefulness as au

    def write(name, rows):
        p = tmp_path / name
        p.write_text("".join(json.dumps(r) + "\n" for r in rows))
        return p

    monkeypatch.setattr(au, "GOLD", write("gold.jsonl", [{
        "qid": "b13", "question": "GRE for KIT if EHEA?", "kind": "fact", "answer_hint": "GRE 151 not needed.",
        "relevant_doc_ids": ["d"], "expect_refusal": False}]))
    monkeypatch.setattr(au, "CHECKS", write("checks.jsonl", [
        {"qid": "b13", "must_contain": [], "facts": ["EHEA"], "facts_reviewed_by": "human"}]))
    monkeypatch.setattr(au, "WALK", write("walk.jsonl", [
        {"wid": "w9", "question": "kit gre?", "must_contain": [], "paraphrase_of": "b13", "expected": "answer",
         "reviewed_by": "human"}]))
    monkeypatch.setattr(au, "ROWS", write("keyless.jsonl", []))
    stored = {"question": "q", "facts": ["151"], "refused": False, "coverage": None, "citations": [],
              "text": "No GRE is needed with an EHEA degree [1].", "escalated": False, "usage": None}
    monkeypatch.setattr(au, "KEYED", write("keyed.jsonl", [
        {**stored, "set": "gold", "qid": "b13", "expected": None},
        {**stored, "set": "walk", "qid": "w9", "expected": "answer"}]))

    rows = au.grade_stored(threshold=0.5)
    assert [(r["qid"], r["facts"], r["bucket"]) for r in rows] == [("b13", ["EHEA"], "ok"), ("w9", ["EHEA"], "ok")]
    assert rows[1]["pass"]


@pytest.mark.parametrize("events, stored", [
    ([("answer", {"answered_by": "oneshot", "quoted": False})], True),
    ([("answer", {"answered_by": "oneshot", "quoted": True})], False),  # no model answer: the passages were quoted
    ([("escalated", {}), ("answer", {"answered_by": "agent", "quoted": False})], True),
    ([("escalated", {}), ("answer", {"answered_by": "oneshot", "quoted": False})], False),  # the agent was cut off
])
def test_only_what_the_model_wrote_counts_as_a_keyed_answer(events, stored):
    class Reply:
        status_code = 200

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def iter_lines(self):
            for name, data in events:
                yield f"event: {name}"
                yield "data: " + json.dumps(data)

    class Client:
        def stream(self, *_, **__):
            return Reply()

    assert ("error" not in ask_route(Client(), "q")) == stored
