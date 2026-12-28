"""LLM_BASE_URL points the client at another OpenAI-compatible server (a local model). The Gemini key must never go there."""

import pytest

from core.config import load_settings
from generation.llm_client import LLMClient

LOCAL = "http://127.0.0.1:11434/v1"


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    for name in ("LLM_BASE_URL", "LLM_MODEL", "LLM_API_KEY", "LLM_REASONING_EFFORT"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", "gemini-secret")


def test_without_an_address_nothing_changes():
    s = load_settings()
    assert "googleapis.com" in s.models.llm_base_url
    assert s.llm_api_key == "gemini-secret" and s.models.llm_fallback_models


@pytest.mark.parametrize("own_key", [None, "local-key"])
def test_the_gemini_key_is_never_sent_to_another_address(monkeypatch, own_key):
    monkeypatch.setenv("LLM_BASE_URL", LOCAL)
    monkeypatch.setenv("LLM_MODEL", "qwen3.5-4b")
    if own_key:
        monkeypatch.setenv("LLM_API_KEY", own_key)
    made = {}

    class FakeOpenAI:
        def __init__(self, **kw):
            made.update(kw)
            raise RuntimeError("stop before any request")

    monkeypatch.setattr("openai.OpenAI", FakeOpenAI)
    client = LLMClient(load_settings())
    assert client.available  # a local server needs no key
    with pytest.raises(RuntimeError, match="stop before"):
        client.complete([{"role": "user", "content": "hi"}])
    assert made["base_url"] == LOCAL
    assert "gemini-secret" not in str(made)
    assert made["api_key"] == (own_key or "none")


def test_the_gemini_fallback_models_are_dropped(monkeypatch):
    monkeypatch.setenv("LLM_BASE_URL", LOCAL)
    monkeypatch.setenv("LLM_MODEL", "qwen3.5-4b")
    assert load_settings().models.llm_fallback_models == []


def test_an_address_without_a_model_fails_at_startup(monkeypatch):
    monkeypatch.setenv("LLM_BASE_URL", LOCAL)
    with pytest.raises(ValueError, match="LLM_MODEL"):
        load_settings()


@pytest.mark.parametrize("url", ["http://example.com/v1", "ftp://127.0.0.1/v1", "127.0.0.1:11434/v1"])
def test_questions_leave_this_machine_only_encrypted(monkeypatch, url):
    monkeypatch.setenv("LLM_BASE_URL", url)
    monkeypatch.setenv("LLM_MODEL", "m")
    with pytest.raises(ValueError, match="LLM_BASE_URL"):
        load_settings()


def test_thinking_can_be_switched_off_and_a_typo_fails(monkeypatch):
    monkeypatch.setenv("LLM_REASONING_EFFORT", "none")
    assert load_settings().models.llm_reasoning_effort == "none"
    monkeypatch.setenv("LLM_REASONING_EFFORT", "lots")
    with pytest.raises(ValueError, match="LLM_REASONING_EFFORT"):
        load_settings()
