"""Batch 4: prompt trimming keeps policy grounding; knowledge explanations are lazy (offline)."""

from __future__ import annotations

import re
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from app.agents import coaching_agent, knowledge_agent
from app.core.domain import INTENTS, policy_brief
from app.routers import knowledge as knowledge_router
from app.utils.text import best_excerpt
from tests.fakes import FakeMongo

KB = Path(__file__).resolve().parents[2] / "knowledge_base" / "ecommerce"

# Facts the coaching prompt must still contain for each intent (from COMPANY_PROFILE).
REQUIRED_FACTS = {
    "refund_status": ["1–3 business days", "5–7 business days", "IMPS"],
    "return_request": ["10 days from delivery", "7 days from delivery for fashion"],
    "exchange": ["Size/colour exchange within 7 days"],
    "damaged_or_wrong_item": ["48 hours", "free replacement or full refund"],
    "payment_failed": ["Auto-reversal within 48 hours", "5 business days"],
    "cod_issue": ["₹50,000", "₹20 handling fee"],
    "cancellation": ["Free before shipping"],
    "coupon_or_offer": ["One coupon per order"],
    "delivery_delay": ["3–7 days", "₹99"],
    "warranty": ["DOA", "brand service centre"],
    "membership": ["₹499/year"],
    "account_login": ["24x7"],
}
ALWAYS = ["Up to ₹200 wallet credit", "Up to ₹1,000", "Grievance Officer", "Legal or consumer-forum threats", "SN-XXXXXXX"]


@pytest.mark.parametrize("intent", INTENTS)
def test_coaching_prompt_keeps_the_policy_facts_each_intent_needs(intent):
    prompt = coaching_agent.build_system_prompt(intent)
    for fact in REQUIRED_FACTS.get(intent, []) + ALWAYS:
        assert fact in prompt, f"{intent}: missing {fact!r}"
    assert "BEGIN_UNTRUSTED" in prompt and "ShopNest" in prompt


def test_scoped_brief_is_shorter_than_the_full_profile():
    full = policy_brief()
    assert policy_brief("refund_status") != full
    assert len(policy_brief("refund_status")) < 0.75 * len(full)
    assert policy_brief("complaint") == full  # general complaints keep everything
    assert policy_brief(None) == full          # summary agent keeps the full profile


def test_excerpt_keeps_the_relevant_fact():
    text = re.sub(r"\s+", " ", (KB / "06_refunds_policy_and_timelines.md").read_text(encoding="utf-8"))
    excerpt = best_excerpt(text, "refund not received after 10 days, paid by credit card", 700)
    assert len(excerpt) <= 710
    assert "5–7 business days" in excerpt


def test_coaching_prompt_fits_the_token_budget():
    long_chunk = re.sub(r"\s+", " ", (KB / "06_refunds_policy_and_timelines.md").read_text(encoding="utf-8"))
    kb = [{"chunk_text": long_chunk, "source_document": "06.md"}] * 3
    history = [{"role": "customer" if i % 2 else "agent", "content": "x " * 60} for i in range(12)]
    seen = {}

    def capture(**kw):
        seen.update(kw)
        return {"suggested_response": "ok"}

    with patch.object(coaching_agent.llm, "available", return_value=True), \
         patch.object(coaching_agent.llm, "generate_json", side_effect=capture):
        coaching_agent.run_coaching_agent(session_id="s", intent="refund_status", sentiment="frustrated",
                                          frustration_score=60, recommended_kb=kb, customer_message="my refund?",
                                          turn_index=3, conversation_history=history)
    total_chars = len(seen["system_prompt"]) + len(seen["user_prompt"])
    assert total_chars / 4 <= 1600, total_chars   # ~4 chars per token; was ~10,200 chars before
    assert seen["user_prompt"].count("(06.md)") == 2  # top 2 chunks only


def test_high_risk_coaching_gets_more_reasoning_effort():
    seen = {}
    with patch.object(coaching_agent.llm, "available", return_value=True), \
         patch.object(coaching_agent.llm, "generate_json", side_effect=lambda **kw: seen.update(kw) or {"suggested_response": "x"}):
        coaching_agent.run_coaching_agent(session_id="s", intent="complaint", sentiment="angry", customer_message="m",
                                          turn_index=1, risk_level="high")
    assert seen["reasoning_effort"] == coaching_agent.settings.REASONING_EFFORT_COACHING_HIGH_RISK


def test_knowledge_retrieval_makes_no_llm_call():
    hits = [{"text": "Refund timelines: UPI 1–3 business days; cards 5–7 business days.", "similarity": 0.6,
             "source_document": "06_refunds_policy_and_timelines.md"}]
    with patch.object(knowledge_agent.rag_service, "query_chroma", return_value=hits), \
         patch.object(knowledge_agent.llm, "generate_json", side_effect=AssertionError("LLM called")):
        out = knowledge_agent.run_knowledge_agent(session_id="s", intent="refund_status", persona=None,
                                                  product_context="", query_text="card refund late", turn_index=2)
    r = out["results"][0]
    assert r["why_relevant_source"] == "rule"
    assert r["why_relevant"].startswith("Refunds policy and timelines:")
    assert set(r) >= {"chunk_text", "source_document", "relevance_score", "why_relevant"}


def _explain_setup(monkeypatch):
    fake = FakeMongo()
    fake.messages.insert_one({
        "_id": "m1", "session_id": "s1", "role": "customer", "turn_index": 2, "content": "card refund late",
        "intent_sentiment_result": {"intent": "refund_status"},
        "knowledge_result": {"turn_index": 1, "results": [{"chunk_text": "Cards 5–7 business days.",
                                                           "why_relevant": "rule text"}]},
    })
    monkeypatch.setattr(knowledge_router, "mongo", fake)
    return fake


def test_explain_endpoint_calls_llm_once_and_caches(monkeypatch):
    fake = _explain_setup(monkeypatch)
    explain = MagicMock(return_value="Gives the card refund timeline.")
    monkeypatch.setattr(knowledge_router, "explain_chunk", explain)
    first = knowledge_router.explain_knowledge(session_id="s1", turn_index=1, index=0)
    second = knowledge_router.explain_knowledge(session_id="s1", turn_index=1, index=0)
    assert (first.source, first.cached) == ("llm", False)
    assert (second.why_relevant, second.cached) == ("Gives the card refund timeline.", True)
    assert explain.call_count == 1
    assert fake.messages.docs[0]["knowledge_result"]["results"][0]["why_relevant_llm"]


def test_explain_endpoint_falls_back_to_rule_text(monkeypatch):
    _explain_setup(monkeypatch)
    monkeypatch.setattr(knowledge_router, "explain_chunk", lambda *a: None)
    out = knowledge_router.explain_knowledge(session_id="s1", turn_index=1, index=0)
    assert (out.why_relevant, out.source) == ("rule text", "rule")


def test_explain_endpoint_404s(monkeypatch):
    from fastapi import HTTPException

    _explain_setup(monkeypatch)
    with pytest.raises(HTTPException):
        knowledge_router.explain_knowledge(session_id="s1", turn_index=9, index=0)
    with pytest.raises(HTTPException):
        knowledge_router.explain_knowledge(session_id="s1", turn_index=1, index=5)
