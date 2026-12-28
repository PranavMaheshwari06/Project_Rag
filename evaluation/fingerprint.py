"""Which code a result was measured with. Every result file stores a stamp: the date and one short hash per part of
the system. scripts/check_gate.py compares it with the code of today, so a score cannot outlive the code it describes.

  search    parsing, chunking, indexing, ranking, their settings, and the crawled corpus (its receipt)
  answers   refusal gate, prompts, quoted answers, citations, fixed replies, and their settings
  model     the LLM client, the agent with the rules engine and records it reads, and which model writes
  scoring   the metric code that several results share
  benchmark, ablation, funnel, usefulness
            the script behind that one result, and its questions

Python comments, docstrings and layout do not count. A setting changed by an environment variable does, as it does in a
run. Not seen: library versions, and whether the local index was rebuilt after a parser change (`make scores` does it)."""

import ast
import hashlib
import json
from datetime import date
from pathlib import Path

from core.config import Settings

REPO = Path(__file__).resolve().parent.parent
_GOLD = "evaluation/datasets/gold_qa.jsonl"
_USEFULNESS = ["scripts/answer_usefulness.py", "evaluation/agent_eval.py", _GOLD, "evaluation/datasets/answer_checks.jsonl",
               "evaluation/datasets/walk_set.jsonl"]
FILES = {
    "search": ["retrieval/*.py", "ingestion/chunker.py", "ingestion/cleaner.py", "ingestion/parser.py",
               "ingestion/pipeline.py", "core/model_revisions.py", "sources/registry.yaml", "sources/manifest.json"],
    "answers": ["generation/answer_generator.py", "generation/citation_mapper.py", "generation/conversation.py",
                "generation/coverage.py", "generation/prompt_builder.py"],
    "model": ["generation/llm_client.py", "agent/*.py", "eligibility/*.py", "data/eligibility/rules/*.json",
              "data/eligibility/finance.json", "data/verified/*.json"],
    "scoring": ["evaluation/answer_eval.py", "evaluation/answer_usefulness.py", "evaluation/bootstrap.py",
                "evaluation/refusal_eval.py", "evaluation/retrieval_eval.py"],
    "benchmark": ["evaluation/runner.py", _GOLD],
    "ablation": ["evaluation/ablation.py", "evaluation/runner.py", _GOLD],
    "funnel": ["scripts/retrieval_funnel.py", *_USEFULNESS],
    "usefulness": _USEFULNESS,
}
PARTS = list(FILES)
# downloading and the source list: what they produce is tracked through the registry and the manifest
NOT_TRACKED = ("ingestion/crawler.py", "ingestion/registry.py")


def files(patterns: list[str], root: Path = REPO) -> list[Path]:
    out = []
    for pattern in patterns:
        found = sorted(root.glob(pattern))
        if not found:
            raise FileNotFoundError(f"{pattern} matches nothing: update FILES in evaluation/fingerprint.py")
        out += found
    return out


def _meaning(path: Path) -> str:
    """The code without comments, docstrings and layout; any other file as it is."""
    text = path.read_text(encoding="utf-8")
    if path.suffix != ".py":
        return text
    tree = ast.parse(text)
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)) \
                and ast.get_docstring(node, clean=False) is not None:
            node.body = node.body[1:]
    return ast.dump(tree)  # the text of a dump differs between Python versions; CI and the lock both use 3.12


def code_digest(patterns: list[str], root: Path = REPO) -> str:
    h = hashlib.sha256()
    for path in files(patterns, root):
        h.update(f"{path.relative_to(root)}\n{_meaning(path)}\n".encode())
    return h.hexdigest()


# read when the process starts: a run of an hour is stamped with the code that ran, not with an edit made meanwhile
_CODE = {part: code_digest(patterns) for part, patterns in FILES.items()}


def _settings(settings: Settings) -> dict[str, dict]:
    m = settings.models.model_dump()
    return {
        # where a Qdrant server runs changes no ranking; which backend ranks may
        "search": {"chunking": settings.chunking.model_dump(),
                   "retrieval": settings.retrieval.model_dump(exclude={"qdrant_url", "collection"}),
                   "embed": m["embed_model"], "rerank": m["rerank_model"], "pdf_pages": settings.crawl.max_pdf_pages},
        "answers": settings.generation.model_dump(),
        "model": {k: m.get(k) for k in ("llm_model", "llm_fallback_models", "llm_reasoning_effort", "llm_base_url")}
                 | {"max_steps": settings.agent.max_steps, "search_top_k": settings.agent.search_top_k},
    }


def fingerprint(settings: Settings) -> dict[str, str]:
    values = _settings(settings)
    return {part: hashlib.sha256((_CODE[part] + json.dumps(values.get(part), sort_keys=True)).encode()).hexdigest()[:16]
            for part in PARTS}


def stamp(settings: Settings) -> dict[str, str]:
    """For a result whose answers were all produced by this run."""
    return {"measured_on": date.today().isoformat(), **fingerprint(settings)}


def stamp_rows(settings: Settings, earlier_rows: bool, summary: dict) -> dict[str, str]:
    """For a summary over stored rows. A result is as old as its oldest row, so rows from an earlier run keep the stamp
    of the summary they already had; delete the rows file to measure again."""
    return summary.get("code", {}) if earlier_rows else stamp(settings)


def changed(old: dict[str, str], parts: list[str], settings: Settings) -> list[str]:
    now = fingerprint(settings)
    return [p for p in parts if old.get(p) != now[p]]
