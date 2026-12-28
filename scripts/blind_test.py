"""The blind test, once: python scripts/blind_test.py --max-calls N

Asks every question of evaluation/datasets/blind_qa.jsonl through the real POST /chat/stream in `auto` mode, with the
key from .env. The questions were committed before any answer existed, and nothing may be tuned on the result, so the
script refuses to start while a label is unreviewed or the code has uncommitted changes, and refuses to run again once
a result exists. A run stopped by quota continues, but only on the same commit and the same questions.

A fact may list accepted wordings: "May 31|31 May".

Writing the answers showed that four pages were missing and that the parser dropped text on a fifth. Both were fixed
before the run, so the result is also given without those questions."""

import argparse
import hashlib
import json
import subprocess
import sys
from datetime import date
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))

from evaluation.answer_usefulness import has_all, wilson  # noqa: E402
from scripts.answer_usefulness import ask_route, load_jsonl, route_client  # noqa: E402

BLIND = REPO / "evaluation/datasets/blind_qa.jsonl"
ROWS = REPO / "evaluation/results/blind_test.jsonl"
OUT = REPO / "evaluation/results/blind_test.json"
NEW_PAGES = ("h03", "h17", "h41", "h60")  # answered only by pages added because of these questions
PARSER_FIX = ("h58",)  # the page was there, its deadline was dropped


def has_facts(facts: list[str], text: str) -> bool:
    return bool(facts) and all(any(has_all([way], text) for way in f.split("|")) for f in facts)


def why_not(items: list[dict], stored: list[dict], stamp: dict, finished: bool, dirty: bool) -> str | None:
    """The reason this run may not start, or None."""
    if finished:
        return "the blind test has already been run; its result stands"
    if dirty:
        return "commit the code first: the result must name the commit it measured"
    for i in items:
        if i.get("reviewed_by") != "human":
            return f"{i['qid']}: the label has not been reviewed"
        if not i.get("expect_refusal") and not (i.get("facts") and i.get("evidence")):
            return f"{i['qid']}: an answerable question needs facts and a quote"
    if any({k: r[k] for k in stamp} != stamp for r in stored):
        return "the stored rows come from another commit or other questions"
    return None


def summarize(items: list[dict], rows: list[dict]) -> dict:
    """Graded from the stored answers. Whether a wrong answer is harmful is for a person to read."""
    by = {r["qid"]: r for r in rows}

    def share(passed: list[bool]) -> dict:
        return {"count": sum(passed), "of": len(passed), "interval": wilson(sum(passed), len(passed))}

    answerable = [i for i in items if not i.get("expect_refusal")]
    decline = [i for i in items if i.get("expect_refusal")]
    return {"fact_in_answer": share([not by[i["qid"]]["refused"] and has_facts(i["facts"], by[i["qid"]]["text"])
                                     for i in answerable]),
            "false_refusals": share([by[i["qid"]]["refused"] for i in answerable]),
            "declined": share([by[i["qid"]]["refused"] for i in decline]),
            "llm_calls": sum((r["usage"] or {}).get("llm_calls", 0) for r in rows)}


def summaries(items: list[dict], rows: list[dict]) -> dict:
    def without(qids: tuple[str, ...]) -> dict:
        return summarize([i for i in items if i["qid"] not in qids], [r for r in rows if r["qid"] not in qids])

    return {"all": without(()), "without_new_pages": without(NEW_PAGES),
            "without_new_pages_and_parser_fix": without(NEW_PAGES + PARSER_FIX)}


def git(*args: str) -> str:
    return subprocess.run(["git", *args], cwd=REPO, capture_output=True, text=True, check=True).stdout.strip()


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--max-calls", type=int, required=True, help="provider requests allowed in this run")
    args = ap.parse_args(argv)
    items, stored = load_jsonl(BLIND), load_jsonl(ROWS)
    stamp = {"commit": git("rev-parse", "HEAD"), "questions_sha256": hashlib.sha256(BLIND.read_bytes()).hexdigest()}
    changed = [line for line in git("status", "--porcelain", "--untracked-files=no").splitlines()
               if not line.endswith(ROWS.name)]
    if reason := why_not(items, stored, stamp, OUT.exists(), bool(changed)):
        raise SystemExit(reason)
    done = {r["qid"] for r in stored}
    with route_client(args.max_calls) as client:
        for item in items:
            if item["qid"] in done:
                continue
            raw = ask_route(client, item["question"])
            if "error" in raw or raw.get("quoted"):  # quoted: the model failed or the cap was reached
                print(f"stopped at {item['qid']}: {raw.get('error', 'the model gave no answer')}; run again to continue")
                return 1
            row = {"qid": item["qid"], **stamp, "run_on": date.today().isoformat(), **raw}
            with ROWS.open("a", encoding="utf-8") as fh:
                fh.write(json.dumps(row, ensure_ascii=False) + "\n")
    rows = load_jsonl(ROWS)
    result = {"set": "blind", **stamp, "run_on": sorted({r["run_on"] for r in rows}), **summaries(items, rows)}
    OUT.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
