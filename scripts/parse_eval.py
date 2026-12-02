"""Accuracy of paste-to-fill on 20 synthetic CVs (evaluation/datasets/parse_cases.jsonl). Needs GEMINI_API_KEY
(one call per CV, a repair call only on malformed output). Rows are appended to evaluation/results/parse_eval.jsonl
as they finish, so a run stopped by quota resumes; the summary goes to evaluation/results/parse_eval.json.

  make eval-parse                       # run what is missing, then summarise
  make eval-parse ARGS="--limit 5"      # at most 5 CVs this run
  make eval-parse ARGS="--summary-only" # no LLM calls"""

import argparse
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from core.config import get_settings  # noqa: E402
from evaluation.parse_eval import load_cases, score_case, summarize  # noqa: E402
from generation.llm_client import LLMClient, is_provider_error  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
CASES, ROWS, OUT = (ROOT / "evaluation" / p for p in ("datasets/parse_cases.jsonl", "results/parse_eval.jsonl", "results/parse_eval.json"))


def main(argv: list[str] | None = None, llm=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=None)
    ap.add_argument("--delay", type=float, default=5.0, help="seconds between calls")
    ap.add_argument("--summary-only", action="store_true")
    args = ap.parse_args(argv)
    rows = [json.loads(x) for x in ROWS.read_text().splitlines()] if ROWS.exists() else []
    done = {r["id"] for r in rows}
    todo = [c for c in load_cases(CASES) if c["id"] not in done][: args.limit]
    if todo and not args.summary_only:
        llm = llm or LLMClient(get_settings())
        if not llm.available:
            print("no LLM key configured (GEMINI_API_KEY)")
            return 1
        for case in todo:
            try:
                row = score_case(case, llm)
            except Exception as e:  # noqa: BLE001
                if not is_provider_error(e):
                    raise
                print(f"stopped at {case['id']}: {type(e).__name__}; run again to resume")
                break
            rows.append(row)
            with ROWS.open("a") as f:
                f.write(json.dumps(row) + "\n")
            time.sleep(args.delay)
    summary = summarize(rows)
    OUT.write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps({k: v for k, v in summary.items() if k != "wrong_or_false"}, indent=2))
    return 0 if len(rows) == len(load_cases(CASES)) else 2


if __name__ == "__main__":
    sys.exit(main())
