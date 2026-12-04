"""Write frontend/src/generated/countries.json: the Check form's country dropdowns, copied from
data/eligibility/countries.json. tests/test_ui_countries.py fails when stale or when the data names a country the
list lacks.

Usage: export_ui_countries.py (or `make ui-contract`)."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = "data/eligibility/countries.json"
OUT = "frontend/src/generated/countries.json"


def render() -> str:
    return json.dumps(json.loads((ROOT / SOURCE).read_text(encoding="utf-8")), indent=2, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    (ROOT / OUT).write_text(render(), encoding="utf-8")
    print(f"wrote {OUT}")
