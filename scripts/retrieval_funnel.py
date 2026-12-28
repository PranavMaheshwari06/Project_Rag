"""Retrieval funnel: python scripts/retrieval_funnel.py [--limit N]

For every answerable gold question and every reviewed walk question with facts, the first retrieval stage that
loses the reviewed facts: corpus -> candidates (dense top-k plus BM25 top-k) -> pool (what the reranker sees) ->
refusal gate -> evidence (the passages the answer is written from). Each stage is the real pipeline call (`search`
in its vector, bm25, hybrid and hybrid_rerank modes), so a retrieval change shows up here as a visitor gets it.
Also: how many distinct pages the evidence holds, and whether each expected refusal still falls under the gate.
Local corpus and models only: no network, no key. Writes evaluation/results/retrieval_funnel.json."""

import argparse
import json
import sys
from collections import Counter
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))

from core.config import load_settings  # noqa: E402
from evaluation.answer_usefulness import has_all, wilson  # noqa: E402
from evaluation.fingerprint import stamp  # noqa: E402
from evaluation.retrieval_eval import load_gold  # noqa: E402
from retrieval.pipeline import build_pipeline  # noqa: E402
from scripts.answer_usefulness import GOLD, WALK, gold_facts, load_jsonl, resolve_walk  # noqa: E402

OUT = REPO / "evaluation/results/retrieval_funnel.json"
STAGES = ("corpus", "candidates", "pool", "gate", "evidence")


def holds(facts: list[str], texts: list[str]) -> bool:
    """Every fact sits somewhere in these texts (not necessarily in one of them)."""
    return has_all(facts, " ".join(texts))


def first_lost(facts: list[str], corpus: list[str], candidates: list[str], pool: list[str], passed: bool,
               evidence: list[str]) -> str | None:
    """The first stage that no longer holds every fact; None when the evidence holds them all."""
    if not all(any(has_all([f], t) for t in corpus) for f in facts):
        return "corpus"
    for stage, texts in (("candidates", candidates), ("pool", pool)):
        if not holds(facts, texts):
            return stage
    if not passed:
        return "gate"
    return None if holds(facts, evidence) else "evidence"


def summarize(rows: list[dict]) -> dict:
    n = len(rows)
    kept = sum(r["lost_at"] is None for r in rows)
    return {"items": n, "facts_in_evidence": kept, "rate": round(kept / n, 3) if n else None,
            "interval": wilson(kept, n),
            "lost_at": {s: c for s in STAGES if (c := sum(r["lost_at"] == s for r in rows))},
            "dense_has": sum(r["dense_has"] for r in rows), "bm25_has": sum(r["bm25_has"] for r in rows),
            "evidence_pages": dict(sorted(Counter(r["pages"] for r in rows).items()))}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=None)
    args = ap.parse_args(argv)

    settings = load_settings()
    cfg, gen = settings.retrieval, settings.generation
    p = build_pipeline(settings)
    corpus = [c.text for c in p.chunks.values()]
    facts = gold_facts()
    gold = load_gold(GOLD)
    items = [("gold", g.qid, g.question, facts[g.qid]) for g in gold if not g.expect_refusal][: args.limit]
    items += [("walk", w["wid"], w["question"], w["must_contain"])
              for w in resolve_walk(load_jsonl(WALK), facts)
              if w.get("reviewed_by") == "human" and w["must_contain"]][: args.limit]

    def texts(question: str, mode: str, k: int | None = None) -> list[str]:
        return [rc.chunk.text for rc in p.search(question, mode=mode, top_k=k)]

    def gate(question: str):
        ranked = p.search(question, mode="hybrid_rerank")
        return ranked, bool(ranked) and (ranked[0].rerank_score or 0.0) >= gen.refusal_threshold

    rows = []
    for set_, qid, question, fs in items:
        ranked, passed = gate(question)
        evidence = ranked[: gen.max_evidence_chunks] if passed else []
        dense, bm25 = texts(question, "vector", cfg.dense_top_k), texts(question, "bm25", cfg.bm25_top_k)
        rows.append({"set": set_, "qid": qid, "facts": fs,
                     "lost_at": first_lost(fs, corpus, dense + bm25, texts(question, "hybrid", cfg.rerank_n),
                                           passed, [rc.chunk.text for rc in evidence]),
                     "dense_has": holds(fs, dense), "bm25_has": holds(fs, bm25),
                     "pages": len({rc.chunk.doc_id for rc in evidence})})
    refusals = [g for g in gold if g.expect_refusal]
    kept = sum(not gate(g.question)[1] for g in refusals)

    summary = {"code": stamp(settings),
               "settings": {"dense_top_k": cfg.dense_top_k, "bm25_top_k": cfg.bm25_top_k, "rrf_k": cfg.rrf_k, "rerank_n": cfg.rerank_n,
                            "max_evidence_chunks": gen.max_evidence_chunks},
               "gold": summarize([r for r in rows if r["set"] == "gold"]),
               "walk": summarize([r for r in rows if r["set"] == "walk"]),
               "expected_refusals_kept": f"{kept}/{len(refusals)}",
               "rows": rows}
    OUT.write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps({k: v for k, v in summary.items() if k != "rows"}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
