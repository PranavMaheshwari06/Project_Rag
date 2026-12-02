"""Write frontend/openapi.json from the app, for the UI's generated TypeScript client. The app does not serve its
schema (api/main.py); this file is the published contract, and tests/test_openapi.py fails when it is stale.
Admin routes are excluded at the router (include_in_schema=False). Sorted keys, so the output is stable.

Usage: export_openapi.py (or `make openapi`)."""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from api.main import create_app  # noqa: E402

OUT = "frontend/openapi.json"


def render() -> str:
    return json.dumps(create_app().openapi(), indent=2, sort_keys=True, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    (ROOT / OUT).write_text(render(), encoding="utf-8")
    print(f"wrote {OUT}")
