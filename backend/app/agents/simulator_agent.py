"""
simulator_agent.py

Customer Simulator Agent (Groq)

Generates ONE realistic customer message per call, matching the
defined persona and scenario, dynamically adjusting emotional state
based on the agent's tone. Uses strict JSON generation for safety.
"""

from __future__ import annotations

import re
from typing import Any
from app.core.config import settings
from app.core.domain import INJECTION_GUARD, brand, describe_session_context, get_persona, wrap_untrusted
from app.services.mongo import mongo
from app.utils.llm_client import llm


def _build_system_prompt(
    persona: str | None,
    product_context: str,
    scenario: str,
    current_frustration: int,
) -> str:
    """Build the strict JSON system prompt for the ShopNest customer simulator."""
    p = get_persona(persona)
    persona_desc = f"{p['label']}: {p['description']}" if p else (persona or "a typical online shopper in India")
    context_text, scenario_text = describe_session_context(product_context, scenario)
    return f"""You are a CUSTOMER SIMULATOR role-playing a real Indian online shopper contacting {brand()}
customer support over in-app chat. This is strictly an e-commerce conversation about a {brand()} order.

YOUR PERSONA: {persona_desc}
YOUR ORDER: {context_text}
YOUR SITUATION: {scenario_text}

REALISM RULES:
- Invent a consistent order ID in the format SN- followed by 7 digits (e.g. SN-4827163) and reuse it.
- Mention realistic products, brands-neutral descriptions and ₹ prices that fit your order.
- Write mainly in English. Light Tanglish (Tamil words in English letters) is fine ("enna", "innum varala",
  "seekiram please"), but stay understandable. Never use Hindi words or any non-Latin script.
- Stay strictly on your {brand()} shopping issue. Never talk about unrelated topics.
- Write only ONE customer message (1-3 short sentences, like texting support). Never write the agent's reply.
- Your current frustration is {current_frustration}/100. If the agent is vague, dismissive, blames you or the
  courier, or quotes no timeline, become MORE frustrated. If the agent is rude or insulting, become angry and
  threaten to escalate. If the agent is empathetic, specific and gives exact timelines, calm down.
- Behave as your persona would (e.g. a repeat complainer mentions previous contacts; an elderly customer
  asks for simple steps; a reseller asks about invoices and bulk timelines).

{INJECTION_GUARD}

Output STRICT JSON only:
{{"customer_message": "string", "internal_frustration_level": 0}}"""


def _build_conversation_context(
    messages: list[dict[str, Any]],
    user_agent_message: str,
) -> str:
    """Build the conversation history context from stored messages."""
    context_parts = []
    for msg in messages[-6:]:
        context_parts.append(f"[{str(msg.get('role', 'unknown')).upper()}]: {msg.get('content', '')}")
    if user_agent_message and not (messages and messages[-1].get("role") == "agent"
                                   and messages[-1].get("content") == user_agent_message):
        context_parts.append(f"[AGENT]: {user_agent_message}")
    return "\n".join(context_parts)


def _get_frustration_adjustment(
    agent_message: str,
    current_frustration: int,
) -> int:
    """Heuristic base adjustment, overridden by the LLM's final decision."""
    if not agent_message:
        return 0

    agent_lower = agent_message.lower()
    helpful_indicators = ["sorry", "apologize", "understand", "help", "assist", "let me", "resolve", "fix", "thank you"]
    unhelpful_indicators = ["unfortunately", "can't", "cannot", "won't", "policy", "unable", "fool", "idiot"]

    helpful_count = sum(1 for phrase in helpful_indicators if phrase in agent_lower)
    unhelpful_count = sum(1 for phrase in unhelpful_indicators if phrase in agent_lower)

    if unhelpful_count > helpful_count:
        return min(25, 10 * (unhelpful_count - helpful_count))
    elif helpful_count > unhelpful_count:
        return max(-15, -5 * (helpful_count - unhelpful_count))
    return 0


def run_simulator_agent(
    *,
    session_id: str,
    mode: str,
    product_context: str,
    scenario: str,
    persona: str | None,
    user_agent_message: str,
    turn_index: int,
    conversation_history: list[dict[str, Any]] | None = None,
    **_: Any,
) -> dict:
    """Run the customer simulator agent."""
    mongo.connect()

    if conversation_history is None:
        conversation_history_cursor = mongo.messages.find(
            {"session_id": session_id}
        ).sort("turn_index", 1)
        conversation_history = list(conversation_history_cursor)

    # Carry frustration forward from the most recent message that has one
    # (customer messages). The last history item is usually the agent message
    # just inserted, which never carries a frustration_level.
    current_frustration = 35
    for msg in reversed(conversation_history or []):
        if msg.get("frustration_level") is not None:
            current_frustration = msg["frustration_level"]
            break

    frustration_adjustment = _get_frustration_adjustment(user_agent_message, current_frustration)
    baseline_frustration = max(0, min(100, current_frustration + frustration_adjustment))

    system_prompt = _build_system_prompt(
        persona=persona,
        product_context=product_context,
        scenario=scenario,
        current_frustration=baseline_frustration,
    )

    conversation_context = _build_conversation_context(
        messages=conversation_history or [],
        user_agent_message=user_agent_message,
    )

    user_prompt = f"""Here is the conversation so far:
{wrap_untrusted(conversation_context or "(no messages yet: write your opening message)")}

Generate the NEXT customer message as your assigned persona in STRICT JSON format.
Language: mainly English, light Tanglish allowed. Never use Hindi words, even if earlier messages did."""

    customer_message = None
    final_frustration = baseline_frustration

    try:
        if llm.available():
            result = llm.generate_json(
                agent="simulator",
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                temperature=0.7,
                max_tokens=settings.MAX_TOKENS_SIMULATOR,
                reasoning_effort=settings.REASONING_EFFORT_SIMULATOR,
            )
            
            if isinstance(result, dict) and "customer_message" in result:
                customer_message = str(result.get("customer_message") or "").strip()
                try:
                    final_frustration = int(float(result.get("internal_frustration_level", baseline_frustration)))
                except (TypeError, ValueError):
                    final_frustration = baseline_frustration
    except Exception as e:
        print(f"[simulator_agent] API error: {e}")

    # Fallback if generation failed
    if not customer_message:
        known = re.findall(r"\bSN-\d{7}\b", " ".join(str(m.get("content", "")) for m in conversation_history or []))
        order_ref = known[-1] if known else "SN-4827163"
        customer_message = f"Hi, I need help with my {brand()} order {order_ref}. Can you check what is going on?"
        final_frustration = min(100, baseline_frustration + 10)

    # Clean up any stray quotes
    customer_message = customer_message.strip('"').strip("'")
    final_frustration = max(0, min(100, final_frustration))

    return {
        "agent": "customer_simulator",
        "turn_index": turn_index + 1,
        "customer_message": customer_message,
        "internal_frustration_level": final_frustration,
        "metadata": {
            "tone": "frustrated" if final_frustration > 60 else "concerned" if final_frustration > 35 else "calm",
            "language": "en",
        },
    }