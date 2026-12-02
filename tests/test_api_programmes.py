"""GET /programmes: the covered programmes, read only from committed data."""

import json

import pytest
from fastapi.testclient import TestClient

from api.limits import Window
from api.main import create_app
from core.config import load_settings
from eligibility.rules import record_tier

FIELDS = {"slug", "university", "programme", "degree", "tier", "rules_stale", "language_of_instruction",
          "intakes", "source_doc_ids"}


@pytest.fixture
def settings():
    return load_settings()


@pytest.fixture
def client(monkeypatch, settings):
    import api.routes.programmes as route

    monkeypatch.setattr(route, "get_settings", lambda: settings)  # the full suite repoints the cached settings
    app = create_app()
    return TestClient(app), app


def covered(settings):
    return sorted(p.stem for p in settings.resolve(settings.paths.rules_dir).glob("*.json"))


def test_lists_every_covered_programme_with_its_tier(client, settings):
    r = client[0].get("/programmes")
    assert r.status_code == 200
    items = r.json()["programmes"]
    assert [p["slug"] for p in items] == covered(settings)
    assert len(items) == 13
    for p in items:
        assert set(p) == FIELDS
        assert p["tier"] == record_tier(settings, p["slug"])
        assert p["rules_stale"] is False  # every committed rule file is bound to its record
        assert p["degree"] == "M.Sc."
        assert p["source_doc_ids"] and all(d.startswith("de/") for d in p["source_doc_ids"])


def test_intakes_and_language_come_from_the_record(client):
    items = {p["slug"]: p for p in client[0].get("/programmes").json()["programmes"]}
    tum = items["tum-m-sc-informatics"]
    assert tum["university"] == "TUM" and tum["programme"] == "M.Sc. Informatics"
    assert tum["intakes"] == ["summer", "winter"] and tum["language_of_instruction"] == "English"
    assert items["tu-berlin-m-sc-computer-science"]["intakes"] is None  # no deadline stated: no intake claimed


def test_a_record_changed_after_review_is_flagged_stale(client, settings, tmp_path, monkeypatch):
    slug = "kit-m-sc-computer-science"
    verified = tmp_path / "verified"
    verified.mkdir()
    for f in settings.resolve(settings.paths.verified_dir).glob("*.json"):
        (verified / f.name).write_text(f.read_text(encoding="utf-8"), encoding="utf-8")
    wrapper = json.loads((verified / f"{slug}.json").read_text(encoding="utf-8"))
    wrapper["record"]["programme"] += " (edited)"
    (verified / f"{slug}.json").write_text(json.dumps(wrapper), encoding="utf-8")
    settings.paths.verified_dir = str(verified)  # a fresh copy from load_settings, not the cached one
    items = {p["slug"]: p for p in client[0].get("/programmes").json()["programmes"]}
    assert items[slug]["rules_stale"] is True
    assert sum(p["rules_stale"] for p in items.values()) == 1


def test_takes_no_input_from_the_request(client):
    r = client[0].get("/programmes", params={"slug": "../../.env", "path": "/etc/passwd"})
    assert r.status_code == 200 and len(r.json()["programmes"]) == 13


def test_rate_limited_like_the_other_read_routes(client):
    tc, app = client
    app.state.limits.any = Window(per_minute=1, per_day=100)
    assert tc.get("/programmes").status_code == 200
    r = tc.get("/programmes")
    assert r.status_code == 429 and "retry-after" in r.headers
