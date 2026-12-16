from scripts.retrieval_funnel import first_lost, summarize

CORPUS = ["the semester fee is 97 euros", "tuition is 6000 euros per semester", "apply by 31 May"]


def test_names_the_first_stage_that_lost_the_facts():
    facts = ["97", "6000"]
    assert first_lost(["999"], CORPUS, CORPUS, CORPUS, True, CORPUS) == "corpus"
    assert first_lost(facts, CORPUS, CORPUS[:1], CORPUS, True, CORPUS) == "candidates"
    assert first_lost(facts, CORPUS, CORPUS, CORPUS[1:], True, CORPUS) == "pool"
    assert first_lost(facts, CORPUS, CORPUS, CORPUS, False, []) == "gate"
    assert first_lost(facts, CORPUS, CORPUS, CORPUS, True, CORPUS[2:]) == "evidence"
    assert first_lost(facts, CORPUS, CORPUS, CORPUS, True, CORPUS[:2]) is None


def test_facts_may_come_from_different_chunks_but_each_must_exist_somewhere():
    assert first_lost(["97", "31 May"], CORPUS, CORPUS, CORPUS, True, [CORPUS[0], CORPUS[2]]) is None
    assert first_lost(["97 euros per semester"], CORPUS, CORPUS, CORPUS, True, CORPUS) == "corpus"


def test_summary_counts_losses_by_stage_and_pages():
    rows = [{"lost_at": None, "pages": 3, "dense_has": True, "bm25_has": False},
            {"lost_at": "pool", "pages": 1, "dense_has": False, "bm25_has": True}]
    s = summarize(rows)
    assert (s["facts_in_evidence"], s["lost_at"], s["evidence_pages"]) == (1, {"pool": 1}, {1: 1, 3: 1})
