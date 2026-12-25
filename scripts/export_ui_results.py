"""Write frontend/src/generated/results.json: the measured numbers the UI shows, copied from the committed eval outputs so
none is typed by hand. Only the fields the screens use; each group names its source files; run dates are left out.
tests/test_ui_results.py fails when the file is stale.

Usage: export_ui_results.py (or `make ui-contract`)."""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = "frontend/src/generated/results.json"
BENCHMARK = "frontend/public/benchmark.json"
AUDIT = "data/audit/second_pass_audit.json"
VERIFIED = "data/verified/*.json"
RESULTS = "evaluation/results"


def _load(path: str) -> dict:
    return json.loads((ROOT / path).read_text(encoding="utf-8"))


def _pick(d: dict, *keys: str) -> dict:
    return {k: d[k] for k in keys}


def _load_run(path: str) -> dict:
    run = _load(path)
    # the client count and duration are only in the method text; a changed wording must fail, not guess
    clients, seconds = re.search(r"^(\d+) paced clients .*? for (\d+) s ", run["method"]).groups()
    return {"clients": int(clients), "seconds": int(seconds), **_pick(run, "requests", "server_errors", "transport_errors"),
            "search": _pick(run["by_endpoint"]["search"], "requests", "ok", "p50_ms", "p95_ms")}


def render() -> str:
    eligibility, benchmark = f"{RESULTS}/eligibility_baseline.json", _load(BENCHMARK)
    agent = _load(f"{RESULTS}/agent_comparison.json")
    refusal = {"one_pass": f"{RESULTS}/llm_refusal.json", "default_mode": f"{RESULTS}/auto_refusal.json"}
    declines, injection = f"{RESULTS}/coverage_probe.json", f"{RESULTS}/injection_probe.json"
    loads = [f"{RESULTS}/load_test.json", f"{RESULTS}/load_test_5_clients.json"]
    records = [json.loads(p.read_text(encoding="utf-8")) for p in sorted(ROOT.glob(VERIFIED))]
    tiers = [r["tier"] for r in records]
    audit = _load(AUDIT)
    out = {
        "eligibility": {"sources": [eligibility], **_pick(
            _load(eligibility)["metrics"], "cases", "headline_agreement", "criterion_agreement",
            "false_positive_headlines", "automatic_check_coverage", "unknown_reasons")},
        "retrieval": {"sources": [BENCHMARK], "modes": [
            {"name": c["name"], "recall_at_5": c["recall"]["@5"], "recall_at_5_ci": c["recall_ci"]["@5"],
             **_pick(c, "latency_p50_ms", "query_count")} for c in benchmark["configs"]]},
        "agent": {"sources": [f"{RESULTS}/agent_comparison.json"], "items": agent["items_paired"],
                  "metrics": agent["metrics"],
                  **{side: _pick(agent[side], "refused", "llm_calls_mean") for side in ("agent", "oneshot")}},
        "refusal": {"sources": [*refusal.values(), declines], **{
            name: _pick(_load(path)["answerable"], "refused", "n", "refusal_rate", "refusal_rate_ci")
            for name, path in refusal.items()},
            "should_decline": _pick(_load(declines), "items", "refused")},
        "extraction": {"sources": [BENCHMARK], **_pick(
            benchmark["extraction"]["human"], "programmes", "fields", "draft_accuracy",
            "checker_precision", "checker_recall")},
        "audit": {"sources": [AUDIT], **_pick(audit, "audited", "of"), "strict": audit["scores"]["strict"]},
        "injection": {"sources": [injection], **_pick(_load(injection), "cases", "final_safe")},
        "load": {"sources": loads, "runs": [_load_run(p) for p in loads]},
        "coverage": {"sources": [VERIFIED, BENCHMARK], "programmes": len(records),
                     "universities": len({r["record"]["university"] for r in records}),
                     "human": tiers.count("human"), "second_pass": tiers.count("second_pass"),
                     "retrieval_gold_items": benchmark["gold_size"]},
    }
    return json.dumps(out, indent=2, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    (ROOT / OUT).write_text(render(), encoding="utf-8")
    print(f"wrote {OUT}")
