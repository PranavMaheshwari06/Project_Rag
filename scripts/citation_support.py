"""Do the cited passages support the answers? A person decides; this script draws the sentences and counts the marks.

  python scripts/citation_support.py draw ROWS.jsonl [ROWS.jsonl ...] --sheet SHEET.csv   # draw the sentences
  python scripts/citation_support.py count SHEET.csv --labeller NAME                      # after every row is marked

ROWS are stored written answers (blind_test.jsonl, answer_usefulness_keyed.jsonl). Every sentence with a marker has the
same chance to be drawn, and the seed is fixed before anyone reads one. In the `supported` column write yes, partly or
no: does the passage alone, without other knowledge, say what the sentence says? The sheet holds page text, so it is
not committed; the counts go to evaluation/results/citation_support.json."""

import argparse
import csv
import json
import random
import sys
from datetime import date
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))

from evaluation.answer_usefulness import wilson  # noqa: E402
from generation.answer_generator import LEAD_RE, QUOTE_SENTENCE_RE  # noqa: E402
from generation.citation_mapper import CITE_RE  # noqa: E402

CHUNKS = REPO / "data/processed/chunks.jsonl"
OUT = REPO / "evaluation/results/citation_support.json"
MARKS = ("yes", "partly", "no")
COLUMNS = ["id", "supported", "sentence", "passage", "question", "whole_answer", "url"]


def load(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def cited_sentences(row: dict) -> list[tuple[str, list[int]]]:
    """Each sentence of the answer that carries a marker, with its markers. A list item counts as a sentence."""
    out = []
    for line in row["text"].splitlines():
        for sentence in QUOTE_SENTENCE_RE.split(line.replace("**", "").strip()):
            if markers := sorted({int(n) for group in CITE_RE.findall(sentence) for n in group.split(",")}):
                out.append((LEAD_RE.sub("", sentence), markers))
    return out


def draw(rows: list[dict], passages: dict[str, str], n: int, seed: int) -> list[dict]:
    """KeyError: an answer cites a passage the corpus no longer has, so the rows belong to another index."""
    pool = []
    for row in rows:
        if row["refused"]:
            continue
        cited = {c["marker"]: c for c in row["citations"]}
        for sentence, markers in cited_sentences(row):
            pool.append({"supported": "", "sentence": sentence, "question": row["question"], "whole_answer": row["text"],
                         "passage": "\n\n".join(f"[{m}] {passages[cited[m]['chunk_id']]}" for m in markers),
                         "url": " ".join(dict.fromkeys(cited[m]["url"] for m in markers))})
    picked = random.Random(seed).sample(pool, min(n, len(pool)))
    return [{"id": i, **p} for i, p in enumerate(picked, 1)]


def count(sheet: list[dict]) -> dict:
    marks = [r["supported"].strip().lower() for r in sheet]
    if bad := [r["id"] for r, m in zip(sheet, marks) if m not in MARKS]:
        raise SystemExit(f"{len(bad)} rows are not marked yes, partly or no: {', '.join(map(str, bad[:10]))}")
    n = len(marks)
    return {"sentences": n, **{m: marks.count(m) for m in MARKS},
            "supported_rate": round(marks.count("yes") / n, 3), "interval": wilson(marks.count("yes"), n)}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="command", required=True)
    d = sub.add_parser("draw")
    d.add_argument("rows", type=Path, nargs="+")
    d.add_argument("--sheet", type=Path, required=True)
    d.add_argument("--n", type=int, default=100)
    d.add_argument("--seed", type=int, default=0)
    c = sub.add_parser("count")
    c.add_argument("sheet", type=Path)
    c.add_argument("--labeller", required=True, help="who marked the sheet: published with the result")
    args = ap.parse_args(argv)
    if args.command == "draw":
        if args.sheet.exists():
            raise SystemExit(f"{args.sheet} exists: it may hold marks, so it is not overwritten")
        passages = {r["chunk_id"]: r["text"] for r in load(CHUNKS)}
        rows = [r for path in args.rows for r in load(path)]
        blind = REPO / "evaluation/datasets/blind_qa.jsonl"
        asked = {q["qid"]: q["question"] for q in load(blind)} if blind.exists() else {}  # blind rows hold only the id
        picked = draw([{"question": asked.get(r["qid"], ""), **r} for r in rows], passages, args.n, args.seed)
        with args.sheet.open("w", encoding="utf-8-sig", newline="") as fh:  # -sig: spreadsheets then read the umlauts
            writer = csv.DictWriter(fh, COLUMNS)
            writer.writeheader()
            writer.writerows(picked)
        print(f"{len(picked)} sentences in {args.sheet}")
        return 0
    with args.sheet.open(encoding="utf-8-sig", newline="") as fh:
        result = {"counted_on": date.today().isoformat(), "labelled_by": args.labeller, **count(list(csv.DictReader(fh)))}
    OUT.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
