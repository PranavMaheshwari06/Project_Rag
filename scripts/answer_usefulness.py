"""Answer usefulness: python scripts/answer_usefulness.py [--limit N] [--keyed [--max-calls N]]

Runs every answerable gold question and every walk-set question (evaluation/datasets/walk_set.jsonl: questions as
students type them, each naming the behaviour it should get) through retrieval and the answer generator with no
model (the quoted-answer path). Grades the shown answer with evaluation/answer_usefulness.py: where the reviewed
fact was lost, which plain-reader rules the answer fails, and for the walk set whether the visitor got the named
behaviour. Gold facts: the reviewed per-part `facts` in evaluation/datasets/answer_checks.jsonl, else the numbers in
`answer_hint` plus its `must_contain` phrases.
Rows go to answer_usefulness_keyless.jsonl, the summary to answer_usefulness.json. Local corpus and models only:
no network, no key.

--keyed asks the same questions through the real POST /chat/stream in `auto` mode, in process, with the key from
.env: what a visitor sees at launch. Raw answers go to answer_usefulness_keyed.jsonl as they arrive (a re-run skips
the questions already there and only grades, at no cost); --max-calls is the route's own daily cap, so the run stops
cleanly at it. Visitor rate limits are lifted for the run; nothing else in the route changes. Needs the keyless rows
first: the keyed grade reuses their retrieval scores."""

import argparse
import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))

from core.config import load_settings  # noqa: E402
from evaluation.agent_eval import numbers  # noqa: E402
from evaluation.answer_usefulness import (  # noqa: E402
    bucket,
    has_all,
    leads_with,
    shape_failures,
    summarize,
    walk_summary,
    walk_verdict,
)
from evaluation.fingerprint import stamp, stamp_rows  # noqa: E402
from evaluation.retrieval_eval import load_gold  # noqa: E402
from generation.answer_generator import generate_answer  # noqa: E402
from generation.citation_mapper import map_citations  # noqa: E402
from generation.coverage import coverage_note  # noqa: E402
from generation.llm_client import LLMClient  # noqa: E402
from retrieval.pipeline import build_pipeline  # noqa: E402

GOLD = REPO / "evaluation/datasets/gold_qa.jsonl"
CHECKS = REPO / "evaluation/datasets/answer_checks.jsonl"
WALK = REPO / "evaluation/datasets/walk_set.jsonl"
ROWS = REPO / "evaluation/results/answer_usefulness_keyless.jsonl"
KEYED = REPO / "evaluation/results/answer_usefulness_keyed.jsonl"
OUT = REPO / "evaluation/results/answer_usefulness.json"


def load_jsonl(path: Path) -> list[dict]:
    if not path.exists():
        return []
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def grade(question: str, facts: list[str], retrieved, settings, llm) -> dict:
    draft = generate_answer(question, retrieved, settings, llm)
    text, citations = map_citations(draft.text, draft.evidence)
    if draft.refused and (note := coverage_note(question, settings, draft.scope)) is not None:
        text = note.message  # what the route shows instead of the bare refusal sentence
    scores = {rc.chunk.chunk_id: rc.rerank_score or 0.0 for rc in retrieved}
    stages = {
        "top10": has_all(facts, " ".join(rc.chunk.text for rc in retrieved)),
        "evidence": has_all(facts, " ".join(c.text for c in draft.evidence)),
        "answer": not draft.refused and has_all(facts, text),
        "lead": not draft.refused and leads_with(facts, text),
    }
    return {
        "refused": draft.refused, "mode": draft.mode, "refusal_reason": draft.refusal_reason, **stages,
        "bucket": bucket(draft.refused, **stages) if facts else None,
        "shape": [] if draft.refused else shape_failures(
            question, text, [scores.get(c.chunk_id, 0.0) for c in citations],
            settings.generation.refusal_threshold, facts),
        "answer": text,
        "cited": [{"doc_id": draft.evidence[c.marker - 1].doc_id, "score": round(scores.get(c.chunk_id, 0.0), 3)}
                  for c in citations],
        "scores": [{"chunk_id": rc.chunk.chunk_id, "score": round(rc.rerank_score or 0.0, 4)} for rc in retrieved],
    }


def gold_facts() -> dict[str, list[str]]:
    """qid -> the facts of every answerable gold item. A reviewed `facts` list in answer_checks (one fact per part
    of the question) replaces the default: every number in answer_hint, which also catches context numbers,
    plus the reviewed must_contain phrases."""
    rows = {r["qid"]: r for r in load_jsonl(CHECKS)}
    out = {}
    for g in load_gold(GOLD):
        if g.expect_refusal:
            continue
        r = rows.get(g.qid, {})
        out[g.qid] = (r["facts"] if r.get("facts") and r.get("facts_reviewed_by") == "human"
                      else sorted(numbers(g.answer_hint)) + r.get("must_contain", []))
    return out


