"""
intent_escalation_agent.py

Merged Intent & Sentiment + Escalation Risk agent: ONE structured LLM call
classifies the latest ShopNest customer message (intent, emotion,
frustration, trend) and scores escalation risk for the conversation.

Output: {"intent_sentiment": <same shape as intent_sentiment_agent>,
         "escalation": <same shape as escalation_agent>}

Validation is shared with the standalone agents: intent normalisation, the
escalation keyword-trigger floor and server-side risk_level recomputation.
On any LLM failure the two existing heuristics are used. Never raises.
"""

from __future__ import annotations

from typing import Any

from app.agents.escalation_agent import _fallback as escalation_fallback
from app.agents.escalation_agent import base_result, escalation_result_from_llm
from app.agents.intent_sentiment_agent import _heuristic_analysis, intent_result_from_llm
from app.core.config import settings
from app.core.domain import COMPANY_PROFILE, INJECTION_GUARD, INTENTS, brand, scope_line, wrap_untrusted
from app.utils.llm_client import groq_client


def build_system_prompt() -> str:
    matrix = "; ".join(f"{e['level']}: {e['owner']} (SLA {e['sla']})" for e in COMPANY_PROFILE["escalation_matrix"])
    triggers = "\n".join(f"- {t}" for t in COMPANY_PROFILE["mandatory_escalation_triggers"])
    return f"""You are the triage analyst for {brand()} e-commerce customer support.
{scope_line()}

TASK 1: classify the LATEST customer message.
- intent: EXACTLY ONE of: {", ".join(INTENTS)}
  Guidance: order_status = where is my order / tracking; delivery_delay = past the promised date, stuck, failed delivery;
  return_request = return or pickup problems; refund_status = refund not received / timeline; exchange = size or colour;
  damaged_or_wrong_item = broken, defective, wrong or missing item; payment_failed = money debited but no order, payment or
  EMI errors; cod_issue = Cash on Delivery; cancellation; coupon_or_offer; account_login = OTP, login, locked, security;
  product_inquiry; warranty = warranty claims, DOA, service centre; seller_complaint; membership = {brand()} Plus;
  complaint = general dissatisfaction fitting no specific intent; out_of_scope = anything unrelated to shopping with {brand()}.
- emotion: calm, neutral, confused, anxious, frustrated, angry, disappointed, satisfied or urgent
- frustration_score: 0-100 (0-20 calm, 21-40 mildly concerned, 41-60 frustrated, 61-80 very frustrated, 81-100 extremely angry)
- satisfaction_trend: improving, declining, stable, or baseline (first message)

TASK 2: score escalation risk for the conversation so far (0-100).
Escalation matrix: {matrix}.
MANDATORY triggers (risk >= 75 when any is present):
{triggers}
Other high-risk signals: repeated failed or delayed refunds, money debited but no order, abusive or threatening language,
orders above ₹25,000, several contacts about the same issue. 45-74 = growing risk (rising frustration, second contact,
refund past its timeline); below 45 = routine.

{INJECTION_GUARD}

Output STRICT JSON only:
{{"intent": "", "emotion": "", "frustration_score": 0, "satisfaction_trend": "", "escalation_risk": 0,
 "reasoning": ["1-3 short, specific reasons"], "triggers": ["names copied EXACTLY from the mandatory list, or empty"],
 "recommended_tier": "Tier 1 | Tier 2 | Supervisor | Grievance Officer", "recommended_action": "short next step"}}"""


SYSTEM_PROMPT = build_system_prompt()


def _fallback(customer_message: str, turn_index: int) -> dict:
    intent = _heuristic_analysis(customer_message, turn_index)
    esc = escalation_fallback(base_result(turn_index), intent["intent"], intent["emotion"],
                              intent["frustration_score"], customer_message)
    return {"intent_sentiment": intent, "escalation": esc}


def run_intent_escalation_agent(
    *,
    session_id: str,
    customer_message: str,
    turn_index: int,
    conversation_history: list[dict[str, Any]] | None = None,
    product_context: str = "",
    **_: Any,
) -> dict:
    """Classify intent/sentiment and score escalation risk in one call. Never raises."""
    history = [m for m in (conversation_history or []) if m.get("content")]
    if history and history[-1].get("role") == "customer" and history[-1].get("content") == customer_message:
        history = history[:-1]
    context = "\n".join(f"[{str(m.get('role', 'unknown')).upper()}]: {m.get('content', '')}" for m in history[-6:])
    user_prompt = f"""Session context: {product_context or "(not set)"}
Turn index: {turn_index}

Recent conversation:
{wrap_untrusted(context or "(first message)")}

Latest customer message:
{wrap_untrusted(customer_message)}

Return STRICT JSON ONLY."""

    if not groq_client.api_key:
        print("[intent_escalation_agent] No LLM key. Using heuristics.")
        return _fallback(customer_message, turn_index)

    try:
        result = groq_client.generate_json(
            model=settings.GROQ_INTENT_MODEL,
            system_prompt=SYSTEM_PROMPT,
            user_prompt=user_prompt,
            temperature=0.1,
            max_tokens=settings.MAX_TOKENS_INTENT_ESCALATION,
            reasoning_effort=settings.REASONING_EFFORT_INTENT_ESCALATION,
            agent="intent_escalation",
        )
        if not isinstance(result, dict) or "error" in result:
            print(f"[intent_escalation_agent] LLM error: {result.get('error') if isinstance(result, dict) else result}. Heuristics.")
            return _fallback(customer_message, turn_index)
        return {
            "intent_sentiment": intent_result_from_llm(result, customer_message, turn_index),
            "escalation": escalation_result_from_llm(result, base_result(turn_index), customer_message),
        }
    except Exception as e:
        print(f"[intent_escalation_agent] Unexpected error: {type(e).__name__}: {e}. Heuristics.")
        return _fallback(customer_message, turn_index)
