"""Write frontend/src/generated/sources.json: registry id -> the official page's URL and title, so a report criterion
(which cites only a doc id and a quote) can link to its page. The URL is the crawler's final URL when there is one,
the same URL the chat citations use. A title the registry does not give is null; the UI then shows the host.
`daad` is the programme database a not-covered programme is pointed to. tests/test_ui_sources.py fails when stale.

Usage: export_ui_sources.py (or `make ui-contract`)."""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from generation.coverage import DAAD_PROGRAMMES_URL  # noqa: E402
from ingestion.registry import RegistryEntry, load_registry  # noqa: E402

OUT = "frontend/src/generated/sources.json"
REGISTRY = "sources/registry.yaml"
MANIFEST = "sources/manifest.json"


def sources(
    entries: list[RegistryEntry], manifest: dict[str, dict]
) -> dict[str, dict[str, str | None]]:
    return {
        e.id: {
            "url": (manifest.get(e.id) or {}).get("final_url") or str(e.url),
            "title": e.title,
        }
        for e in sorted(entries, key=lambda e: e.id)
    }


def render() -> str:
    manifest = json.loads((ROOT / MANIFEST).read_text(encoding="utf-8"))
    body = {
        "daad": DAAD_PROGRAMMES_URL,
        "docs": sources(load_registry(ROOT / REGISTRY), manifest),
    }
    return json.dumps(body, indent=2, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    (ROOT / OUT).write_text(render(), encoding="utf-8")
    print(f"wrote {OUT}")
