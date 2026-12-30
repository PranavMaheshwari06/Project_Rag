"""The MCP server through the SDK's own client: in memory, and once as a real stdio subprocess. No models, no network."""

import asyncio
import json
import sys
from pathlib import Path

import pytest
from mcp import Client, StdioServerParameters

from agent.tools import TOOLS, Toolbox
from core.config import load_settings
from eligibility.profile import Profile
from mcp_server.__main__ import build_server, main
from schemas.common import Chunk, RetrievedChunk

ROOT = Path(__file__).resolve().parent.parent
KIT = "kit-m-sc-computer-science"
EXAMPLE = ROOT / "data/eligibility/examples/synthetic_kit_cs.json"


class FakePipeline:
    def search(self, query, mode, top_k):
        chunk = Chunk(chunk_id="c1", doc_id="d", source="d", title="Visa page", section_path="Funds",
                      url="https://example.org/visa", text="You need 11,904 euros.", token_count=5)
        return [RetrievedChunk(chunk=chunk, rerank_score=0.0 if "weak" in query else 0.9)]


def ask(server, *calls):
    """The tool list, then (is_error, text) of each call."""
    async def go():
        async with Client(server) as client:
            tools = (await client.list_tools()).tools
            results = [await client.call_tool(name, args) for name, args in calls]
            return tools, [(r.is_error, r.content[0].text) for r in results]
    return asyncio.run(go())


def server(profile=None):
    return build_server(Toolbox(load_settings(), FakePipeline(), profile, intake="winter", starting_year=2027))


def test_the_tools_are_the_agents_and_read_only():
    tools, _ = ask(server())
    assert {t.name for t in tools} == set(TOOLS)
    assert all(t.annotations.read_only_hint for t in tools)
    # no argument takes the student's facts, a file or an address
    assert {a for t in tools for a in t.input_schema["properties"]} == {
        "query", "programme", "fields", "best", "passing", "obtained"}


def test_facts_come_with_their_link():
    _, (search, weak, record, grade) = ask(
        server(), ("search_sources", {"query": "blocked account"}), ("search_sources", {"query": "weak"}),
        ("get_requirements", {"programme": KIT, "fields": ["min_total_ects"]}),
        ("convert_grade", {"best": 10, "passing": 4, "obtained": 8.5}))
    assert "[1] Visa page, Funds\nhttps://example.org/visa\nYou need 11,904 euros." in search[1]
    assert weak == (False, "No passage is relevant enough to cite.")
    assert "Source quote:" in record[1] and "https://" in record[1] and "180" in record[1]
    assert "1.75" in grade[1] and "not an official conversion" in grade[1]


def test_the_engine_decides_and_the_profile_stays_out():
    profile = Profile.model_validate({**json.loads(EXAMPLE.read_text(encoding="utf-8")), "total_credits": "163.5"})
    _, ((error, text),) = ask(server(profile), ("check_eligibility", {"programme": KIT}))
    assert not error and text.startswith("Engine headline (report it as is, do not change it): ")
    assert "does_not_meet" in text and "163.5" not in text


def test_failures_are_tool_errors_the_model_can_read():
    _, results = ask(server(), ("check_eligibility", {"programme": KIT}), ("get_requirements", {"programme": "../.env"}),
                     ("search_sources", {"query": ""}), ("get_requirements", {"programme": KIT, "fields": ["nope"]}))
    assert all(error for error, _ in results)
    assert "supplied no profile" in results[0][1] and "is not covered" in results[1][1]


def test_a_real_client_over_stdio_from_any_folder(tmp_path):
    params = StdioServerParameters(command=sys.executable, args=["-m", "mcp_server", "--profile", str(EXAMPLE)],
                                   cwd=tmp_path, env={"PYTHONPATH": str(ROOT)})
    tools, ((error, text),) = ask(params, ("check_eligibility", {"programme": KIT}))
    assert len(tools) == 4 and not error and "Engine headline" in text


def test_a_bad_profile_is_named_by_field_not_by_value(tmp_path, capsys):
    bad = tmp_path / "p.json"
    bad.write_text(json.dumps({"total_credits": "secret-value"}), encoding="utf-8")
    with pytest.raises(SystemExit):
        main(["--profile", str(bad)])
    err = capsys.readouterr().err
    assert "total_credits" in err and "secret-value" not in err
