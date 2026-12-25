"""frontend/src/generated/answers.json holds the stored answers of the home page: word for word from the evaluation run,
each number in the text with its source, and every source a page the UI may link to."""

import json
import re
from pathlib import Path

import pytest

from scripts.export_ui_answers import OUT, ROWS, _answer, render

ROOT = Path(__file__).resolve().parent.parent


def test_committed_file_matches_the_evaluation_run():
    assert (ROOT / OUT).read_text(encoding="utf-8") == render(), "stale: run `make ui-contract` and commit the file"


def test_answers_are_word_for_word_and_carry_nothing_else():
    stored = {r["question"]: r["text"] for r in map(json.loads, (ROOT / ROWS).read_text(encoding="utf-8").splitlines())}
    for a in json.loads(render()):
        assert a.keys() == {"question", "text", "citations"}
        assert stored[a["question"]] == a["text"]


def test_every_number_has_a_source_on_an_allowed_host():
    hosts = json.loads((ROOT / "frontend/src/generated/hosts.json").read_text(encoding="utf-8"))
    for a in json.loads(render()):
        cited = {int(n) for n in re.findall(r"\[(\d+)\]", a["text"])}
        assert cited == {c["marker"] for c in a["citations"]}
        assert all(re.match(r"https://([^/]+)/", c["url"])[1] in hosts for c in a["citations"])


@pytest.mark.parametrize("row", [{"qid": "x", "refused": True, "citations": [{}]}, {"qid": "x", "refused": False, "citations": []}])
def test_a_refusal_or_an_answer_without_sources_is_not_exported(row):
    with pytest.raises(ValueError):
        _answer(row)
