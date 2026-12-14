"""Answer-usefulness graders: does the shown answer carry the reviewed fact, where in the pipeline it was lost,
and whether the answer's shape fails a plain reader. Pure functions, no model, no index."""

from evaluation.answer_usefulness import bucket, has_all, shape_failures, summarize, walk_verdict
from generation.prompt_builder import REFUSAL_TEXT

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


def test_shape_flags_a_sentence_unrelated_to_the_question():
    answer = "Tuition fees are charged for students from third countries. [1]"
    assert "off_topic" in shape_failures("When do I need the APS certificate?", answer, [0.9], THRESHOLD, [])


def test_a_sentence_carrying_the_fact_is_on_topic_without_shared_words():
    answer = "The amount is 11,904 euros. [1]"
    assert shape_failures("How much money do I need in a blocked account?", answer, [0.9], THRESHOLD,
                          ["11904"]) == []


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
    assert grade_keyed({**raw, "text": "Apply online [1].\n\nIt closes 31 May."}, ["31"], {}, 0.2)["bucket"] == "buried"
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


def test_a_reworded_walk_item_takes_the_facts_of_its_gold_question():
    from scripts.answer_usefulness import resolve_walk

    walk = [{"wid": "w41", "question": "tum fee?", "must_contain": [], "paraphrase_of": "a03"},
            {"wid": "w02", "question": "hi", "must_contain": []}]
    out = resolve_walk(walk, {"a03": ["97"]})
    assert out[0]["must_contain"] == ["97"] and out[1]["must_contain"] == []
    import pytest
    with pytest.raises(SystemExit):
        resolve_walk([{"wid": "w9", "question": "x", "must_contain": [], "paraphrase_of": "zz"}], {})
