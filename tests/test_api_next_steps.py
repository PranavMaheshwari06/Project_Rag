"""POST /next-steps: an ordered, cited to-do list built without the LLM from the rule files and the registry."""

import logging

import pytest
from fastapi.testclient import TestClient

from api.limits import Window
from api.main import create_app
from core.config import load_settings

TUM_INF, TUM_DEA = "tum-m-sc-informatics", "tum-m-sc-data-engineering-and-analytics"
RWTH, BERLIN = "rwth-aachen-m-sc-computer-science", "tu-berlin-m-sc-computer-science"
STAGES = ["before_applying", "visa_document", "visa_funds", "arrival", "after_graduation"]
SENTINEL = "ZZ-SENTINEL-PROFILE-7731"


@pytest.fixture
def client(monkeypatch):
    import api.routes.next_steps as route

    monkeypatch.setattr(route, "get_settings", load_settings)  # the full suite repoints the cached settings
    app = create_app()
    return TestClient(app), app


def post(client, **over):
    body = {"slugs": [TUM_INF], "intake": "winter", "starting_year": 2027, "gaps": {}} | over
    return client[0].post("/next-steps", json=body)


def test_steps_follow_the_stage_order_and_every_step_is_sourced(client):
    r = post(client, slugs=[TUM_INF, RWTH, BERLIN], gaps={TUM_INF: ["aps", "english"]})
    assert r.status_code == 200
    steps = r.json()["steps"]
    order = [STAGES.index(s["stage"]) for s in steps]
    assert order == sorted(order) and order[0] == 0 and set(order) == set(range(5))
    for s in steps:
        assert s["programmes"] and s["sources"]
        for src in s["sources"]:
            assert (src["doc_id"] and src["quote"]) or src["url"].startswith("https://")


def test_a_step_several_programmes_need_is_listed_once_naming_them(client):
    r = post(client, slugs=[TUM_INF, TUM_DEA], gaps={TUM_INF: ["aps"], TUM_DEA: ["aps"]})
    steps = r.json()["steps"]
    aps = [s for s in steps if s["kind"] == "requirement"]
    assert len(aps) == 1 and aps[0]["programmes"] == [TUM_DEA, TUM_INF]
    assert len({(x["doc_id"], x["quote"]) for x in aps[0]["sources"]}) == len(aps[0]["sources"])
    deadlines = [s for s in steps if s["kind"] == "deadline"]
    assert len(deadlines) == 1 and deadlines[0]["programmes"] == [TUM_DEA, TUM_INF]
    health = [s for s in steps if any(x["url"] and "plan-your-studies/health-insurance" in x["url"]
                                      for x in s["sources"])]
    assert len(health) == 1  # a country page shows up once whatever the number of programmes


def test_a_date_appears_only_when_a_source_publishes_one(client):
    steps = post(client, slugs=[TUM_INF, RWTH, BERLIN]).json()["steps"]
    tum = [s for s in steps if s["kind"] == "deadline" and TUM_INF in s["programmes"]]
    assert [s["date"] for s in tum] == ["2027-05-31"] and tum[0]["date_note"] is None
    rwth = [s for s in steps if s["kind"] == "deadline" and RWTH in s["programmes"]]
    assert rwth[0]["date"] is None and "citizenship" in rwth[0]["date_note"]  # two dates by group: no guess
    berlin = [s for s in steps if s["kind"] == "deadline" and BERLIN in s["programmes"]]
    assert berlin[0]["date"] is None and berlin[0]["date_note"] == "no date published"
    assert all(s["date"] or s["date_note"] for s in steps if s["kind"] == "deadline")


def test_summer_intake_uses_the_previous_year_where_the_page_says_so(client):
    steps = post(client, intake="summer").json()["steps"]
    assert [s["date"] for s in steps if s["kind"] == "deadline"] == ["2026-11-30"]


def test_an_unknown_slug_is_not_covered_and_borrows_nothing(client):
    body = post(client, slugs=[TUM_INF, "lmu-m-sc-informatics"]).json()
    assert body["not_covered"] == ["lmu-m-sc-informatics"]
    assert all("lmu-m-sc-informatics" not in s["programmes"] for s in body["steps"])
    assert body["notices"]


def test_an_unknown_requirement_id_is_refused_without_echoing_it(client):
    r = post(client, gaps={TUM_INF: [SENTINEL]})
    assert r.status_code == 400 and SENTINEL not in r.text


def test_no_profile_field_is_accepted_echoed_or_logged(client, caplog):
    caplog.set_level(logging.DEBUG)
    r = post(client, profile={"degree_country": SENTINEL})
    assert r.status_code == 422 and SENTINEL not in r.text
    ok = post(client, gaps={TUM_INF: ["aps"]})
    assert ok.status_code == 200 and SENTINEL not in caplog.text


def test_a_programme_whose_record_changed_after_review_gets_a_notice(monkeypatch, tmp_path):
    import json

    import api.routes.next_steps as route

    s = load_settings()
    verified = tmp_path / "verified"
    verified.mkdir()
    for f in s.resolve(s.paths.verified_dir).glob("*.json"):
        (verified / f.name).write_text(f.read_text(encoding="utf-8"), encoding="utf-8")
    wrapper = json.loads((verified / f"{TUM_INF}.json").read_text(encoding="utf-8"))
    wrapper["record"]["programme"] += " (edited)"
    (verified / f"{TUM_INF}.json").write_text(json.dumps(wrapper), encoding="utf-8")
    s.paths.verified_dir = str(verified)
    monkeypatch.setattr(route, "get_settings", lambda: s)
    body = TestClient(create_app()).post("/next-steps", json={
        "slugs": [TUM_INF, TUM_DEA], "intake": "winter", "starting_year": 2027}).json()
    stale = [n for n in body["notices"] if "re-reviewed" in n]
    assert len(stale) == 1 and TUM_INF in stale[0]
    assert body["steps"]  # the cited steps stay; the notice says to check the dates on the official page


def test_a_slug_is_bounded_before_it_can_be_echoed(client):
    assert post(client, slugs=["x" * 100]).json()["not_covered"] == ["x" * 100]
    r = post(client, slugs=["x" * 101])
    assert r.status_code == 422 and "x" * 101 not in r.text


def test_rate_limited_like_the_other_read_routes(client):
    client[1].state.limits.any = Window(per_minute=1, per_day=100)
    assert post(client).status_code == 200
    r = post(client)
    assert r.status_code == 429 and "retry-after" in r.headers
