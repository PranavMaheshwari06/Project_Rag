"""The CI eval gate: a number under its floor, a missing number, a rule that checks nothing and numbers computed
on other inputs or with other code all fail; a paid result measured with other code is shown as stale."""

import hashlib
import json

import pytest

from core.config import load_settings
from evaluation.fingerprint import stamp
from scripts import check_gate

DOC = {"recall": {"@5": 0.8}, "refused": 13, "ok": True, "none": None, "ci": [0.4, 0.8],
       "configs": [{"name": "vector", "mrr": 0.1}, {"name": "hybrid_rerank", "mrr": 0.7}]}


def check(rules):
    return check_gate.failures(DOC, rules, "f.json", load_settings())


def test_numbers_inside_their_bounds_pass():
    assert check({"recall.@5": {"min": 0.77}, "refused": {"min": 13, "max": 13}, "ok": {"equals": True},
                  "configs.hybrid_rerank.mrr": {"min": 0.7}, "ci.0": {"min": 0.0}}) == []


def test_a_number_outside_its_bound_is_named():
    assert check({"recall.@5": {"min": 0.81}, "refused": {"max": 12}}) == [
        "f.json: recall.@5 = 0.8, required min 0.81",
        "f.json: refused = 13, required max 12",
    ]


@pytest.mark.parametrize("path, rule", [
    ("absent", {"min": 1}),
    ("configs.bm25.mrr", {"min": 0}),
    ("ci.5", {"min": 0}),
    ("recall.@5.deeper", {"min": 0}),
    ("none", {"min": 0}),
    ("ok", {"min": 0}),  # a boolean is not a number
    ("ok", {"equals": False}),
    ("refused", {}),  # a rule that checks nothing
    ("refused", {"mim": 1}),  # a typo
])
def test_anything_the_gate_cannot_check_fails(path, rule):
    assert len(check({path: rule})) == 1


def test_a_result_computed_on_other_inputs_fails(tmp_path):
    gold = tmp_path / "gold.jsonl"
    gold.write_text("old")
    doc = {"hash": hashlib.sha256(b"old").hexdigest(), "threshold": 0.5}
    rules = {"hash": {"sha256_of": str(gold)}, "threshold": {"equals_setting": "generation.refusal_threshold"}}
    settings = load_settings()
    settings.generation.refusal_threshold = 0.5
    assert check_gate.failures(doc, rules, "f.json", settings) == []
    gold.write_text("new")
    settings.generation.refusal_threshold = 0.6
    assert len(check_gate.failures(doc, rules, "f.json", settings)) == 2
    assert len(check_gate.failures(doc, {"hash": {"sha256_of": str(tmp_path / "gone")}}, "f.json", settings)) == 1


def old_stamp(*parts) -> dict:
    return {**stamp(load_settings()), "measured_on": "2026-11-20", **{p: "other" for p in parts}}


def test_a_free_score_measured_with_other_code_fails_and_says_what_to_run():
    rules = {"code": {"same_code": ["search", "answers"]}}
    assert check_gate.failures({"code": stamp(load_settings())}, rules, "f.json", load_settings()) == []
    assert check_gate.failures({"code": old_stamp("model")}, rules, "f.json", load_settings()) == []  # not its part
    [line] = check_gate.failures({"code": old_stamp("answers")}, rules, "f.json", load_settings())
    assert line == "f.json: code: measured on 2026-11-20, answers changed since; run `make scores`"
    assert len(check_gate.failures({}, rules, "f.json", load_settings())) == 1  # no stamp


def test_a_changed_setting_makes_a_free_score_old():
    doc, settings = {"code": stamp(load_settings())}, load_settings()
    settings.retrieval.rerank_n += 1
    assert len(check_gate.failures(doc, {"code": {"same_code": ["search"]}}, "f.json", settings)) == 1


def test_a_paid_score_measured_with_other_code_passes_but_is_listed_as_stale(tmp_path):
    result = tmp_path / "paid.json"
    result.write_text(json.dumps({"keyed": {"code": old_stamp("search", "model")}, "code": stamp(load_settings())}))
    parts = ["search", "answers", "model"]
    path = floors(tmp_path, {str(result): {"keyed.code": {"may_be_stale": parts}, "code": {"may_be_stale": parts}}})
    assert check_gate.run(load_settings(), path) == ([], 2)
    table = check_gate.stale_table(load_settings(), path)
    assert "(keyed) | 2026-11-20 | **stale**: search, model |" in table
    assert "| unchanged |" in table


def test_a_paid_score_without_a_stamp_fails():
    rules = {"code": {"may_be_stale": ["search", "answers"]}}
    assert len(check_gate.failures({"code": {"search": "x"}}, rules, "f.json", load_settings())) == 1


