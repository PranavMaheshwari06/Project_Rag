"""Accuracy of paste-to-fill (eligibility.parse.parse_profile) on synthetic CVs with known answers.

Each case lists `expect` (dotted fact -> value the CV states) and `absent` (top-level fields the CV does not
give: a filled one is a false fill). Per expected fact: correct, wrong (filled differently) or missing (not
filled, or dropped for lack of a literal span). A case where the model gave no valid draft is an `error`.
Not an admission or eligibility number: it measures only how well the draft matches what the text says."""

import json
from decimal import Decimal, InvalidOperation
from pathlib import Path

from eligibility.parse import ParseError, parse_profile


def flatten(obj, prefix: str = "") -> dict:
    """{"gre": {"quant": 166}} -> {"gre.quant": 166}; lists of dicts get an index, lists of scalars stay whole."""
    out = {}
    if isinstance(obj, dict):
        for k, v in obj.items():
            out.update(flatten(v, f"{prefix}.{k}" if prefix else k))
    elif isinstance(obj, list) and any(isinstance(i, dict) for i in obj):
        for i, v in enumerate(obj):
            out.update(flatten(v, f"{prefix}.{i}"))
    else:
        out[prefix] = obj
    return out


def same(expected, got) -> bool:
    if isinstance(expected, list):
        return isinstance(got, list) and {str(x).casefold() for x in expected} == {str(x).casefold() for x in got}
    if isinstance(expected, bool) or isinstance(got, bool):
        return expected is got
    try:
        return Decimal(str(expected)) == Decimal(str(got))
    except InvalidOperation:
        e, g = str(expected).casefold().strip(), str(got).casefold().strip()
        return e == g or e in g or g in e  # titles vary ("BSc Computer Science" vs "B.Sc. Computer Science" still differ)


def score_case(case: dict, llm) -> dict:
    row = {"id": case["id"], "facts": {}, "false_fills": [], "dropped": [], "error": False}
    try:
        parsed = parse_profile(case["text"], llm)
    except ParseError:
        row["error"] = True
        row["facts"] = {k: "missing" for k in case["expect"]}
        return row
    got = flatten(parsed.draft.model_dump(mode="json", exclude_none=True))
    row["dropped"] = parsed.dropped
    for key, want in case["expect"].items():
        row["facts"][key] = "missing" if key not in got else "correct" if same(want, got[key]) else "wrong"
    row["false_fills"] = sorted({k.split(".")[0] for k in got} & set(case["absent"]))
    return row


def summarize(rows: list[dict]) -> dict:
    by_field: dict[str, dict[str, int]] = {}
    for r in rows:
        for key, verdict in r["facts"].items():
            top = key.split(".")[0]
            by_field.setdefault(top, {"correct": 0, "wrong": 0, "missing": 0})[verdict] += 1
    n = lambda v: sum(f[v] for f in by_field.values())  # noqa: E731
    correct, wrong, missing = n("correct"), n("wrong"), n("missing")
    return {
        "cases": len(rows), "facts": correct + wrong + missing, "correct": correct, "wrong": wrong, "missing": missing,
        "false_fills": sum(len(r["false_fills"]) for r in rows), "errors": sum(r["error"] for r in rows),
        "recall": round(correct / (correct + wrong + missing), 3) if rows else None,
        "precision": round(correct / (correct + wrong), 3) if correct + wrong else None,
        "by_field": by_field,
        "wrong_or_false": [{"id": r["id"], "wrong": [k for k, v in r["facts"].items() if v == "wrong"],
                            "false_fills": r["false_fills"]} for r in rows
                           if r["false_fills"] or "wrong" in r["facts"].values()],
    }


def load_cases(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
