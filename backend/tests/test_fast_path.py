"""Batch 2: fast path for trivial messages (offline)."""

from __future__ import annotations

from unittest.mock import patch

import pytest

from app.orchestration import fast_path, pipeline
from app.orchestration.fast_path import classify_fast_path, is_question, match_trivial
from app.routers import conversation
from tests.fakes import FakeMongo


@pytest.mark.parametrize("msg, cat", [
    ("ok", "ack"), ("Okay.", "ack"), ("Thanks!", "thanks"), ("thank you so much 🙏", "thanks"),
    ("hi", "greeting"), ("👍", "emoji"), ("ok thanks", "thanks"), ("yes", "affirm"), ("theek hai", "ack"),
])
def test_trivial_messages_are_recognised(msg, cat):
    assert match_trivial(msg) == cat


@pytest.mark.parametrize("msg", [
    "ok where is my refund", "SN-1234567", "my order", "no", "still not received", "?",
    "thanks but this is unacceptable", "ok 2 days", "hi I want to cancel", "hello, consumer forum",
])
def test_messages_with_content_are_not_trivial(msg):
    assert match_trivial(msg) is None


@pytest.mark.parametrize("text, expected", [
    ("Could you share your order ID?", True),
    ("Would you like a refund or a replacement", True),
    ("Shall I raise a ticket for you", True),
    ("Please confirm the delivery address.", True),
    ("Your refund was processed today. It reaches UPI in 1-3 business days.", False),
    ("I've raised ticket TKT-123456 and you will hear back within 24 hours.", False),
])
def test_question_detection(text, expected):
    assert is_question(text) is expected


def _customer(turn, content, risk="low", intent="refund_status"):
    return {"role": "customer", "turn_index": turn, "content": content,
            "intent_sentiment_result": {"intent": intent, "emotion": "neutral", "frustration_score": 30},
            "knowledge_result": {"results": [{"chunk_text": "x", "source_document": "06_refunds.md",
                                              "relevance_score": 0.7, "why_relevant": "y"}]},
            "escalation_result": {"escalation_risk": 20 if risk == "low" else 80, "risk_level": risk}}


def test_yes_after_agent_question_runs_full_pipeline():
    history = [_customer(0, "refund not received"),
               {"role": "agent", "turn_index": 1, "content": "Would you like me to raise a ticket?"}]
    assert classify_fast_path("yes", history) is None


def test_ok_after_agent_statement_takes_fast_path():
    history = [_customer(0, "refund not received"),
               {"role": "agent", "turn_index": 1, "content": "I've raised a ticket; you'll hear back in 24 hours."}]
    assert classify_fast_path("ok", history) == "ack"


def test_ok_after_high_risk_turn_runs_full_pipeline():
    history = [_customer(0, "I am going to the consumer forum", risk="high"),
               {"role": "agent", "turn_index": 1, "content": "I've escalated this to the Grievance Officer."}]
    assert classify_fast_path("ok", history) is None


def test_ok_after_medium_risk_turn_runs_full_pipeline():
    history = [_customer(0, "third message about this", risk="medium"),
               {"role": "agent", "turn_index": 1, "content": "I've escalated this."}]
    assert classify_fast_path("ok thanks", history) is None


def test_manual_mode_ok_mid_conversation_runs_full_pipeline_but_thanks_does_not():
    # Manual stores only customer messages, so the agent's last message is unknown.
    history = [_customer(0, "refund not received"), {"role": "customer", "turn_index": 1, "content": "ok"}]
    assert classify_fast_path("ok", history) is None
    history[-1]["content"] = "thanks"
    assert classify_fast_path("thanks", history) == "thanks"


def test_first_message_greeting_takes_fast_path():
    assert classify_fast_path("hi", [{"role": "customer", "turn_index": 0, "content": "hi"}]) == "greeting"


