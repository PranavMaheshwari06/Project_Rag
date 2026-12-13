"""Answer usefulness: python scripts/answer_usefulness.py [--limit N]

Runs every answerable gold question and every walk-set question (evaluation/datasets/walk_set.jsonl: questions as
students type them, each naming the behaviour it should get) through retrieval and the answer generator with no
model (the quoted-answer path). Grades the shown answer with evaluation/answer_usefulness.py: where the reviewed
fact was lost, which plain-reader rules the answer fails, and for the walk set whether the visitor got the named
behaviour. Gold facts are the numbers in `answer_hint` plus the phrases in evaluation/datasets/answer_checks.jsonl.
Rows go to answer_usefulness_keyless.jsonl, the summary to answer_usefulness.json. Local corpus and models only:
no network, no key."""

import argparse
import json
import sys
from collections import Counter
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))

from core.config import load_settings  # noqa: E402
from evaluation.agent_eval import numbers  # noqa: E402
from evaluation.answer_usefulness import bucket, has_all, shape_failures, summarize, walk_verdict  # noqa: E402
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
        "lead": not draft.refused and has_all(facts, text.split("\n\n")[0]),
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
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=None)
    args = ap.parse_args(argv)

    settings = load_settings()
    settings.llm_api_key = None  # the quoted-answer path, whatever the environment holds
    llm = LLMClient(settings)
    pipeline = build_pipeline(settings)
    checks = {r["qid"]: r["must_contain"] for r in load_jsonl(CHECKS)}
    items = [g for g in load_gold(GOLD) if not g.expect_refusal][: args.limit]

    def search(q: str):
        return pipeline.search(q, mode="hybrid_rerank", top_k=settings.retrieval.rerank_n)

    gold = []
    for g in items:
        facts = sorted(numbers(g.answer_hint)) + checks.get(g.qid, [])
        gold.append({"set": "gold", "qid": g.qid, "kind": g.kind, "question": g.question, "facts": facts,
                     **grade(g.question, facts, search(g.question), settings, llm)})
    walk = []
    for w in load_jsonl(WALK)[: args.limit]:
        r = grade(w["question"], w["must_contain"], search(w["question"]), settings, llm)
        walk.append({"set": "walk", "qid": w["wid"], "expected": w["expected"], "question": w["question"],
                     "facts": w["must_contain"], **r,
                     "pass": walk_verdict(w["expected"], r["refused"], r["answer"], len(r["cited"]), r["bucket"])})

    ROWS.parent.mkdir(parents=True, exist_ok=True)
    ROWS.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in gold + walk), encoding="utf-8")
    by_expected = Counter(r["expected"] for r in walk)
    passed = Counter(r["expected"] for r in walk if r["pass"])
    summary = {"keyless": {
        "gold": summarize(gold),
        "walk": {**summarize(walk), "pass": sum(passed.values()), "of": len(walk),
                 "by_expected": {e: f"{passed[e]}/{n}" for e, n in sorted(by_expected.items())}},
    }}
    OUT.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
