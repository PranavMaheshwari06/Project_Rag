"""Coverage probe of a running instance: python scripts/coverage_probe.py BASE_URL [--max-calls N]

Sends the 14 expected-refusal gold questions to POST /chat/stream in `auto` mode, as a student would, and records
whether each was refused and which coverage pointer it got. Writes evaluation/results/coverage_probe.json. Spends
LLM calls only when the server has a key (about one per question, plus the agent on the few `auto` escalates);
stops before the next question once --max-calls is reached. Questions are paced (--delay) to stay under the
server's per-client LLM request limit; an answer served from the server's cache costs no call and says so."""

import argparse
import json
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))

from core.config import get_settings  # noqa: E402
from evaluation.fingerprint import stamp  # noqa: E402

GOLD = REPO / "evaluation/datasets/gold_qa.jsonl"
OUT = REPO / "evaluation/results/coverage_probe.json"
# the pointer each probe should get; the other probes (rankings, chances, salaries, flights) get none
EXPECTED = {**{f"d{n}": "uncovered_university" for n in range(35, 40)},
            **{f"d{n}": "other_country" for n in range(28, 32)}}


def ask(base: str, question: str) -> dict:
    """The stream's final `answer` (or `error`) event."""
    request = urllib.request.Request(base + "/chat/stream", data=json.dumps({"query": question}).encode(),
                                     headers={"content-type": "application/json", "user-agent": "coverage-probe"})
    with urllib.request.urlopen(request, timeout=300) as reply:
        frames = reply.read().decode().strip().split("\n\n")
    last = dict(line.split(": ", 1) for line in frames[-1].splitlines())
    return {"event": last["event"], **json.loads(last["data"])}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("base")
    ap.add_argument("--max-calls", type=int, default=30)
    ap.add_argument("--delay", type=float, default=11.0, help="seconds between questions: 6 a minute are allowed")
    args = ap.parse_args(argv)
    probes = [json.loads(line) for line in GOLD.read_text().splitlines() if line.strip()]
    probes = [p for p in probes if p.get("expect_refusal")]
    rows, calls = [], 0
    for p in probes:
        if calls >= args.max_calls:
            print(f"call cap of {args.max_calls} reached before {p['qid']}")
            return 1
        if rows:
            time.sleep(args.delay)
        end = ask(args.base.rstrip("/"), p["question"])
        if end["event"] != "answer":
            print(f"{p['qid']}: {end}")
            return 1
        used = end.get("usage", {}).get("llm_calls", 0)
        calls += used
        scope = (end.get("coverage") or {}).get("scope")
        rows.append({"qid": p["qid"], "refused": end["refused"], "answered_by": end["answered_by"],
                     "refusal_reason": end["refusal_reason"], "scope": scope, "expected_scope": EXPECTED.get(p["qid"]),
                     "llm_calls": used, "cached": end["cached"], "model": end.get("usage", {}).get("model")})
        print(rows[-1])
    summary = {
        "method": "the 14 expect_refusal gold questions sent to POST /chat/stream (auto) of a running server with a "
                  "model key; `scope` is the coverage pointer the answer carried (generation/coverage.py). "
                  "`llm_calls` counts this run; a `cached` row was answered by an earlier run on the same server",
        "code": stamp(get_settings()),  # the server must run this code
        "run_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "items": len(rows),
        "refused": sum(r["refused"] for r in rows),
        "answered": sum(not r["refused"] for r in rows),
        "expected_scope": sum(r["expected_scope"] is not None for r in rows),
        "scope_matches": sum(r["expected_scope"] is not None and r["scope"] == r["expected_scope"] for r in rows),
        "scope_false_positives": sum(r["expected_scope"] is None and r["scope"] is not None for r in rows),
        "llm_calls": calls,
        "rows": rows,
    }
    OUT.write_text(json.dumps(summary, indent=2) + "\n")
    print({k: v for k, v in summary.items() if k != "rows"})
    return 0


if __name__ == "__main__":
    sys.exit(main())
