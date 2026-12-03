"""frontend/src/generated/sources.json maps every doc id a report can cite to an https page the UI may link to."""

import json
from pathlib import Path
from urllib.parse import urlsplit

from ingestion.registry import RegistryEntry
from scripts.export_ui_hosts import render as render_hosts
from scripts.export_ui_sources import OUT, render, sources

ROOT = Path(__file__).resolve().parent.parent
CITING = [
    *sorted((ROOT / "data/eligibility/rules").glob("*.json")),
    ROOT / "data/eligibility/finance.json",
]


def _doc_ids(node) -> set[str]:
    if isinstance(node, dict):
        own = {node["doc_id"]} if isinstance(node.get("doc_id"), str) else set()
        return own.union(*(_doc_ids(v) for v in node.values()))
    if isinstance(node, list):
        return set().union(*(_doc_ids(v) for v in node))
    return set()


def test_committed_map_matches_the_registry():
    assert (ROOT / OUT).read_text(encoding="utf-8") == render(), (
        "stale: run `make ui-contract` and commit the file"
    )


def test_every_cited_doc_id_is_in_the_map():
    cited = set().union(
        *(_doc_ids(json.loads(p.read_text(encoding="utf-8"))) for p in CITING)
    )
    assert len(cited) > 10
    assert cited <= set(json.loads(render())["docs"]), (
        f"cited but not mapped: {cited - set(json.loads(render())['docs'])}"
    )


def test_every_link_is_https_on_an_allowed_host():
    body = json.loads(render())
    allowed = set(json.loads(render_hosts()))
    links = [v["url"] for v in body["docs"].values()] + [body["daad"]]
    bad = [
        u
        for u in links
        if urlsplit(u).scheme != "https" or urlsplit(u).hostname not in allowed
    ]
    assert not bad, f"the UI would refuse to link these: {bad}"


def test_final_url_wins_over_the_registry_url():
    entry = RegistryEntry(
        id="de/x", url="https://a.de/old", country="DE", layer="rules", title="X"
    )
    assert sources([entry], {"de/x": {"final_url": "https://a.de/new"}}) == {
        "de/x": {"url": "https://a.de/new", "title": "X"}
    }
    assert sources([entry], {}) == {"de/x": {"url": "https://a.de/old", "title": "X"}}
