"""Real models, real chunking, real indexes: the search code of this commit must still find the right page.

The benchmark corpus is other people's pages and is not committed, so CI cannot rerun the published scores. This is
the small stand-in: 8 questions on the 7 test documents, in every mode, so one broken retriever is not hidden by the
other. It says "search works", not how good search is. Needs the two models (about 1.2 GB), so it has its own CI job."""

import pytest

from core.config import get_settings
from evaluation.retrieval_eval import evaluate_ranking, load_gold
from retrieval.pipeline import MODES, build_pipeline


@pytest.fixture(scope="module")
def pipeline(built_corpus):
    return build_pipeline(get_settings())


@pytest.mark.parametrize("mode", MODES)
def test_every_question_finds_its_page(pipeline, mode):
    gold = [g for g in load_gold(get_settings().resolve(get_settings().evaluation.gold_path)) if g.relevant_doc_ids]
    assert len(gold) == 8
    for g in gold:
        g.relevant_sections = []  # pages, as in the benchmark: the chunker files a short section under its neighbour
    rows = {g.qid: evaluate_ranking([r.chunk for r in pipeline.search(g.question, mode=mode, top_k=5)], g, [5])
            for g in gold}
    assert {q: r["recall"]["@5"] for q, r in rows.items() if r["recall"]["@5"] < 1} == {}
    # with 7 documents the top 5 holds most of them, so the rank of the right page is the sharper check
    assert sum(r["rr"] for r in rows.values()) / len(rows) >= 0.9
