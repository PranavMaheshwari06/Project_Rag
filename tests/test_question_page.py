import json

import pytest
from fastapi.testclient import TestClient

from evaluation import question_page as qp
from evaluation.retrieval_eval import load_gold

PAGES = {
    "de/tum/fees": {"title": "Fees", "group": "TUM", "url": "https://example.org", "text": "The fee is 97 EUR.\n\nPay by 15 March.",
                    "chunks": "The fee is 97 EUR. Pay by 15 March."},
    "de/rules/visa": {"title": "Visa", "group": "Germany", "url": "https://example.org", "text": "Apply for a visa early.",
                      "chunks": "Apply for a visa early."},
}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(qp, "pages", lambda: PAGES)
    monkeypatch.setattr(qp, "OUT", tmp_path / "blind.jsonl")
    return TestClient(qp.app)


def answer(client, **kw):
    return client.post("/answer", json={"qid": "h01", "evidence": [], "facts": [], "refuse": False, **kw})


def test_questions_first_then_answers_give_items_the_gold_loader_reads(client):
    client.post("/questions", json={"text": "how much is the fee?\n\n  when do I pay, and is the visa slow? \nhow much is the fee?"})
    assert [i["qid"] for i in client.get("/data").json()["items"]] == ["h01", "h02"]  # blank and repeated lines dropped
    ok = answer(client, evidence=[{"doc_id": "de/tum/fees", "quote": "The fee is 97 EUR."}], facts=["97"])
    assert ok.status_code == 200
    item = load_gold(qp.OUT)[0]
    assert (item.relevant_doc_ids, item.kind, item.author, item.reviewed_by) == (["de/tum/fees"], "requirement", "human", "human")
    assert json.loads(qp.OUT.read_text().splitlines()[0])["facts"] == ["97"]


@pytest.mark.parametrize("kw, words", [
    ({"evidence": [{"doc_id": "de/tum/fees", "quote": "The fee is 98 EUR."}], "facts": ["98"]}, "not found"),
    ({"evidence": [{"doc_id": "de/tum/fees", "quote": "The fee is 97 EUR."}], "facts": ["15 March"]}, "not in"),
    ({"evidence": [{"doc_id": "de/tum/fees", "quote": "The fee is 97 EUR."}], "facts": []}, "key fact"),
    ({"evidence": [{"doc_id": "de/none", "quote": "x"}], "facts": ["x"]}, "unknown page"),
    ({}, "Select"),
])
def test_an_answer_the_page_does_not_support_is_refused(client, kw, words):
    client.post("/questions", json={"text": "how much is the fee?"})
    r = answer(client, **kw)
    assert r.status_code == 422 and words in r.json()["detail"]
    assert client.get("/data").json()["items"][0]["done"] is False


def test_kind_follows_from_the_pages(client):
    client.post("/questions", json={"text": "a?\nb?\nc?"})
    fee, visa = {"doc_id": "de/tum/fees", "quote": "97 EUR"}, {"doc_id": "de/rules/visa", "quote": "visa early"}
    answer(client, evidence=[fee, visa], facts=["97"])
    answer(client, qid="h02", evidence=[visa], facts=["early"])
    answer(client, qid="h03", refuse=True)
    items = load_gold(qp.OUT)
    assert [i.kind for i in items] == ["multi_hop", "country_rules", "refusal"]
    assert items[2].expect_refusal and items[2].relevant_doc_ids == []


def test_word_search_is_plain_text_and_needs_every_word(client):
    assert [h["id"] for h in client.get("/find", params={"q": "FEE march"}).json()] == ["de/tum/fees"]
    assert client.get("/find", params={"q": "fee visa"}).json() == []
