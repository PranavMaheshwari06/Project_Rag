"""Write frontend/openapi.json from the app, for the UI's generated TypeScript client. The app does not serve its
schema (api/main.py); this file is the published contract, and tests/test_openapi.py fails when it is stale.
Admin routes are excluded at the router (include_in_schema=False). Sorted keys, so the output is stable.
The chat stream's event payloads are not a response model, so FastAPI leaves them out: render() adds them as
components (ChatStreamEvents maps each event name to its data), refusing a name that clashes with another schema.

Usage: export_openapi.py (or `make openapi`)."""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from pydantic.json_schema import models_json_schema  # noqa: E402

from api.main import create_app  # noqa: E402
from schemas.chat import ChatStreamEvents  # noqa: E402

OUT = "frontend/openapi.json"


def render() -> str:
    schema = create_app().openapi()
    components = schema["components"]["schemas"]
    _, defs = models_json_schema([(ChatStreamEvents, "serialization")], ref_template="#/components/schemas/{model}")
    for name, model in defs["$defs"].items():
        if components.setdefault(name, model) != model:
            raise ValueError(f"stream event schema {name!r} clashes with another schema of that name")
    return json.dumps(schema, indent=2, sort_keys=True, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    (ROOT / OUT).write_text(render(), encoding="utf-8")
    print(f"wrote {OUT}")
