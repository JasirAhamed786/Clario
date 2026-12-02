"""
escalation_agent.py

Escalation Risk Monitor Agent (Groq). Applies the ShopNest escalation matrix
and mandatory triggers. Returns escalation_risk on a 0-100 scale; the server
recomputes risk_level (>=75 high, >=45 medium, else low). Never raises.
"""

from __future__ import annotations

import re
from typing import Any

from app.core.config import settings
from app.core.domain import COMPANY_PROFILE, INJECTION_GUARD, brand, scope_line, wrap_untrusted
from app.utils.llm_client import groq_client


def build_system_prompt() -> str:
    matrix = "\n".join(
        f"- {e['level']}: {e['owner']} (resolution SLA {e['sla']})" for e in COMPANY_PROFILE["escalation_matrix"]
    )
    triggers = "\n".join(f"- {t}" for t in COMPANY_PROFILE["mandatory_escalation_triggers"])
    return f"""You are the escalation risk monitor for {brand()} e-commerce customer support.
{scope_line()}

{brand()} escalation matrix:
{matrix}

MANDATORY escalation triggers (risk must be >= 75 when any is present):
{triggers}

Additional high-risk signals: repeated failed or delayed refunds, money debited but no order created,
abusive or threatening language, high-value orders (above ₹25,000), customer saying they have contacted
support several times. Goodwill limits: Tier 1 up to ₹200, Tier 2 up to ₹1,000, supervisor above that.

Score escalation_risk from 0 to 100. Use 75+ for mandatory triggers, 45-74 for growing risk
(rising frustration, second contact, refund past its timeline), below 45 for routine queries.

{INJECTION_GUARD}

Output STRICT JSON only:
{{
  "escalation_risk": 0,
  "reasoning": ["1-3 short, specific reasons"],
  "triggers": ["names copied EXACTLY from the mandatory trigger list above, or empty"],
  "recommended_tier": "Tier 1 | Tier 2 | Supervisor | Grievance Officer",
  "recommended_action": "short, actionable next step for the agent"
}}"""


ESCALATION_SYSTEM_PROMPT = build_system_prompt()

_TRIGGER_PATTERNS: list[tuple[str, int, str, str]] = [
    (r"\b(consumer (forum|court)|legal|lawyer|advocate|legal notice|sue|police|fir)\b", 90,
     "Legal or consumer-forum threat", "Grievance Officer"),
    (r"\b(chargeback|charge back|dispute (the|this) (charge|transaction))\b", 85, "Chargeback mention", "Supervisor"),
    (r"\b(fire|smoke|sparking|spark|burn|burnt|explod\w*|shock|overheat\w*)\b", 85, "Product safety hazard", "Supervisor"),
    (r"\b(third time|3rd time|fourth time|again and again|(called|contacted|messaged) (you )?(\d+|three|four|many|several) times)\b",
     80, "3+ contacts on the same issue", "Tier 2"),
    (r"\b(idiot|stupid|fool|useless|cheat|cheaters|fraud|scam)\b", 70, "Abusive or accusatory language", "Tier 2"),
    (r"\b(debited|deducted)\b", 55, "Money debited but no order", "Tier 1"),
]


def _level(risk: int) -> str:
    return "high" if risk >= 75 else ("medium" if risk >= 45 else "low")


def keyword_triggers(message: str) -> list[tuple[int, str, str]]:
    msg = (message or "").lower()
    return [(score, name, tier) for pat, score, name, tier in _TRIGGER_PATTERNS if re.search(pat, msg)]


