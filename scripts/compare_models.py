"""Which model writes the answers? python scripts/compare_models.py --arm quoted|llm [--limit N] [--max-calls N]

Every arm gets the same passages: the ranking saved by scripts/answer_usefulness.py, so no search model is loaded and
only the writer differs. Questions: the answerable gold items (development set) and the walk-set items that must be
declined ("traps"). Graded without a judge model, by evaluation/answer_usefulness.py.

  --arm quoted   no model: the quoted passages a visitor gets without a key
  --arm llm      the configured model; LLM_BASE_URL and LLM_MODEL point it at a local server (README, "Local model")
  --passages N   give the model N passages instead of the configured number; 0 asks it from memory, with no search
  --out NAME     write NAME.jsonl and NAME.json: a new ranking or prompt needs a new file, never mixed rows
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
from evaluation.answer_usefulness import has_all, leads_with, wilson  # noqa: E402
from evaluation.bootstrap import bootstrap_ci  # noqa: E402
from evaluation.fingerprint import stamp_rows  # noqa: E402
from generation.llm_client import LLMClient  # noqa: E402
from generation.prompt_builder import REFUSAL_TEXT  # noqa: E402
from schemas.common import Chunk, RetrievedChunk  # noqa: E402
from scripts.answer_usefulness import ROWS as RANKING  # noqa: E402
from scripts.answer_usefulness import WALK, gold_facts, grade, load_jsonl  # noqa: E402

RESULTS = REPO / "evaluation/results"
TRAPS = ("refuse", "out_of_scope")
# the shipped prompt without its evidence rules: same student, same length, same way to say "I don't know"
MEMORY_PROMPT = (
    "You are an assistant for students applying to master's programmes in Germany. Answer the question from what you "
    "know. Start with the answer itself: the first sentence gives the number, date or yes/no the question asks for. "
    "Keep it under about 120 words unless the question asks for a list. Never say whether the student is eligible. "
    f'If you do not know the answer, reply exactly: "{REFUSAL_TEXT}"'
)


def questions(ranking: list[dict], walk: list[dict], facts: dict[str, list[str]]) -> list[dict]:
    """The gold items with their reviewed facts, then the traps, each with its saved ranking."""
    trap_ids = {w["wid"] for w in walk if w["expected"] in TRAPS and w.get("reviewed_by") == "human"}
    gold = [{**r, "facts": facts[r["qid"]]} for r in ranking if r["set"] == "gold"]
    return gold + [{**r, "facts": []} for r in ranking if r["set"] == "walk" and r["qid"] in trap_ids]


def passages(row: dict, chunks: dict[str, Chunk]) -> list[RetrievedChunk]:
    """The saved ranking as the answer generator gets it. A chunk that is gone means the ranking is stale: KeyError."""
    return [RetrievedChunk(chunk=chunks[s["chunk_id"]], rerank_score=s["score"]) for s in row["scores"]]


def from_memory(question: str, facts: list[str], llm) -> dict:
    """The model alone. It cites nothing, so only the fact and the refusal are graded."""
    text = llm.complete([{"role": "system", "content": MEMORY_PROMPT}, {"role": "user", "content": question}]).strip()
    refused = REFUSAL_TEXT in text  # also when it adds a sentence: the reading that favours this arm on traps
    bucket = ("refused" if refused else "ok" if leads_with(facts, text) else "buried" if has_all(facts, text)
              else "missing")
    return {"refused": refused, "mode": "refusal" if refused else "memory", "refusal_reason": "model" if refused else None,
            "answer": text, "bucket": bucket}


def paired(rows: list[dict], base: str) -> dict:
    """Fact in the answer, each arm minus `base`, on the gold questions both answered. An interval holding 0 is noise."""
    by = {(r["arm"], r["qid"]): r["has_fact"] for r in rows if r["set"] == "gold"}
    out = {}
    for arm in dict.fromkeys(r["arm"] for r in rows if r["arm"] != base):
        diffs = [int(v) - int(by[base, q]) for (a, q), v in by.items() if a == arm and (base, q) in by]
        if diffs:
            out[arm] = {"n": len(diffs), "won": diffs.count(1), "lost": diffs.count(-1),
                        "diff": round(sum(diffs) / len(diffs), 3), "interval": bootstrap_ci(diffs)}
    return out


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
            "words_p50": statistics.median([len(r["answer"].split()) for r in gold if not r["refused"]] or [0]),
            "longest_prompt_tokens": max((r["prompt_tokens"] for r in asked), default=0),
        }
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--arm", choices=["quoted", "llm"])
    ap.add_argument("--limit", type=int)
    ap.add_argument("--max-calls", type=int, default=400)
    ap.add_argument("--passages", type=int, help="passages given to the model; 0 = none")
    ap.add_argument("--out", default="model_comparison")
    ap.add_argument("--summary-only", action="store_true")
    args = ap.parse_args(argv)
    out_rows, out = RESULTS / f"{args.out}.jsonl", RESULTS / f"{args.out}.json"
    old = json.loads(out.read_text(encoding="utf-8")) if out.exists() else {}
    code = stamp_rows(load_settings(), bool(load_jsonl(out_rows)), old)
    model = load_settings().models.llm_model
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
        arm = "quoted" if args.arm == "quoted" else model
        if args.passages is not None:
            if args.arm == "quoted" or not 0 <= args.passages <= settings.retrieval.rerank_n:
                ap.error(f"--passages goes with --arm llm and is 0 to {settings.retrieval.rerank_n}, the saved ranking")
            arm += f", {args.passages} passages"
            settings.generation.max_evidence_chunks = args.passages or settings.generation.max_evidence_chunks
        chunks = {c.chunk_id: c for c in map(Chunk.model_validate_json,
                  settings.resolve(settings.paths.processed_path).read_text(encoding="utf-8").splitlines())}
        done = {r["qid"] for r in load_jsonl(out_rows) if r["arm"] == arm}
        todo = [q for q in questions(load_jsonl(RANKING), load_jsonl(WALK), gold_facts()) if q["qid"] not in done]
        spent = 0
        with out_rows.open("a", encoding="utf-8") as f:
            for i, q in enumerate(todo[: args.limit], 1):
                if spent + 2 > args.max_calls:  # one answer is at most two calls
                    print(f"stopped at {spent} calls")
                    break
                start = time.perf_counter()
                with track_usage() as used:
                    g = (from_memory(q["question"], q["facts"], llm) if args.passages == 0 else
                         grade(q["question"], q["facts"], passages(q, chunks), settings, llm))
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
    rows = load_jsonl(out_rows)
    summary = {"code": code, "set": "development", "method": "same saved passages for every arm; reviewed facts, no judge model",
               "arms": summarize(rows)}
    if diffs := paired(rows, model):
        summary["fact_in_answer_minus_shipped"] = {"shipped": model, **diffs}
    out.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
