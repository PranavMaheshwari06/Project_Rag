"""Write frontend/src/generated/answers.json: a few answers the app gave in its last keyed evaluation run, word for
word, so the home page can show the chat while the server sleeps. Only answers that were given and that cite a page;
the model name, usage and grading stay out. tests/test_ui_answers.py fails when stale.

Usage: export_ui_answers.py (or `make ui-contract`)."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = "frontend/src/generated/answers.json"
ROWS = "evaluation/results/answer_usefulness_keyed.jsonl"
QUESTIONS = ["w23", "a14", "d06"]  # the first one is the example that is open on the page


def _answer(row: dict) -> dict:
    if row["refused"] or not row["citations"]:
        raise ValueError(f"{row['qid']} is not an answer with sources")
    return {"question": row["question"], "text": row["text"],
            "citations": [{"marker": c["marker"], "url": c["url"], "title": c["title"],
                           "section": c["section_path"].split(" > ")[-1]} for c in row["citations"]]}


def render() -> str:
    rows = {r["qid"]: r for r in map(json.loads, (ROOT / ROWS).read_text(encoding="utf-8").splitlines())}
    return json.dumps([_answer(rows[q]) for q in QUESTIONS], indent=2, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    (ROOT / OUT).write_text(render(), encoding="utf-8")
    print(f"wrote {OUT}")