def _no_llm_agents():
    """Patch every pipeline agent so any call fails the test."""
    def boom(**kw):
        raise AssertionError("an LLM agent was called on the fast path")
    return [patch.object(pipeline, name, side_effect=boom) for name in (
        "run_intent_sentiment_agent", "run_knowledge_agent", "run_coaching_agent", "run_escalation_agent")]


@pytest.mark.parametrize("msg, agent_msg", [
    ("thanks", None), ("hi", None), ("thank you so much", None), ("bye", None),
    # "ok"/"yes"/emoji need a known agent message that was not a question.
    ("👍", "Your refund reaches your card in 5-7 business days."),
    ("ok", "I've raised a ticket and you'll hear back within 24 hours."),
])
def test_trivial_messages_make_zero_llm_calls(msg, agent_msg):
    history = [_customer(0, "refund not received")]
    if agent_msg:
        history.append({"role": "agent", "turn_index": 1, "content": agent_msg})
    history.append({"role": "customer", "turn_index": 2, "content": msg})
    patches = _no_llm_agents()
    for p in patches:
        p.start()
    try:
        out = pipeline.run_pipeline(session_id="s", mode="Manual", input_message=msg, product_context="",
                                    scenario="", conversation_history=history, turn_index=1)
    finally:
        for p in patches:
            p.stop()
    for block in ("intent_sentiment", "knowledge", "coaching", "escalation"):
        assert out[block]["source"] == "rule"
    assert out["intent_sentiment"]["intent"] == "refund_status"  # reused from the previous turn
    assert out["knowledge"]["results"]  # previous knowledge reused
    assert out["coaching"]["suggested_response"]
    assert out["customer_simulation"]["customer_message"] == msg


def test_simulator_ok_after_agent_statement_skips_analysis_agents():
    history = [_customer(0, "refund not received"),
               {"role": "agent", "turn_index": 1, "content": "Your refund is processed and reaches you in 2 days."}]
    sim = {"agent": "customer_simulator", "turn_index": 2, "customer_message": "ok thanks",
           "internal_frustration_level": 20, "metadata": {}}
    patches = _no_llm_agents() + [patch.object(pipeline, "run_simulator_agent", return_value=sim)]
    for p in patches:
        p.start()
    try:
        out = pipeline.run_pipeline(session_id="s", mode="Simulator", input_message=history[-1]["content"],
                                    product_context="", scenario="", conversation_history=history, turn_index=1)
    finally:
        for p in patches:
            p.stop()
    assert out["coaching"]["source"] == "rule"
    assert out["customer_simulation"]["customer_message"] == "ok thanks"


def test_fast_path_disabled_by_setting():
    with patch.object(pipeline.settings, "FAST_PATH_ENABLED", False):
        out = pipeline.run_pipeline(session_id="s", mode="Manual", input_message="thanks", product_context="",
                                    scenario="", conversation_history=[{"role": "customer", "turn_index": 0,
                                                                        "content": "thanks"}], turn_index=0)
    assert out["coaching"].get("source") != "rule"


def test_persisted_fast_path_documents_keep_the_same_keys(monkeypatch):
    fake = FakeMongo()
    fake.sessions.insert_one({"_id": "s1", "mode": "Manual", "product_context": "ctx", "scenario": "sc"})
    monkeypatch.setattr(conversation, "mongo", fake)

    def turn(msg, idx):
        return conversation.conversation_turn(conversation.ConversationTurnRequest(
            session_id="s1", mode="Manual", product_context="", scenario="", user_message=msg, turn_index=idx))

    turn("my refund for SN-1234567 hasn't come after 10 days", 0)  # normal path (heuristic fallbacks offline)
    out = turn("thanks", 1)
    assert out.coaching["source"] == "rule"
    normal, quick = sorted(fake.messages.docs, key=lambda d: d["turn_index"])
    assert set(normal) == set(quick)
    for field in ("intent_sentiment_result", "knowledge_result", "coaching_result", "escalation_result"):
        # "note" only appears on offline heuristic fallbacks, not on real LLM results.
        assert set(normal[field]) - {"note"} <= set(quick[field]), field
        assert quick[field]["source"] == "rule"
