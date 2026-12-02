"""Batch 1: LLM call hygiene (offline; SDKs are faked)."""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.utils import llm_client
from app.utils.llm_client import (
    GeminiClient,
    GroqClient,
    JSONValidateError,
    RateLimitError,
    _retry_with_backoff,
)


def _groq_response(content='{"ok": true}', prompt=100, completion=50, reasoning=10, remaining="7000"):
    usage = SimpleNamespace(prompt_tokens=prompt, completion_tokens=completion,
                            completion_tokens_details=SimpleNamespace(reasoning_tokens=reasoning))
    resp = SimpleNamespace(usage=usage, choices=[SimpleNamespace(message=SimpleNamespace(content=content))])
    return SimpleNamespace(headers={"x-ratelimit-remaining-tokens": remaining}, parse=lambda: resp)


def _groq_with_fake_sdk(create):
    client = GroqClient()
    client.api_key = "k"
    fake = MagicMock()
    fake.chat.completions.with_raw_response.create.side_effect = create
    client._client = fake
    return client, fake


@pytest.fixture(autouse=True)
def no_sleep(monkeypatch):
    slept: list[float] = []
    monkeypatch.setattr(llm_client.time, "sleep", lambda s: slept.append(s))
    return slept


def test_groq_passes_reasoning_effort_json_mode_and_max_tokens():
    calls = []
    client, _ = _groq_with_fake_sdk(lambda **kw: calls.append(kw) or _groq_response())
    out = client.generate_json(model="openai/gpt-oss-120b", system_prompt="s json", user_prompt="u",
                               max_tokens=400, reasoning_effort="low", agent="intent_sentiment")
    assert out == {"ok": True}
    kw = calls[0]
    assert kw["reasoning_effort"] == "low"
    assert kw["max_tokens"] == 400
    assert kw["response_format"] == {"type": "json_object"}


def test_reasoning_effort_only_sent_to_reasoning_models():
    calls = []
    client, _ = _groq_with_fake_sdk(lambda **kw: calls.append(kw) or _groq_response())
    client.generate_json(model="llama-3.3-70b-versatile", system_prompt="s", user_prompt="u", reasoning_effort="low")
    assert "reasoning_effort" not in calls[0]


def test_groq_sdk_client_is_created_once_without_sdk_retries(monkeypatch):
    import groq

    created = []
    monkeypatch.setattr(groq, "Groq", lambda **kw: created.append(kw) or MagicMock())
    client = GroqClient()
    client.api_key = "k"
    a = client._get_client()
    b = client._get_client()
    assert a is b
    assert len(created) == 1
    assert created[0]["max_retries"] == 0


def test_retry_honours_retry_after(no_sleep):
    attempts = []

    def flaky():
        attempts.append(1)
        if len(attempts) < 3:
            raise RateLimitError("429", retry_after=1.5)
        return "done"

    assert _retry_with_backoff(flaky, max_retries=3, max_wait=10) == "done"
    assert len(attempts) == 3
    assert no_sleep == [1.5, 1.5]


def test_retry_gives_up_when_wait_would_exceed_cap(no_sleep):
    attempts = []

    def limited():
        attempts.append(1)
        raise RateLimitError("429", retry_after=25)

    with pytest.raises(RateLimitError):
        _retry_with_backoff(limited, max_retries=3, max_wait=10)
    assert len(attempts) == 1
    assert no_sleep == []


def test_max_retries_zero_means_no_retry(no_sleep):
    attempts = []

    def limited():
        attempts.append(1)
        raise RateLimitError("429", retry_after=0.1)

    with pytest.raises(RateLimitError):
        _retry_with_backoff(limited, max_retries=0, max_wait=10)
    assert len(attempts) == 1


def test_groq_429_is_classified_with_retry_after():
    err = Exception("Error code: 429 - rate limit reached")
    err.status_code = 429
    err.response = SimpleNamespace(headers={"retry-after": "3"})
    classified = GroqClient._classify(err)
    assert isinstance(classified, RateLimitError)
    assert classified.retry_after == 3.0


def test_json_validate_failed_retries_once_with_low_effort():
    calls = []

    def create(**kw):
        calls.append(kw)
        if len(calls) == 1:
            raise Exception("Error code: 400 - {'code': 'json_validate_failed'}")
        return _groq_response('{"suggested_response": "hi"}')

    client, _ = _groq_with_fake_sdk(create)
    out = client.generate_json(model="openai/gpt-oss-120b", system_prompt="s", user_prompt="u",
                               reasoning_effort="medium", agent="coaching")
    assert out == {"suggested_response": "hi"}
    assert [c["reasoning_effort"] for c in calls] == ["medium", "low"]


