"""The API's own hardening (OWASP API Top 10 pass): security headers on every response, CORS without wildcards,
error bodies that never echo client-chosen text, a body cap on every POST route, no server banner."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from api.dependencies import ADMIN_PATHS
from api.main import create_app
from core.config import load_settings
from eligibility.profile import Profile

ROOT = Path(__file__).resolve().parent.parent
S = "SENTINEL-sec-5521"
UI = "http://localhost:5173"
HEADERS = {
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "DENY",
    "strict-transport-security": "max-age=31536000",
}


@pytest.fixture
def make(monkeypatch):
    def build(**serve):
        s = load_settings()
        for key, value in serve.items():
            setattr(s.serve, key, value)
        monkeypatch.setattr("api.main.get_settings", lambda: s)
        app = create_app()
        return app, TestClient(app, raise_server_exceptions=False)

    return build


def post_paths(app):
    return sorted(p for p, ops in app.openapi()["paths"].items() if "post" in ops)


def assert_hardened(r):
    for name, value in HEADERS.items():
        assert r.headers.get(name) == value, (r.status_code, name)
    csp = r.headers["content-security-policy"]
    assert "default-src 'none'" in csp and "frame-ancestors 'none'" in csp
    assert "camera=()" in r.headers["permissions-policy"]


def test_every_kind_of_response_carries_the_security_headers(make):
    app, client = make(rate_per_minute=3)
    big = {"content-type": "application/json", "content-length": str(10**9)}
    responses = [
        client.get("/health"),  # 200
        client.get("/no-such-path"),  # 404
        client.post("/eligibility/check", json={}),  # 422
        client.post("/eligibility/check", content=b"{}", headers=big),  # 413, from the body-cap middleware
        client.options("/health", headers={"origin": UI, "access-control-request-method": "GET"}),  # preflight
    ]
    limited = [client.post("/eligibility/check", json={}) for _ in range(3)]
    assert limited[-1].status_code == 429
    for r in responses + limited:
        assert_hardened(r)


@pytest.mark.parametrize("origins", ["*", "https://*.pages.dev", "https://app.example.org,*"])
def test_a_wildcard_cors_origin_is_refused_at_startup(monkeypatch, origins):
    monkeypatch.setenv("CORS_ORIGINS", origins)
    with pytest.raises(ValueError, match="wildcard"):
        load_settings()


def test_cors_allows_only_the_methods_and_headers_the_ui_uses(make):
    _, client = make()
    ok = client.options("/eligibility/check", headers={
        "origin": UI, "access-control-request-method": "POST", "access-control-request-headers": "content-type"})
    assert ok.status_code == 200 and ok.headers["access-control-allow-origin"] == UI
    assert set(ok.headers["access-control-allow-methods"].replace(" ", "").split(",")) == {"GET", "POST"}
    assert "access-control-allow-credentials" not in ok.headers
    for bad in ({"access-control-request-method": "DELETE"}, {"access-control-request-method": "POST",
                                                              "access-control-request-headers": "x-anything"}):
        assert client.options("/eligibility/check", headers={"origin": UI, **bad}).status_code == 400
    other = client.options("/health", headers={"origin": "https://evil.example", "access-control-request-method": "GET"})
    assert "access-control-allow-origin" not in other.headers


def test_a_422_never_echoes_a_key_the_client_chose(make):
    app, client = make(rate_per_minute=1000, llm_per_minute=1000)
    bodies = [{S: 1}, {"profile": {S: 1}}, {"filters": {S: [S]}}, {"gaps": {S: [1]}},
              {"profile": {"subject_credits": {S: "x"}}}]
    for path in post_paths(app):
        for body in bodies:
            r = client.post(path, json=body)
            assert S not in r.text, (path, body, r.text[:300])
    r = client.post("/eligibility/check", json={"profile": {S: 1}})
    assert ["body", "profile", "*"] in [e["loc"] for e in r.json()["detail"]]  # still says where the problem is


def test_a_programme_slug_is_bounded_before_it_can_be_echoed(make):
    _, client = make()
    body = {"profile": {}, "profile_confirmed": True, "country": "Germany", "intake": "winter",
            "starting_year": 2027, "as_of": "2027-05-01"}
    assert client.post("/eligibility/check", json={**body, "targets": ["x" * 100]}).status_code == 200
    r = client.post("/eligibility/check", json={**body, "targets": ["x" * 101]})
    assert r.status_code == 422 and "x" * 101 not in r.text


def test_every_request_body_refuses_unknown_fields(make):
    # a misspelt field must not be silently dropped (a check run on a profile the student did not send)
    app, client = make(rate_per_minute=1000, llm_per_minute=1000)
    with_body = [p for p, ops in app.openapi()["paths"].items()
                 if "requestBody" in ops.get("post", {}) and p not in ADMIN_PATHS]  # those 404 before validating
    assert "/eligibility/check" in with_body
    for path in with_body:
        r = client.post(path, json={"zz_unknown": 1})
        assert "extra_forbidden" in [e["type"] for e in r.json()["detail"]], path


def test_every_post_route_has_the_body_cap(make):
    app, client = make(max_body_bytes=1000)
    paths = post_paths(app)
    assert "/eligibility/check" in paths and "/chat/stream" in paths
    for path in paths:
        r = client.post(path, content=b"x" * 1001, headers={"content-type": "application/json"})
        assert r.status_code == 413, path


@pytest.mark.parametrize("token", [None, "short-token"])
def test_admin_routes_are_404_for_every_method_without_a_usable_token(make, monkeypatch, token):
    if token:
        monkeypatch.setenv("ADMIN_TOKEN", token)  # under 32 characters: guessable, so it counts as unset
    else:
        monkeypatch.delenv("ADMIN_TOKEN", raising=False)
    _, client = make()
    for method, path in [("get", "/ingest"), ("get", "/evaluate"), ("post", "/evaluate"), ("delete", "/ingest")]:
        r = getattr(client, method)(path, headers={"authorization": f"Bearer {token}"})
        assert r.status_code == 404 and "allow" not in r.headers, (method, path)
    assert client.get("/eligibility/check").status_code == 405  # a public route still says which method it takes


def test_a_forwarded_value_that_is_not_an_address_cannot_pick_a_new_budget(make):
    _, client = make(rate_per_minute=1, client_ip_header="X-Forwarded-For")

    def hit(value):  # the limit runs before validation, so an empty body still counts
        return client.post("/eligibility/check", json={}, headers={"X-Forwarded-For": value}).status_code

    assert hit("evil-a") == 422
    assert hit("evil-b") == 429  # junk falls back to the socket address: same client, same budget
    assert hit("198.51.100.1") == 422  # a real address is still its own client


def test_a_model_answer_cannot_crash_the_citation_mapper():
    from generation.citation_mapper import map_citations

    map_citations("see [" + "1" * 5000 + "]", [])  # Python refuses int() past 4300 digits: this was a 500


def test_the_server_banner_is_off_wherever_uvicorn_starts():
    assert "--no-server-header" in (ROOT / "docker/api.Dockerfile").read_text(encoding="utf-8")
    run = (ROOT / "Makefile").read_text(encoding="utf-8").split("\nrun:\n", 1)[1].split("\n\n", 1)[0]
    assert "--no-server-header" in run


# --- one request may not cost much more than another ------------------------------------------
def test_long_lists_are_refused_and_the_error_list_stays_short(make):
    _, client = make()
    r = client.post("/profile/parse", json={"text": "x", **{f"k{i}": 1 for i in range(500)}})
    assert r.status_code == 422 and len(r.json()["detail"]) == 20
    with pytest.raises(ValueError, match="at most 50"):
        Profile(citizenships=["India"] * 51)