def resolve_walk(walk: list[dict], facts: dict[str, list[str]]) -> list[dict]:
    """A reworded item (`paraphrase_of`) is graded on its gold question's facts, so the two cannot drift."""
    out = []
    for w in walk:
        if w.get("paraphrase_of"):
            if w["paraphrase_of"] not in facts:
                raise SystemExit(f"{w['wid']}: paraphrase_of {w['paraphrase_of']!r} is not an answerable gold item")
            w = {**w, "must_contain": facts[w["paraphrase_of"]]}
        out.append(w)
    return out


def walk_block(rows: list[dict], items: dict[str, dict]) -> dict:
    """The walk summary: shapes over every row, behaviour passes per split over reviewed items only."""
    for r in rows:
        item = items.get(r["qid"], {})
        r["split"], r["reviewed"] = item.get("split", "dev"), item.get("reviewed_by") == "human"
    scored = [r for r in rows if r["reviewed"]]
    return {**summarize(scored), "pass": sum(r["pass"] for r in scored), "of": len(scored),
            "by_expected": {**walk_summary(rows), "drafts": sum(w.get("reviewed_by") != "human" for w in items.values())}}


def pending_questions(todo: list[tuple], max_calls: int) -> list[tuple]:
    """The questions not yet in the keyed file. --max-calls 0 only regrades: once the daily cap is spent the route
    falls back to quoted answers, which must never be stored as keyed ones."""
    if max_calls <= 0:
        return []
    done = {(r["set"], r["qid"]) for r in load_jsonl(KEYED)}
    return [t for t in todo if (t[0], t[1]) not in done]


def ask_route(client, question: str) -> dict:
    """One `auto` request through the real route; the raw answer event, or why there was none."""
    name, events = None, {}
    with client.stream("POST", "/chat/stream", json={"query": question, "mode": "auto"}) as resp:
        if resp.status_code != 200:
            return {"error": f"HTTP {resp.status_code}"}
        for line in resp.iter_lines():
            if line.startswith("event: "):
                name = line[len("event: "):]
            elif line.startswith("data: "):
                events.setdefault(name, []).append(json.loads(line[len("data: "):]))
    if "answer" not in events:
        return {"error": (events.get("error") or [{"detail": "no answer event"}])[-1]["detail"]}
    ans = events["answer"][-1]
    # the app falls back to quoted passages, or to one-shot's refusal, when the provider fails or the call cap is reached
    if ans.get("quoted") or ("escalated" in events and ans["answered_by"] != "agent"):
        return {"error": "the model gave no answer"}
    return {"escalated": "escalated" in events, "steps": len(events.get("step", [])),
            **{k: ans.get(k) for k in ("answered_by", "text", "refused", "refusal_reason", "citations", "coverage",
                                       "usage")}}


def grade_keyed(raw: dict, facts: list[str], scores: dict[str, float], threshold: float) -> dict:
    """Grade a stored keyed answer. The agent reads its own passages, so the stage before the answer is not
    traced: a lost fact is `missing`. Cited scores are known only for passages the plain search also returned."""
    refused = raw["refused"]
    text = raw["coverage"]["message"] if refused and raw["coverage"] else raw["text"]
    answer = not refused and has_all(facts, text)
    lead = not refused and leads_with(facts, text)
    b = None if not facts else "refused" if refused else "ok" if lead else "buried" if answer else "missing"
    cited = [scores[c["chunk_id"]] for c in raw["citations"] if c["chunk_id"] in scores]
    return {"answer": answer, "lead": lead, "bucket": b, "shown": text,
            "shape": [] if refused else shape_failures(raw["question"], text, cited, threshold, facts)}


def grade_stored(threshold: float) -> list[dict]:
    """Grade every stored keyed answer on today's reviewed facts. The `facts` saved with a row are the ones current
    when it was asked; a later fact review must regrade it at no cost, not be shadowed by the old list."""
    facts = gold_facts()
    now = {("gold", q): f for q, f in facts.items()}
    now |= {("walk", w["wid"]): w["must_contain"] for w in resolve_walk(load_jsonl(WALK), facts)}
    keyless = {(r["set"], r["qid"]): r for r in load_jsonl(ROWS)}
    rows = []
    for raw in load_jsonl(KEYED):
        raw = {**raw, "facts": now[(raw["set"], raw["qid"])]}  # KeyError: a stored row for a removed item
        scores = {c["chunk_id"]: c["score"] for c in keyless.get((raw["set"], raw["qid"]), {}).get("scores", [])}
        g = grade_keyed(raw, raw["facts"], scores, threshold)
        if raw["set"] == "walk":
            g["pass"] = walk_verdict(raw["expected"], raw["refused"], g["shown"], len(raw["citations"]),
                                     g["bucket"])
        rows.append({**raw, **g})
    return rows