def test_json_validate_classification():
    assert isinstance(GroqClient._classify(Exception("json_validate_failed: max tokens")), JSONValidateError)


def test_call_hook_receives_usage():
    events = []
    llm_client.CALL_HOOKS.append(events.append)
    try:
        client, _ = _groq_with_fake_sdk(lambda **kw: _groq_response(prompt=321, completion=45, reasoning=7))
        client.generate_json(model="openai/gpt-oss-120b", system_prompt="s", user_prompt="u", agent="coaching")
    finally:
        llm_client.CALL_HOOKS.remove(events.append)
    assert events[0]["provider"] == "groq"
    assert events[0]["agent"] == "coaching"
    assert (events[0]["prompt_tokens"], events[0]["completion_tokens"], events[0]["reasoning_tokens"]) == (321, 45, 7)
    assert events[0]["remaining_tokens"] == "7000"


@pytest.fixture
def fake_genai(monkeypatch):
    """Lightweight stand-in for google.genai (the real import takes 5-100 s)."""
    import sys
    import types as pytypes

    fake_types = pytypes.ModuleType("google.genai.types")
    fake_types.GenerateContentConfig = lambda **kw: SimpleNamespace(**kw)
    fake_types.HttpOptions = lambda **kw: SimpleNamespace(**kw)
    fake_pkg = pytypes.ModuleType("google.genai")
    fake_pkg.types = fake_types
    monkeypatch.setitem(sys.modules, "google.genai", fake_pkg)
    monkeypatch.setitem(sys.modules, "google.genai.types", fake_types)
    return fake_pkg


def test_gemini_requests_json_and_system_instruction(fake_genai):
    seen = {}

    def generate_content(**kw):
        seen.update(kw)
        part = SimpleNamespace(text='{"explanations": ["a"]}', thought=False)
        return SimpleNamespace(
            candidates=[SimpleNamespace(content=SimpleNamespace(parts=[part]))],
            usage_metadata=SimpleNamespace(prompt_token_count=10, candidates_token_count=5, thoughts_token_count=None),
        )

    client = GeminiClient()
    client.api_key = "k"
    client._client = SimpleNamespace(models=SimpleNamespace(generate_content=generate_content))
    out = client.generate_json(model="gemini-3.5-flash-lite", system_prompt="SYS", user_prompt="USER", max_tokens=300)
    assert out == {"explanations": ["a"]}
    cfg = seen["config"]
    assert cfg.response_mime_type == "application/json"
    assert cfg.system_instruction == "SYS"
    assert cfg.max_output_tokens == 300
    assert seen["contents"] == "USER"


def test_gemini_quota_error_is_rate_limit_with_retry_delay():
    e = Exception("429 RESOURCE_EXHAUSTED. {'retryDelay': '23s'}")
    classified = GeminiClient._classify(e)
    assert isinstance(classified, RateLimitError)
    assert classified.retry_after == 23.0


def test_gemini_thinking_budget_follows_reasoning_effort_and_adds_headroom(fake_genai):
    fake_genai.types.ThinkingConfig = lambda **kw: SimpleNamespace(**kw)
    seen = {}

    def generate_content(**kw):
        seen.update(kw)
        part = SimpleNamespace(text='{"ok": 1}', thought=False)
        return SimpleNamespace(candidates=[SimpleNamespace(content=SimpleNamespace(parts=[part]))], usage_metadata=None)

    client = GeminiClient()
    client.api_key = "k"
    client._client = SimpleNamespace(models=SimpleNamespace(generate_content=generate_content))
    client.generate_json(model="gemini-2.5-flash", system_prompt="s", user_prompt="u", max_tokens=1000,
                         reasoning_effort="medium")
    assert seen["config"].thinking_config.thinking_budget == 1024
    assert seen["config"].max_output_tokens == 1000 + 1024  # thinking no longer eats the answer's budget
    client.generate_json(model="gemini-2.5-flash", system_prompt="s", user_prompt="u", max_tokens=400,
                         reasoning_effort="low")
    assert seen["config"].thinking_config.thinking_budget == 0
    # "lite" models reject a 0 budget and don't think by default: no thinking config at all
    client.generate_json(model="gemini-3.5-flash-lite", system_prompt="s", user_prompt="u", max_tokens=400,
                         reasoning_effort="low")
    assert not hasattr(seen["config"], "thinking_config")
    assert seen["config"].max_output_tokens == 400
