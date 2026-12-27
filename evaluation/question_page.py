"""Local page for writing the blind test set (`make questions`, http://127.0.0.1:8002).

Questions are typed first, then each gets its answer by selecting text on a saved official page. Pages are found by
plain word search, never by the retrieval under test, so the labels do not lean towards what it already finds.
Items go to evaluation/datasets/blind_qa.jsonl in the gold format plus `facts`; scripts/validate_gold.py checks it."""

import json
from collections import defaultdict
from datetime import date
from functools import lru_cache
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

from core.config import get_settings
from ingestion.cleaner import clean
from ingestion.crawler import load_corpus
from ingestion.parser import parse
from ingestion.pipeline import load_chunks

OUT = Path(__file__).parent / "datasets/blind_qa.jsonl"
app = FastAPI(title="Blind test questions")


@lru_cache
def pages() -> dict[str, dict]:
    settings = get_settings()
    chunks = defaultdict(list)
    for c in load_chunks(settings):
        chunks[c.doc_id].append(c)
    out = {}
    for raw in load_corpus(settings):
        if cs := chunks.get(raw.doc_id):
            out[raw.doc_id] = {"title": cs[0].title, "group": cs[0].university or "Germany", "url": cs[0].url,
                               "text": clean(parse(raw, settings.crawl.max_pdf_pages).text),
                               "chunks": " ".join(c.text for c in cs)}  # what the validator checks quotes against
    return out


def _load() -> list[dict]:
    return [json.loads(line) for line in OUT.read_text(encoding="utf-8").splitlines()] if OUT.exists() else []


def _save(items: list[dict]) -> None:
    OUT.write_text("".join(json.dumps(i, ensure_ascii=False) + "\n" for i in items), encoding="utf-8")


def _flat(text: str) -> str:
    return " ".join(text.split())


class NewQuestions(BaseModel):
    text: str


class Evidence(BaseModel):
    doc_id: str
    quote: str


class Answer(BaseModel):
    qid: str
    evidence: list[Evidence] = []
    facts: list[str] = []
    refuse: bool = False


@app.get("/")
def index():
    return FileResponse(Path(__file__).with_suffix(".html"))


@app.get("/data")
def data():
    listed = [{"id": i, "title": p["title"], "group": p["group"], "url": p["url"]} for i, p in pages().items()]
    return {"pages": sorted(listed, key=lambda p: (p["group"], p["title"])),
            "items": [i | {"done": bool(i["relevant_doc_ids"]) or i["expect_refusal"]} for i in _load()]}


@app.get("/page")
def page(doc_id: str):
    if doc_id not in pages():
        raise HTTPException(404, "unknown page")
    return {"text": pages()[doc_id]["text"]}


@app.get("/find")
def find(q: str):
    words = q.lower().split()
    return [{"id": i, "title": p["title"], "group": p["group"]} for i, p in pages().items()
            if words and all(w in p["text"].lower() for w in words)]


@app.post("/questions")
def add_questions(body: NewQuestions):
    items = _load()
    seen = {i["question"] for i in items}
    for question in map(_flat, body.text.splitlines()):
        if question and question not in seen:
            seen.add(question)
            items.append({"qid": f"h{len(items) + 1:02d}", "question": question, "relevant_doc_ids": [], "facts": [],
                          "evidence": [], "kind": "requirement", "author": "human", "reviewed_by": "human",
                          "expect_refusal": False, "written_on": date.today().isoformat()})
    _save(items)
    return data()


@app.post("/answer")
def save_answer(body: Answer):
    items = _load()
    item = next((i for i in items if i["qid"] == body.qid), None)
    if item is None:
        raise HTTPException(404, "unknown question")
    evidence, facts = [], []
    if not body.refuse:
        evidence = [{"doc_id": e.doc_id, "quote": _flat(e.quote)} for e in body.evidence]
        facts = [f for f in map(_flat, body.facts) if f]
        if not evidence:
            raise HTTPException(422, "Select the answer on a page first.")
        for e in evidence:
            if e["doc_id"] not in pages():
                raise HTTPException(422, f"unknown page {e['doc_id']}")
            if not e["quote"] or e["quote"] not in _flat(pages()[e["doc_id"]]["chunks"]):
                raise HTTPException(422, "That text was not found on the page as one piece. Select a shorter part.")
        if not facts:
            raise HTTPException(422, "Type the key fact, for example 97 or 15 March.")
        quoted = " ".join(e["quote"] for e in evidence).lower()
        if missing := [f for f in facts if f.lower() not in quoted]:
            raise HTTPException(422, f"{missing[0]!r} is not in the text you selected.")
    docs = list(dict.fromkeys(e["doc_id"] for e in evidence))
    kind = ("refusal" if body.refuse else "multi_hop" if len(docs) > 1
            else "country_rules" if docs[0].startswith("de/rules/") else "requirement")
    item.update(relevant_doc_ids=docs, evidence=evidence, facts=facts, kind=kind, expect_refusal=body.refuse)
    _save(items)
    return data()
