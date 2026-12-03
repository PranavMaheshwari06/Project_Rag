"""frontend/src/generated/hosts.json is the UI's allow-list for external links: every registry host, https only."""

import json
from pathlib import Path
from urllib.parse import urlsplit

import pytest

from generation.coverage import DAAD_PROGRAMMES_URL
from ingestion.registry import RegistryEntry
from scripts.export_ui_hosts import OUT, hosts, render

ROOT = Path(__file__).resolve().parent.parent


def _entry(url: str) -> RegistryEntry:
    return RegistryEntry(id=url, url=url, country="Germany", layer="rules")


def test_committed_list_matches_the_registry():
    assert (ROOT / OUT).read_text(encoding="utf-8") == render(), "stale: run `make ui-contract` and commit the file"
    assert json.loads(render())


def test_every_url_the_api_can_cite_is_allowed():
    """Citations link to the crawler's final URL, which a redirect can move off the registry host."""
    manifest = json.loads((ROOT / "sources/manifest.json").read_text(encoding="utf-8"))
    records = manifest.values() if isinstance(manifest, dict) else manifest
    urls = [r["final_url"] for r in records if r.get("final_url")] + [DAAD_PROGRAMMES_URL]
    assert len(urls) > 1
    allowed = set(json.loads(render()))
    bad = [u for u in urls if urlsplit(u).scheme != "https" or urlsplit(u).hostname not in allowed]
    assert not bad, f"the UI would refuse to link these: {bad}"


def test_hosts_are_sorted_and_unique():
    assert hosts([_entry("https://b.de/x"), _entry("https://a.de/1"), _entry("https://b.de/y")]) == ["a.de", "b.de"]


def test_a_non_https_source_is_refused():
    with pytest.raises(ValueError, match="https"):
        hosts([_entry("http://a.de/x")])
