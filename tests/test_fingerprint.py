"""The fingerprint of the measured code: it moves when a score could move, and an old answer never looks new."""

import json
import subprocess
import sys

import pytest

from core.config import load_settings
from evaluation import fingerprint as fp


def digest(tmp_path, source: str) -> str:
    (tmp_path / "retrieval").mkdir(exist_ok=True)
    (tmp_path / "retrieval/hybrid.py").write_text(source)
    return fp.code_digest(["retrieval/*.py"], tmp_path)


def test_comments_docstrings_and_layout_do_not_count_as_a_change(tmp_path):
    before = digest(tmp_path, '"""Old."""\ndef f(k):\n    """Doc."""\n    return 1 / (60 + k)\n')
    after = digest(tmp_path, '"""New words."""\n\n\ndef f(k):\n    # why 60\n    return 1 / (60 +\n                k)\n')
    assert before == after


@pytest.mark.parametrize("source", ["def f(k):\n    return 1 / (61 + k)\n", "PROMPT = 'Cite every claim'\n", ""])
def test_changed_code_or_a_changed_prompt_counts(tmp_path, source):
    assert digest(tmp_path, "def f(k):\n    return 1 / (60 + k)\nPROMPT = 'Cite'\n") != digest(tmp_path, source)


def test_every_file_that_can_move_a_score_is_tracked():
    tracked = {p for patterns in fp.FILES.values() for p in fp.files(patterns)}
    for folder in ("retrieval", "generation", "agent", "ingestion"):
        missing = set((fp.REPO / folder).glob("*.py")) - tracked - {fp.REPO / p for p in fp.NOT_TRACKED}
        assert {p.name for p in missing} <= {"__init__.py"}, folder


@pytest.mark.parametrize("script, part", [("evaluation/runner.py", "benchmark"), ("evaluation/ablation.py", "ablation"),
                                          ("scripts/retrieval_funnel.py", "funnel"),
                                          ("scripts/answer_usefulness.py", "usefulness")])
def test_the_script_that_computes_a_score_is_tracked(script, part):
    assert fp.REPO / script in fp.files(fp.FILES[part])


def test_a_pattern_that_matches_nothing_is_an_error(tmp_path):
    with pytest.raises(FileNotFoundError):
        fp.code_digest(["retrieval/gone.py"], tmp_path)


@pytest.mark.parametrize("section, field, value, moved", [
    ("retrieval", "rerank_n", 3, ["search"]),
    ("chunking", "target_tokens", 1, ["search"]),
    ("models", "rerank_model", "other/model", ["search"]),
    ("generation", "refusal_threshold", 0.9, ["answers"]),
    ("models", "llm_model", "other-model", ["model"]),
    ("agent", "max_steps", 2, ["model"]),
    ("retrieval", "qdrant_url", "http://elsewhere", []),
    ("models", "llm_timeout_s", 5.0, []),  # waiting longer changes no answer
    ("serve", "rate_per_minute", 5, []),
])
def test_a_setting_moves_only_the_part_it_belongs_to(section, field, value, moved):
    old = fp.stamp(load_settings())
    settings = load_settings()
    setattr(getattr(settings, section), field, value)
    assert fp.changed(old, fp.PARTS, settings) == moved


def test_a_stamp_without_a_part_counts_as_changed():
    settings = load_settings()
    old = {k: v for k, v in fp.stamp(settings).items() if k != "answers"}
    assert fp.changed(old, ["search", "answers"], settings) == ["answers"]


def test_a_summary_over_rows_of_an_earlier_run_keeps_their_stamp():
    """Paid runs resume over days, and --summary-only regrades. Today's code did not write those answers."""
    settings, old = load_settings(), {"measured_on": "2026-11-21", "search": "old"}
    assert fp.stamp_rows(settings, earlier_rows=True, summary={"code": old}) == old
    assert fp.stamp_rows(settings, earlier_rows=False, summary={"code": old}) == fp.stamp(settings)
    assert fp.stamp_rows(settings, earlier_rows=True, summary={}) == {}  # unknown is not "current"


def test_a_stamp_is_plain_json():
    assert json.loads(json.dumps(fp.stamp(load_settings()))).keys() == {"measured_on", *fp.PARTS}


def test_the_api_starts_without_reading_the_source_files():
    code = "import sys, api.main; sys.exit('evaluation.fingerprint' in sys.modules)"
    assert subprocess.run([sys.executable, "-c", code], cwd=fp.REPO).returncode == 0
