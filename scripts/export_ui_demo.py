"""Write frontend/public/demo/*.json: real POST /eligibility/check responses for synthetic demo profiles, so the UI
can show an example report while the server sleeps. The engine, rules and records are the real ones; no key, no
corpus, no LLM. `request_id` is set to "demo" so the files are stable. tests/test_ui_demo.py fails when stale.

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

OUT = "frontend/public/demo"
PROFILE = "data/eligibility/examples/synthetic_india_cs.json"  # synthetic: a four-year B.Tech applicant from India
REQUEST = {"profile_confirmed": True, "country": "Germany", "intake": "winter", "starting_year": 2027,
           "as_of": "2026-12-01",  # fixed: the deadline lines must not move with the build date
           "targets": ["tum-m-sc-informatics", "saarland-university-m-sc-data-science-and-artificial-intelligence"]}


def render() -> dict[str, str]:
    profile = json.loads((ROOT / PROFILE).read_text(encoding="utf-8"))
    # a fresh settings copy: the shared cached one may point at test fixtures
    with patch("api.routes.eligibility.get_settings", load_settings):
        r = TestClient(create_app()).post("/eligibility/check", json={"profile": profile, **REQUEST})
    r.raise_for_status()
    body = {**r.json(), "request_id": "demo"}
    return {"india-cs.json": json.dumps(body, indent=2, ensure_ascii=False) + "\n"}


if __name__ == "__main__":
    logging.disable(logging.INFO)  # the app logs each request; only the summary line matters here
    folder = ROOT / OUT
    folder.mkdir(parents=True, exist_ok=True)
    for name, text in render().items():
        (folder / name).write_text(text, encoding="utf-8")
    print(f"wrote {OUT}")
