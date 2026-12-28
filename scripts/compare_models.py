"""Which model writes the answers? python scripts/compare_models.py --arm quoted|llm [--limit N] [--max-calls N]

Every arm gets the same passages: the ranking saved by scripts/answer_usefulness.py, so no search model is loaded and
only the writer differs. Questions: the answerable gold items (development set) and the walk-set items that must be
declined ("traps"). Graded without a judge model, by evaluation/answer_usefulness.py.

  --arm quoted   no model: the quoted passages a visitor gets without a key
  --arm llm      the configured model; LLM_BASE_URL and LLM_MODEL point it at a local server (README, "Local model")
  --summary-only no calls: write the summary of the rows that exist

Rows are appended to evaluation/results/model_comparison.jsonl as they arrive, so a stopped run continues; the summary
goes to model_comparison.json. --max-calls is a hard stop for a model that costs money."""

import argparse
import json
import statistics
import sys
import time
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))

from core.config import load_settings  # noqa: E402
from core.metrics import track_usage  # noqa: E402
from evaluation.answer_usefulness import wilson  # noqa: E402
from evaluation.fingerprint import stamp_rows  # noqa: E402
from generation.llm_client import LLMClient  # noqa: E402
from schemas.common import Chunk, RetrievedChunk  # noqa: E402
from scripts.answer_usefulness import ROWS as RANKING  # noqa: E402
from scripts.answer_usefulness import WALK, gold_facts, grade, load_jsonl  # noqa: E402

OUT_ROWS = REPO / "evaluation/results/model_comparison.jsonl"
OUT = REPO / "evaluation/results/model_comparison.json"
TRAPS = ("refuse", "out_of_scope")


def questions(ranking: list[dict], walk: list[dict], facts: dict[str, list[str]]) -> list[dict]:
    """The gold items with their reviewed facts, then the traps, each with its saved ranking."""
    trap_ids = {w["wid"] for w in walk if w["expected"] in TRAPS and w.get("reviewed_by") == "human"}
    gold = [{**r, "facts": facts[r["qid"]]} for r in ranking if r["set"] == "gold"]
    return gold + [{**r, "facts": []} for r in ranking if r["set"] == "walk" and r["qid"] in trap_ids]


def passages(row: dict, chunks: dict[str, Chunk]) -> list[RetrievedChunk]:
    """The saved ranking as the answer generator gets it. A chunk that is gone means the ranking is stale: KeyError."""
    return [RetrievedChunk(chunk=chunks[s["chunk_id"]], rerank_score=s["score"]) for s in row["scores"]]


def share(k: int, n: int) -> dict:
    return {"count": k, "of": n, "rate": round(k / n, 3) if n else None, "interval": wilson(k, n)}


def summarize(rows: list[dict]) -> dict:
    out = {}
    for arm in dict.fromkeys(r["arm"] for r in rows):
        mine = [r for r in rows if r["arm"] == arm]
        gold, traps = [r for r in mine if r["set"] == "gold"], [r for r in mine if r["set"] == "walk"]
        asked = [r for r in mine if r["calls"]]
        wrote = [r for r in asked if r["mode"] == "llm" or r["refusal_reason"] == "uncited"]
        out[arm] = {
            "fact_in_answer": share(sum(r["has_fact"] for r in gold), len(gold)),
            "fact_up_front": share(sum(r["up_front"] for r in gold), len(gold)),
            "false_refusals": share(sum(r["refused"] for r in gold), len(gold)),
            "traps_answered": share(sum(not r["refused"] for r in traps), len(traps)),
            # of the answers the model tried to give: a valid [n] marker at the first try, and after the one repair
            "cited_first_try": share(sum(r["calls"] == 1 and r["mode"] == "llm" for r in wrote), len(wrote)),
            "cited": share(sum(r["mode"] == "llm" for r in wrote), len(wrote)),
            "calls": sum(r["calls"] for r in mine),
            "seconds_p50": round(statistics.median(r["seconds"] for r in asked), 2) if asked else None,
            "seconds_max": round(max(r["seconds"] for r in asked), 2) if asked else None,
            "words_p50": statistics.median(len(r["answer"].split()) for r in gold if not r["refused"]),
            "longest_prompt_tokens": max((r["prompt_tokens"] for r in asked), default=0),
        }
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--arm", choices=["quoted", "llm"])
    ap.add_argument("--limit", type=int)
    ap.add_argument("--max-calls", type=int, default=400)
    ap.add_argument("--summary-only", action="store_true")
    args = ap.parse_args(argv)
    old = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    code = stamp_rows(load_settings(), bool(load_jsonl(OUT_ROWS)), old)
    if not args.summary_only:
        if not args.arm:
            ap.error("--arm is needed")
        settings = load_settings()
        if args.arm == "quoted":
            settings.llm_api_key = None
        settings.models.llm_fallback_models = []  # a row is filed under one model, so no other may answer it
        llm = LLMClient(settings)
        if args.arm == "llm" and not llm.available:
            ap.error("no model configured: set GEMINI_API_KEY, or LLM_BASE_URL and LLM_MODEL")
        arm = "quoted" if args.arm == "quoted" else settings.models.llm_model
        chunks = {c.chunk_id: c for c in map(Chunk.model_validate_json,
                  settings.resolve(settings.paths.processed_path).read_text(encoding="utf-8").splitlines())}
        done = {r["qid"] for r in load_jsonl(OUT_ROWS) if r["arm"] == arm}
        todo = [q for q in questions(load_jsonl(RANKING), load_jsonl(WALK), gold_facts()) if q["qid"] not in done]
        spent = 0
        with OUT_ROWS.open("a", encoding="utf-8") as f:
            for i, q in enumerate(todo[: args.limit], 1):
                if spent + 2 > args.max_calls:  # one answer is at most two calls
                    print(f"stopped at {spent} calls")
                    break
                start = time.perf_counter()
                with track_usage() as used:
                    g = grade(q["question"], q["facts"], passages(q, chunks), settings, llm)
                spent += used.calls
                if used.calls and g["mode"] == "extractive":  # the model failed and the quoted fallback answered
                    raise SystemExit(f"{q['qid']}: the model gave no answer; nothing stored for it, run again")
                row = {"arm": arm, "set": q["set"], "qid": q["qid"], "seconds": round(time.perf_counter() - start, 2),
                       "calls": used.calls, "prompt_tokens": used.prompt_tokens, "completion_tokens": used.completion_tokens,
                       "has_fact": g["bucket"] in ("ok", "buried"), "up_front": g["bucket"] == "ok",
                       **{k: g[k] for k in ("refused", "mode", "refusal_reason", "answer")}}
                f.write(json.dumps(row, ensure_ascii=False) + "\n")
                f.flush()
                if i % 20 == 0:
                    print(f"{i}/{len(todo)}", flush=True)
    summary = {"code": code, "set": "development", "method": "same saved passages for every arm; reviewed facts, no judge model",
               "arms": summarize(load_jsonl(OUT_ROWS))}
    OUT.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