def run_escalation_agent(
    *,
    session_id: str,
    intent: str,
    sentiment: str,
    frustration_score: int | None = None,
    turn_index: int,
    conversation_state: dict[str, Any] | None = None,
    customer_message: str = "",
    product_context: str = "",
    conversation_history: list[dict[str, Any]] | None = None,
    **_: Any,
) -> dict:
    """Assess escalation risk. Returns escalation_risk 0-100, risk_level, reasoning,
    recommended_action, recommended_tier, triggers, alert_triggered."""
    conversation_state = conversation_state or {}
    prior_customer_msgs = [
        m.get("content", "") for m in (conversation_history or []) if m.get("role") == "customer"
    ][-4:]
    fr_text = f"{frustration_score}/100" if frustration_score is not None else "unknown"

    user_prompt = f"""Session context: {product_context or "(not set)"}
Detected intent: {intent}
Detected emotion: {sentiment}
Frustration score: {fr_text}
Turn index: {turn_index}
Additional signal: {conversation_state.get("signal") or "(none)"}

Recent customer messages:
{wrap_untrusted(chr(10).join(prior_customer_msgs) or "(none)")}

Latest customer message:
{wrap_untrusted(customer_message or "(no customer message available)")}

Assess escalation risk. Output STRICT JSON ONLY."""

    result = base_result(turn_index)

    if not groq_client.api_key:
        print("[escalation_agent] GROQ_API_KEY not set. Returning fallback.")
        return _fallback(result, intent, sentiment, frustration_score, customer_message)

    try:
        gres = groq_client.generate_json(
            model=settings.GROQ_INTENT_MODEL,
            system_prompt=ESCALATION_SYSTEM_PROMPT,
            user_prompt=user_prompt,
            temperature=0.2,
            max_tokens=settings.MAX_TOKENS_ESCALATION,
            reasoning_effort=settings.REASONING_EFFORT_ESCALATION,
            agent="escalation",
        )
        if not isinstance(gres, dict) or "error" in gres:
            print(f"[escalation_agent] API error. Using fallback.")
            return _fallback(result, intent, sentiment, frustration_score, customer_message)
        return escalation_result_from_llm(gres, result, customer_message)
    except Exception as e:
        print(f"[escalation_agent] Unexpected error: {type(e).__name__}: {e}. Using fallback.")
        return _fallback(result, intent, sentiment, frustration_score, customer_message)


def base_result(turn_index: int) -> dict:
    return {
        "agent": "escalation_risk",
        "turn_index": turn_index,
        "escalation_risk": 0,
        "risk_level": "low",
        "reasoning": [],
        "triggers": [],
        "recommended_tier": "Tier 1",
        "recommended_action": "",
        "alert_triggered": False,
    }


def escalation_result_from_llm(gres: dict, result: dict, customer_message: str) -> dict:
    """Validate an LLM escalation answer: clamp the score, apply the keyword
    trigger floor and recompute risk_level server-side."""
    try:
        risk = float(gres.get("escalation_risk", 0))
    except (TypeError, ValueError):
        risk = 0.0
    if 0 < risk <= 1:  # tolerate a 0-1 answer
        risk *= 100
    risk_int = int(round(max(0.0, min(100.0, risk))))

    # Deterministic floor for mandatory triggers the model may miss.
    triggers = ([str(t).strip() for t in (gres.get("triggers") or []) if str(t).strip()]
                if isinstance(gres.get("triggers"), list) else [])
    def _norm(t: str) -> str:  # "Legal ... threats" (profile) == "Legal ... threat" (keyword rule)
        return re.sub(r"s$", "", t.strip().lower())

    for score, name, _tier in keyword_triggers(customer_message):
        risk_int = max(risk_int, score)
        if _norm(name) not in {_norm(t) for t in triggers}:
            triggers.append(name)

    raw = gres.get("reasoning", [])
    reasons = ([str(r).strip() for r in raw[:3] if str(r).strip()] if isinstance(raw, list)
               else ([raw.strip()] if isinstance(raw, str) and raw.strip() else []))

    level = _level(risk_int)
    result.update({
        "escalation_risk": risk_int,
        "risk_level": level,
        "reasoning": reasons,
        "triggers": triggers,
        "recommended_tier": str(gres.get("recommended_tier") or ("Tier 2" if level == "high" else "Tier 1")),
        "recommended_action": str(gres.get("recommended_action", "") or "").strip(),
        "alert_triggered": level == "high",
    })
    return result


def _fallback(result: dict, intent: str, sentiment: str, frustration_score: int | None, customer_message: str = "") -> dict:
    """A safe, non-crashing result used on API errors or missing keys."""
    risk, tier = 30, "Tier 1"
    if frustration_score is not None and frustration_score >= 70:
        risk = 80
    elif frustration_score is not None and frustration_score >= 45:
        risk = 50
    triggers = []
    for score, name, t in keyword_triggers(customer_message):
        if score > risk:
            risk, tier = score, t
        triggers.append(name)

    level = _level(risk)
    if level == "high" and tier == "Tier 1":
        tier = "Tier 2"
    result.update({
        "escalation_risk": risk,
        "risk_level": level,
        "reasoning": [f"Customer appears {sentiment or 'neutral'}.", f"Intent: {intent.replace('_', ' ')}."]
        + ([f"Trigger: {triggers[0]}."] if triggers else []),
        "triggers": triggers,
        "recommended_tier": tier,
        "recommended_action": (
            f"Escalate to {tier} per the {brand()} escalation matrix and share the ticket ID with the customer."
            if level == "high" else "Continue resolving at Tier 1 and monitor frustration."
        ),
        "alert_triggered": level == "high",
        "note": "fallback used",
    })
    return result