def route_client(max_calls: int):
    """The real app in process, visitor limits lifted; `max_calls` is the route's own daily cap."""
    from fastapi.testclient import TestClient

    from api.dependencies import get_settings
    from api.main import create_app

    serve = get_settings().serve  # the route's own settings object (cached), before the app reads it
    serve.daily_llm_calls = max_calls
    for field in ("rate_per_minute", "rate_per_day", "llm_per_minute", "llm_per_day", "llm_calls_per_client",
                  "written_per_minute", "written_per_day"):
        setattr(serve, field, 10**6)  # one client asks everything; the daily cap above still bounds the cost
    if not get_settings().llm_api_key:
        raise SystemExit("GEMINI_API_KEY is not set in .env")
    return TestClient(create_app())


def run_keyed(settings, max_calls: int, limit: int | None) -> dict:
    if not load_jsonl(ROWS):
        raise SystemExit("run the keyless grade first: the keyed grade reuses its rows")
    app = route_client(max_calls)
    facts = gold_facts()
    walk_items = [w for w in resolve_walk(load_jsonl(WALK), facts) if w.get("reviewed_by") == "human"]  # no spend on drafts
    todo = [("gold", g.qid, g.question, facts[g.qid], None) for g in load_gold(GOLD) if not g.expect_refusal][:limit]
    todo += [("walk", w["wid"], w["question"], w["must_contain"], w["expected"]) for w in walk_items[:limit]]
    stopped = None
    with app as client:
        for set_, qid, question, asked_facts, expected in pending_questions(todo, max_calls):
            raw = ask_route(client, question)
            if "error" in raw:
                stopped = f"{qid}: {raw['error']}"
                break
            with KEYED.open("a", encoding="utf-8") as fh:
                fh.write(json.dumps({"set": set_, "qid": qid, "question": question, "facts": asked_facts,
                                     "expected": expected, **raw}, ensure_ascii=False) + "\n")

    rows = grade_stored(settings.generation.refusal_threshold)
    gold = [r for r in rows if r["set"] == "gold"]
    walk = [r for r in rows if r["set"] == "walk"]
    return {"gold": summarize(gold),
            "walk": walk_block(walk, {w["wid"]: w for w in load_jsonl(WALK)}),
            "escalated": sum(r["escalated"] for r in rows),
            "llm_calls": sum((r["usage"] or {}).get("llm_calls", 0) for r in rows),
            "stopped": stopped}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=None)
    ap.add_argument("--keyed", action="store_true", help="ask through the real route with the key (costs calls)")
    ap.add_argument("--max-calls", type=int, default=300, help="provider requests allowed in this run")
    args = ap.parse_args(argv)

    if args.keyed:
        summary = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
        settings, old = load_settings(), summary.get("keyed", {})
        code = stamp_rows(settings, bool(load_jsonl(KEYED)), old)
        summary["keyed"] = {"code": code, **run_keyed(settings, args.max_calls, args.limit)}
        OUT.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(summary["keyed"], indent=2))
        return 0

    settings = load_settings()
    settings.llm_api_key = None  # the quoted-answer path, whatever the environment holds
    llm = LLMClient(settings)
    pipeline = build_pipeline(settings)
    facts_of = gold_facts()
    items = [g for g in load_gold(GOLD) if not g.expect_refusal][: args.limit]
    walk_items = [w for w in resolve_walk(load_jsonl(WALK), facts_of) if w.get("reviewed_by") == "human"]

    def search(q: str):
        return pipeline.search(q, mode="hybrid_rerank", top_k=settings.retrieval.rerank_n)

    gold = []
    for g in items:
        facts = facts_of[g.qid]
        gold.append({"set": "gold", "qid": g.qid, "kind": g.kind, "question": g.question, "facts": facts,
                     **grade(g.question, facts, search(g.question), settings, llm)})
    walk = []
    for w in walk_items[: args.limit]:
        r = grade(w["question"], w["must_contain"], search(w["question"]), settings, llm)
        walk.append({"set": "walk", "qid": w["wid"], "expected": w["expected"], "question": w["question"],
                     "facts": w["must_contain"], **r,
                     "pass": walk_verdict(w["expected"], r["refused"], r["answer"], len(r["cited"]), r["bucket"])})

    ROWS.parent.mkdir(parents=True, exist_ok=True)
    ROWS.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in gold + walk), encoding="utf-8")
    summary = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}  # keep the keyed block
    summary["keyless"] = {"code": stamp(settings), "gold": summarize(gold), "walk": walk_block(walk, {w["wid"]: w for w in load_jsonl(WALK)})}
    OUT.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
