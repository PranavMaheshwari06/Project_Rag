from core.config import load_settings
from retrieval.pipeline import cap_per_doc
from schemas.common import Chunk, RetrievedChunk


def rc(doc: str, i: int) -> RetrievedChunk:
    return RetrievedChunk(chunk=Chunk(chunk_id=f"{doc}::{i:03d}", doc_id=doc, source="s", title="t",
                                      section_path="t", url="https://x.dev", text="x", token_count=1))


def ids(hits):
    return [h.chunk.chunk_id for h in hits]


def test_a_second_page_gets_in_before_a_third_chunk_of_the_first():
    ranked = [rc("a", 0), rc("a", 1), rc("a", 2), rc("b", 0), rc("a", 3)]
    assert ids(cap_per_doc(ranked, 4, 2)) == ["a::000", "a::001", "b::000", "a::002"]


def test_the_top_chunk_never_changes_and_spill_fills_a_short_list():
    ranked = [rc("a", 0), rc("a", 1), rc("a", 2)]
    assert ids(cap_per_doc(ranked, 3, 1)) == ["a::000", "a::001", "a::002"]


def test_search_returns_every_passage_the_model_may_read():
    """The app searches without a count, so a higher evidence limit alone would change nothing."""
    s = load_settings()
    assert s.retrieval.final_top_k >= s.generation.max_evidence_chunks