def test_a_readme_that_hides_a_stale_score_fails_until_it_is_rewritten(tmp_path, monkeypatch, capsys):
    result, readme = tmp_path / "paid.json", tmp_path / "README.md"
    result.write_text(json.dumps({"code": old_stamp("search")}))
    readme.write_text(f"before\n{check_gate.START}\n{check_gate.END}\nafter\n")
    settings = load_settings()
    settings.evaluation.readme_path = str(readme)
    monkeypatch.setattr(check_gate, "get_settings", lambda: settings)
    args = ["--floors", str(floors(tmp_path, {str(result): {"code": {"may_be_stale": ["search"]}}}))]
    assert check_gate.main(args) == 1 and "--readme" in capsys.readouterr().out
    assert check_gate.main([*args, "--readme"]) == 0
    assert "**stale**: search" in readme.read_text() and readme.read_text().endswith("after\n")
    assert check_gate.main(args) == 0
    assert "STALE" in capsys.readouterr().out


def floors(tmp_path, content):
    path = tmp_path / "floors.json"
    path.write_text(json.dumps(content))
    return path


def test_a_missing_result_file_fails(tmp_path):
    path = floors(tmp_path, {str(tmp_path / "gone.json"): {"a": {"min": 0}}})
    failed, _ = check_gate.run(load_settings(), path)
    assert len(failed) == 1 and "gone.json" in failed[0]


@pytest.mark.parametrize("content", [{}, {"_note": "only a note"}])
def test_a_floors_file_without_checks_is_not_a_pass(tmp_path, content):
    failed, checked = check_gate.run(load_settings(), floors(tmp_path, content))
    assert checked == 0 and failed


def test_a_source_that_lost_its_checks_fails(tmp_path):
    path = floors(tmp_path, {check_gate.LIVE: {}, "frontend/public/benchmark.json": {"gold_size": {"min": 1}}})
    failed, _ = check_gate.run(load_settings(), path)
    assert failed == [f"{check_gate.LIVE}: no checks listed"]


def test_invalid_eligibility_cases_fail(tmp_path, monkeypatch):
    monkeypatch.setattr(check_gate, "validate_cases", lambda cases, settings: ["case x: broken"])
    path = floors(tmp_path, {check_gate.LIVE: {"metrics.cases": {"min": 1}}})
    failed, _ = check_gate.run(load_settings(), path)
    assert len(failed) == 1 and "case x: broken" in failed[0]


def test_the_committed_floors_keep_every_source_and_a_perfect_eligibility_bar():
    committed = json.loads(load_settings().resolve(check_gate.FLOORS).read_text(encoding="utf-8"))
    assert {k for k in committed if not k.startswith("_")} == {
        check_gate.LIVE, "frontend/public/benchmark.json", "evaluation/results/refusal_calibration.json",
        "evaluation/results/agent_comparison.json", "evaluation/results/llm_refusal.json",
        "evaluation/results/auto_refusal.json", "evaluation/results/coverage_probe.json",
        "evaluation/results/answer_usefulness.json", "evaluation/results/retrieval_funnel.json",
        "evaluation/results/ablation.json", "evaluation/results/injection_probe.json",
        "evaluation/results/model_comparison.json"}
    for free, path, parts in (
            ("frontend/public/benchmark.json", "code", ["search", "answers", "scoring", "benchmark"]),
            ("evaluation/results/refusal_calibration.json", "code", ["search", "answers", "scoring", "benchmark"]),
            ("evaluation/results/answer_usefulness.json", "keyless.code", ["search", "answers", "scoring", "usefulness"]),
            ("evaluation/results/ablation.json", "code", ["search", "scoring", "ablation"]),
            ("evaluation/results/retrieval_funnel.json", "code", ["search", "answers", "scoring", "funnel"])):
        assert committed[free][path] == {"same_code": parts}
    assert committed["evaluation/results/retrieval_funnel.json"]["gold.items"] == {"min": 108}
    usefulness = committed["evaluation/results/answer_usefulness.json"]
    behaviours = ("answer", "clarify", "injection", "out_of_scope", "redirect_check", "refuse", "small_talk")
    assert {f"keyless.walk.by_expected.{s}.{b}.rate" for s in ("dev", "test") for b in behaviours} <= set(usefulness)
    assert {"keyless.gold.fact_up_front", "keyless.gold.fact_in_answer"} <= set(usefulness)
    # CI has no key: keyed numbers are recorded, and only their age is checked
    assert {k for k in usefulness if k.startswith("keyed.")} == {"keyed.code"}
    live = committed[check_gate.LIVE]
    assert live["metrics.headline_agreement.rate"] == live["metrics.criterion_agreement.rate"] == {"min": 1.0}
    assert live["metrics.false_positive_headlines"] == {"max": 0}
    assert live["metrics.cases"]["min"] >= 40 and live["metrics.criterion_agreement.total"]["min"] >= 213


def test_the_eligibility_cases_are_run_live(tmp_path):
    ok = {check_gate.LIVE: {"metrics.cases": {"min": 40}, "metrics.false_positive_headlines": {"max": 0}}}
    assert check_gate.run(load_settings(), floors(tmp_path, ok)) == ([], 2)
    too_high = {check_gate.LIVE: {"metrics.cases": {"min": 10_000}}}
    assert check_gate.main(["--floors", str(floors(tmp_path, too_high))]) == 1
