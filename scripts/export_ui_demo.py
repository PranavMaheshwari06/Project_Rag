"""Write frontend/src/generated/demo/*.json: real POST /eligibility/check responses for synthetic demo profiles, so
the UI can show an example report while the server sleeps; programmes.json (GET /programmes cut to slug -> university,
programme and its official page) for the names the UI shows; and proof.json, the one requirement the home page explains, with its
sentence and page. The engine, rules and records are the real ones; no key, no corpus, no LLM. `request_id` is set to
"demo" so the files are stable. tests/test_ui_demo.py fails when stale.

Usage: export_ui_demo.py (or `make ui-contract`)."""

import json
import logging
import sys
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient  # noqa: E402

from api.main import create_app  # noqa: E402
from core.config import load_settings  # noqa: E402
from scripts.export_ui_sources import render as sources  # noqa: E402

OUT = "frontend/src/generated/demo"
PROFILE = "data/eligibility/examples/synthetic_india_cs.json"  # synthetic: a four-year B.Tech applicant from India
REQUEST = {"profile_confirmed": True, "country": "Germany", "intake": "winter", "starting_year": 2027,
           "as_of": "2026-12-01",  # fixed: the deadline lines must not move with the build date
           "targets": ["tum-m-sc-informatics", "saarland-university-m-sc-data-science-and-artificial-intelligence"]}


def render() -> dict[str, str]:
    profile = json.loads((ROOT / PROFILE).read_text(encoding="utf-8"))
    # a fresh settings copy: the shared cached one may point at test fixtures
    with patch("api.routes.eligibility.get_settings", load_settings):
        client = TestClient(create_app())
        r = client.post("/eligibility/check", json={"profile": profile, **REQUEST})
        r.raise_for_status()
        listed = client.get("/programmes")
        listed.raise_for_status()
    body = {**r.json(), "request_id": "demo"}
    docs = json.loads(sources())["docs"]
    names = {}
    for p in listed.json()["programmes"]:
        [page] = [d for d in p["source_doc_ids"] if d.endswith("/programme")]
        names[p["slug"]] = {"university": p["university"], "programme": p["programme"], "url": docs[page]["url"]}
    # the home page explains one "not met" result; a changed rule or verdict must fail here, not change the page silently
    aps = next(c for c in body["results"][0]["report"]["criteria"] if c["rule_id"] == "aps")
    if aps["verdict"] != "does_not_meet":
        raise ValueError(f"the example of the home page is no longer a missing requirement: {aps['verdict']}")
    cited = aps["citations"][0]
    proof = {"label": aps["label"], "quote": cited["quote"], **docs[cited["doc_id"]]}
    dump = lambda x: json.dumps(x, indent=2, ensure_ascii=False) + "\n"  # noqa: E731
    return {"india-cs.json": dump(body), "programmes.json": dump(names), "proof.json": dump(proof)}


if __name__ == "__main__":
    logging.disable(logging.INFO)  # the app logs each request; only the summary line matters here
    folder = ROOT / OUT
    folder.mkdir(parents=True, exist_ok=True)
    for name, text in render().items():
        (folder / name).write_text(text, encoding="utf-8")
    print(f"wrote {OUT}")
