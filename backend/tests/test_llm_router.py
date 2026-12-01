"""Batch 3b: per-agent provider routing and rate-limit failover (offline)."""

from __future__ import annotations

from unittest.mock import patch

import pytest

from app.utils import llm_client
from app.utils.llm_client import LLMError, LLMRouter, RateLimitError, _parse_json_response


class FakeProvider:
    def __init__(self, name, answers):
        self.provider = name
        self.api_key = "k"
        self.answers = list(answers)
        self.calls = []

    def call_json(self, **kw):
        self.calls.append(kw)
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer


@pytest.fixture(autouse=True)
def no_sleep(monkeypatch):
    monkeypatch.setattr(llm_client.time, "sleep", lambda s: None)


def _router(groq_answers, gemini_answers):
    groq, gemini = FakeProvider("groq", groq_answers), FakeProvider("gemini", gemini_answers)
    return LLMRouter({"groq": groq, "gemini": gemini}), groq, gemini


def test_agent_goes_to_its_configured_provider_with_that_providers_model():
    router, groq, gemini = _router([], [{"ok": 1}])
    with patch.object(llm_client.settings, "AGENT_PROVIDER_INTENT_ESCALATION", "gemini"), \
         patch.object(llm_client.settings, "GEMINI_INTENT_MODEL", "gemini-x"):
        out = router.generate_json(agent="intent_escalation", system_prompt="s", user_prompt="u")
    assert out == {"ok": 1}
    assert not groq.calls
    assert gemini.calls[0]["model"] == "gemini-x"
    assert gemini.calls[0]["agent"] == "intent_escalation"


def test_switching_provider_returns_the_same_shape():
    answer = {"intent": "refund_status", "escalation_risk": 40}
    outs = []
    for provider in ("groq", "gemini"):
        router, _, _ = _router([dict(answer)], [dict(answer)])
        with patch.object(llm_client.settings, "AGENT_PROVIDER_INTENT_ESCALATION", provider):
            outs.append(router.generate_json(agent="intent_escalation", system_prompt="s", user_prompt="u"))
    assert outs[0] == outs[1] == answer


def test_429_fails_over_to_the_other_provider_without_waiting():
    router, groq, gemini = _router([RateLimitError("429", retry_after=8)], [{"served": "gemini"}])
    with patch.object(llm_client.settings, "AGENT_PROVIDER_COACHING", "groq"):
        out = router.generate_json(agent="coaching", system_prompt="s", user_prompt="u")
    assert out == {"served": "gemini"}
    assert groq.calls[0]["retry_rate_limits"] is False  # primary did not wait
    assert len(gemini.calls) == 1


def test_rate_limited_provider_cools_down_so_next_call_goes_elsewhere_first():
    router, groq, gemini = _router([RateLimitError("429", retry_after=30)], [{"a": 1}, {"b": 2}])
    with patch.object(llm_client.settings, "AGENT_PROVIDER_COACHING", "groq"):
        router.generate_json(agent="coaching", system_prompt="s", user_prompt="u")
        assert router.order("coaching") == ["gemini", "groq"]
        out = router.generate_json(agent="coaching", system_prompt="s", user_prompt="u")
    assert out == {"b": 2}
    assert len(groq.calls) == 1  # not retried while cooling down


def test_both_providers_limited_waits_for_primary_once_then_errors():
    router, groq, gemini = _router([RateLimitError("429", retry_after=1), RateLimitError("429", retry_after=1)],
                                   [RateLimitError("quota")])
    with patch.object(llm_client.settings, "AGENT_PROVIDER_COACHING", "groq"):
        out = router.generate_json(agent="coaching", system_prompt="s", user_prompt="u")
    assert "rate_limited" in out["error"]
    assert groq.calls[-1]["retry_rate_limits"] is True  # the final attempt may wait (capped)


def test_non_rate_limit_errors_do_not_fail_over():
    router, groq, gemini = _router([LLMError("400 bad request")], [{"x": 1}])
    with patch.object(llm_client.settings, "AGENT_PROVIDER_COACHING", "groq"):
        out = router.generate_json(agent="coaching", system_prompt="s", user_prompt="u")
    assert "llm_error" in out["error"]
    assert not gemini.calls


def test_provider_without_key_is_skipped():
    router, groq, gemini = _router([{"from": "groq"}], [])
    gemini.api_key = ""
    with patch.object(llm_client.settings, "AGENT_PROVIDER_SUMMARY", "gemini"):
        assert router.generate_json(agent="summary", system_prompt="s", user_prompt="u") == {"from": "groq"}


def test_single_provider_keeps_the_capped_retry():
    router, groq, gemini = _router([{"ok": True}], [])
    gemini.api_key = ""
    router.generate_json(agent="coaching", system_prompt="s", user_prompt="u")
    assert groq.calls[0]["retry_rate_limits"] is True


def test_no_keys_returns_error():
    router, groq, gemini = _router([], [])
    groq.api_key = gemini.api_key = ""
    assert router.available() is False
    assert "error" in router.generate_json(agent="coaching", system_prompt="s", user_prompt="u")


def test_unknown_provider_setting_defaults_to_groq():
    router, _, _ = _router([], [])
    with patch.object(llm_client.settings, "AGENT_PROVIDER_COACHING", "openai"):
        assert router.provider_for("coaching") == "groq"


@pytest.mark.parametrize("text", [
    '{"intent": "refund_status"}',                       # Groq json_object mode / Gemini JSON mime
    '```json\n{"intent": "refund_status"}\n```',          # fenced
    'Here you go: {"intent": "refund_status"} thanks',     # prose around it
])
def test_json_parsing_works_for_both_providers_outputs(text):
    assert _parse_json_response(text) == {"intent": "refund_status"}


def test_default_routing_matches_the_plan():
    s = llm_client.settings
    assert (s.AGENT_PROVIDER_INTENT_ESCALATION, s.AGENT_PROVIDER_COACHING, s.AGENT_PROVIDER_SIMULATOR,
            s.AGENT_PROVIDER_SUMMARY, s.AGENT_PROVIDER_KNOWLEDGE) == ("gemini", "groq", "groq", "gemini", "gemini")
