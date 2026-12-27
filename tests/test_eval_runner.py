import json

from core.config import Settings
from evaluation.retrieval_eval import GoldItem, evaluate_ranking
from evaluation.runner import aggregate, run_benchmark
from schemas.common import Chunk, RetrievedChunk


def test_group_aggregation_is_query_weighted_and_handles_empty_groups():
    rows = [{"metrics": {"recall": {"@5": r}, "rr": r, "ndcg": {"@5": r}}, "latency_ms": ms}
            for r, ms in [(1, 10), (0, 30), (0.5, 20)]]
    metrics = aggregate("vector", rows, [5])
    assert metrics.query_count == 3
    assert metrics.recall == {"@5": 0.5}
    assert metrics.mrr == 0.5 and metrics.latency_p50_ms == 20
    assert aggregate("vector", [], [5]).recall == {"@5": 0.0}


def test_benchmark_reuses_scores_and_cannot_call_live_llm(tmp_path, monkeypatch):
    from evaluation import runner

    settings = Settings(llm_api_key="must-never-be-used")
    settings.evaluation.gold_path = str(tmp_path / "gold.jsonl")
    settings.evaluation.benchmark_out = str(tmp_path / "benchmark.json")
    settings.evaluation.calibration_out = str(tmp_path / "calibration.json")
    settings.evaluation.audit_path = str(tmp_path / "missing-audit.json")
    settings.evaluation.readme_path = str(tmp_path / "README.md")
    settings.paths.verified_dir = str(tmp_path / "verified")
    chunk = Chunk(chunk_id="c", doc_id="d", source="test", title="T", section_path="Admission",
                  url="https://example.org", text="Applicants need an English certificate and a bachelor degree.", token_count=12)
    calls = []

    class Pipeline:
        chunks = {"c": chunk}

        def search(self, query, mode, top_k=None):
            calls.append((query, mode))
            return [RetrievedChunk(chunk=chunk, rerank_score=0.05 if query == "unanswerable" else 0.9)]

    monkeypatch.setattr(runner, "build_pipeline", lambda _: Pipeline())

    def forbidden(*args, **kwargs):
        raise AssertionError("benchmark called a live LLM")

    monkeypatch.setattr(runner.LLMClient, "complete", forbidden)
    items = [{"qid": "a", "question": "English certificate?", "kind": "requirement", "relevant_doc_ids": ["d"]},
             {"qid": "b", "question": "bachelor degree?", "kind": "country_rules", "relevant_doc_ids": ["d"]},
             {"qid": "r", "question": "unanswerable", "kind": "refusal", "relevant_doc_ids": [], "expect_refusal": True}]
    (tmp_path / "gold.jsonl").write_text("".join(json.dumps(i) + "\n" for i in items))
    result = run_benchmark(settings)
    assert settings.llm_api_key == "must-never-be-used" and settings.generation.refusal_threshold == 0.3
    assert result.gold_size == 2 and result.total_gold_size == 3
    assert len(calls) == 1 + 2 * 4 + 1  # model warmup, one pass per mode, single refusal probe
    assert set(result.retrieval_by_kind) == {"requirement", "country_rules"}
    assert result.answers.generation_mode == "extractive"
    details = json.loads((tmp_path / "calibration.json").read_text())
    assert len(details["per_item"]) == 3 and details["answer_confusion"]["true_refusals"] == 1
    assert "gold" in result.input_hashes


def test_bootstrap_interval_is_seeded_and_brackets_the_mean():
    from evaluation.bootstrap import bootstrap_ci

    scores = [1, 0, 0.5, 1, 0.25, 0, 1, 1, 0.33, 0.5]
    low, high = bootstrap_ci(scores, resamples=500, seed=7)
    assert (low, high) == bootstrap_ci(scores, resamples=500, seed=7)
    assert low <= sum(scores) / len(scores) <= high and low < high
    assert bootstrap_ci([0.5] * 4) == (0.5, 0.5)
    assert bootstrap_ci([]) == (0.0, 0.0)


def test_aggregate_attaches_intervals_only_when_asked():
    rows = [{"metrics": {"recall": {"@5": r}, "rr": r, "ndcg": {"@5": r}}, "latency_ms": 1}
            for r in (1, 0, 0.5, 1)]
    with_ci = aggregate("hybrid", rows, [5], resamples=200, seed=0)
    assert with_ci.recall_ci["@5"][0] <= with_ci.recall["@5"] <= with_ci.recall_ci["@5"][1]
    assert with_ci.mrr_ci is not None
    plain = aggregate("hybrid", rows, [5])
    assert plain.recall_ci == {} and plain.mrr_ci is None


def test_table_flags_unreviewed_gold_as_provisional():
    from evaluation.runner import render_markdown_table
    from schemas.eval import BenchmarkResult

    result = BenchmarkResult(generated_at="t", gold_size=1, chunk_count=1, settings_snapshot={}, configs=[],
                             reviewer_counts={"human": 3, "model": 2})
    assert "2 gold items are not yet human-reviewed" in render_markdown_table(result)
    assert "provisional" not in render_markdown_table(result.model_copy(update={"reviewer_counts": {"human": 5}}))


def _page_ranking(*doc_ids):
    return [Chunk(chunk_id=f"{d}::{i}", doc_id=d, source=d, url="", title="", section_path="", text="x", token_count=1)
            for i, d in enumerate(doc_ids)]


def test_ndcg_counts_a_page_once_so_the_page_cap_cannot_lower_it():
    # labels are per page: the page at rank 1 is a perfect result, however many chunks the page has
    one_page = GoldItem(qid="q", question="?", relevant_doc_ids=["a"])
    m = evaluate_ranking(_page_ranking("a", "a", "x", "y", "z"), one_page, [5])
    assert m["ndcg"]["@5"] == 1.0
    # a second chunk of a page already found adds nothing
    assert m["ndcg"] == evaluate_ranking(_page_ranking("a", "x", "x", "y", "z"), one_page, [5])["ndcg"]


def test_ndcg_falls_when_a_relevant_page_comes_late_or_never():
    two_pages = GoldItem(qid="q", question="?", relevant_doc_ids=["a", "b"])
    score = lambda *docs: evaluate_ranking(_page_ranking(*docs), two_pages, [5])["ndcg"]["@5"]  # noqa: E731
    assert score("a", "b", "x") == 1.0
    assert 1.0 > score("a", "x", "x", "b") > score("a", "x", "x", "x") > score("x", "a", "x", "x") > 0
    assert score("x", "y") == 0.0
