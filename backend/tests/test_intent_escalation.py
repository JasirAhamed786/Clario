"""Batch 3: merged intent + escalation call (offline)."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

from app.agents import escalation_agent, intent_escalation_agent, intent_sentiment_agent
from app.orchestration import pipeline

MERGED = {
    "intent": "refund_status", "emotion": "frustrated", "frustration_score": 62, "satisfaction_trend": "declining",
    "escalation_risk": 55, "reasoning": ["Refund past its timeline"], "triggers": [],
    "recommended_tier": "Tier 1", "recommended_action": "Raise a refund trace with the bank team.",
}


def _merged(message="my refund hasn't come after 10 days", answer=MERGED):
    with patch.object(intent_escalation_agent.llm, "available", return_value=True), \
         patch.object(intent_escalation_agent.llm, "generate_json", return_value=dict(answer)) as gen:
        out = intent_escalation_agent.run_intent_escalation_agent(
            session_id="s", customer_message=message, turn_index=2, conversation_history=[])
    return out, gen


def test_merged_output_keeps_both_old_shapes():
    merged, gen = _merged()
    assert gen.call_count == 1  # ONE call for both
    with patch.object(intent_sentiment_agent.groq_client, "api_key", "k"), \
         patch.object(intent_sentiment_agent.groq_client, "generate_json", return_value=dict(MERGED)):
        old_intent = intent_sentiment_agent.run_intent_sentiment_agent(
            session_id="s", customer_message="my refund hasn't come after 10 days", turn_index=2)
    with patch.object(escalation_agent.groq_client, "api_key", "k"), \
         patch.object(escalation_agent.groq_client, "generate_json", return_value=dict(MERGED)):
        old_esc = escalation_agent.run_escalation_agent(
            session_id="s", intent="refund_status", sentiment="frustrated", frustration_score=62, turn_index=2,
            customer_message="my refund hasn't come after 10 days")
    assert merged["intent_sentiment"] == old_intent
    assert merged["escalation"] == old_esc


def test_keyword_floor_overrides_a_low_llm_score():
    low = {**MERGED, "escalation_risk": 10, "triggers": []}
    out, _ = _merged("I am going to the consumer forum about this", low)
    esc = out["escalation"]
    assert esc["escalation_risk"] >= 90
    assert esc["risk_level"] == "high"
    assert "Legal or consumer-forum threat" in esc["triggers"]
    assert esc["alert_triggered"] is True


def test_trigger_named_by_llm_and_keyword_rule_is_not_duplicated():
    out, _ = _merged("I am going to the consumer forum", {**MERGED, "triggers": ["Legal or consumer-forum threats"]})
    assert out["escalation"]["triggers"] == ["Legal or consumer-forum threats"]


def test_risk_level_is_recomputed_server_side():
    out, _ = _merged(answer={**MERGED, "escalation_risk": 80, "risk_level": "low"})
    assert out["escalation"]["risk_level"] == "high"


def test_invalid_intent_is_normalised():
    out, _ = _merged("where is my parcel", {**MERGED, "intent": "shipping question"})
    assert out["intent_sentiment"]["intent"] == "order_status"


def test_llm_error_falls_back_to_both_heuristics():
    out, _ = _merged("I will file a chargeback, this is a fraud", {"error": "rate_limited"})
    assert out["intent_sentiment"]["note"] == "heuristic fallback"
    assert out["escalation"]["note"] == "fallback used"
    assert out["escalation"]["risk_level"] == "high"


def test_pipeline_makes_one_triage_call_and_no_separate_escalation_call():
    triage = MagicMock(return_value={
        "intent_sentiment": {"agent": "intent_sentiment", "turn_index": 0, "intent": "refund_status",
                             "emotion": "neutral", "frustration_score": 30, "satisfaction_trend": "baseline"},
        "escalation": {**escalation_agent.base_result(0), "risk_level": "high", "escalation_risk": 80},
    })
    coaching = MagicMock(return_value={"suggested_response": "x"})
    with patch.object(pipeline, "run_intent_escalation_agent", triage), \
         patch.object(pipeline, "run_knowledge_agent", return_value={"results": []}), \
         patch.object(pipeline, "run_coaching_agent", coaching):
        out = pipeline.run_pipeline(session_id="s", mode="Manual", input_message="refund not received after 10 days",
                                    product_context="", scenario="", turn_index=0,
                                    conversation_history=[{"role": "customer", "turn_index": 0,
                                                           "content": "refund not received after 10 days"}])
    assert triage.call_count == 1
    assert out["escalation"]["risk_level"] == "high"
    # high-risk turns pass the level to coaching (more reasoning effort)
    assert coaching.call_args.kwargs["risk_level"] == "high"


def test_merged_prompt_is_scoped_and_guarded():
    p = intent_escalation_agent.SYSTEM_PROMPT
    assert "ShopNest" in p and "e-commerce" in p and "BEGIN_UNTRUSTED" in p
    assert "out_of_scope" in p and "Grievance Officer" in p
