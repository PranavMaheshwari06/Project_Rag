"""Retrieval metrics against the gold set. Relevance is judged at
doc level, optionally narrowed by section-path substrings, so the labels
survive re-chunking — labeling individual chunk_ids would rot every time the
chunker config changes."""

import json
import math
from dataclasses import dataclass, field
from pathlib import Path

from schemas.common import Chunk


@dataclass
class GoldItem:
    qid: str
    question: str
    relevant_doc_ids: list[str]
    relevant_sections: list[str] = field(default_factory=list)
    answer_hint: str = ""
    kind: str = "requirement"  # one of KINDS
    university: str | None = None
    programme: str | None = None
    author: str = "model"  # who wrote the question: model | human
    reviewed_by: str = "model"  # who last checked the label: model | human
    expect_refusal: bool = False
    # [{"doc_id", "quote"}]: verbatim support for the hint, checked by scripts/validate_gold.py
    evidence: list[dict] = field(default_factory=list)


KINDS = {"requirement", "country_rules", "confusable", "multi_hop", "refusal", "coverage"}
OPTIONAL = ("relevant_sections", "answer_hint", "kind", "university", "programme", "author", "reviewed_by",
            "expect_refusal", "evidence")


def load_gold(path: Path) -> list[GoldItem]:
    items = []
    with path.open(encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            raw = json.loads(line)
            items.append(GoldItem(
                qid=raw["qid"],
                question=raw["question"],
                relevant_doc_ids=raw["relevant_doc_ids"],
                **{k: raw[k] for k in OPTIONAL if k in raw},
            ))
    return items


def chunk_is_relevant(chunk: Chunk, gold: GoldItem) -> bool:
    if chunk.doc_id not in gold.relevant_doc_ids:
        return False
    if not gold.relevant_sections:
        return True
    path = chunk.section_path.lower()
    return any(s.lower() in path for s in gold.relevant_sections)


def evaluate_ranking(ranked: list[Chunk], gold: GoldItem, ks: list[int]) -> dict:
    """Recall@k, MRR and binary nDCG@k over the chunk ranking. The labels are per page, so nDCG counts a
    page once, at its first relevant chunk: counting every chunk would punish the cap on chunks per page."""
    rels = [chunk_is_relevant(c, gold) for c in ranked]
    first_rank: dict[str, int] = {}  # relevant page -> position of its first relevant chunk
    for i, (c, rel) in enumerate(zip(ranked, rels)):
        if rel:
            first_rank.setdefault(c.doc_id, i)

    out: dict = {"recall": {}, "ndcg": {}}
    for k in ks:
        hits = [i for i in first_rank.values() if i < k]
        out["recall"][f"@{k}"] = len(hits) / len(gold.relevant_doc_ids)
        ideal = range(min(len(gold.relevant_doc_ids), k))
        out["ndcg"][f"@{k}"] = sum(1.0 / math.log2(i + 2) for i in hits) / sum(1.0 / math.log2(i + 2) for i in ideal)

    out["rr"] = 0.0
    for i, rel in enumerate(rels):
        if rel:
            out["rr"] = 1.0 / (i + 1)
            break
    return out
