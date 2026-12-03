"""Write frontend/src/generated/hosts.json: the hosts the UI may link to, taken from sources/registry.yaml. The UI
renders an external link only for https on one of these. tests/test_ui_hosts.py fails when stale or on a non-https
source.

Usage: export_ui_hosts.py (or `make ui-contract`)."""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from ingestion.registry import RegistryEntry, load_registry  # noqa: E402

OUT = "frontend/src/generated/hosts.json"
REGISTRY = "sources/registry.yaml"


def hosts(entries: list[RegistryEntry]) -> list[str]:
    insecure = [e.id for e in entries if e.url.scheme != "https"]
    if insecure:
        raise ValueError(f"registry sources must be https: {insecure}")
    return sorted({e.url.host for e in entries})


def render() -> str:
    return json.dumps(hosts(load_registry(ROOT / REGISTRY)), indent=2) + "\n"


if __name__ == "__main__":
    (ROOT / OUT).parent.mkdir(parents=True, exist_ok=True)
    (ROOT / OUT).write_text(render(), encoding="utf-8")
    print(f"wrote {OUT}")
