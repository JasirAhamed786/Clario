"""
coaching_agent.py

Coaching & Response Suggestion Agent (Groq), grounded in the ShopNest KB + COMPANY_PROFILE

Generates live coaching tips and suggested responses for the support agent.
"""

from __future__ import annotations

import re
from typing import Any

from app.core.config import settings
from app.core.domain import INJECTION_GUARD, brand, policy_brief, scope_line, wrap_untrusted
from app.utils.llm_client import groq_client


def _strip_markdown(text: str) -> str:
    """Defensive safety net: strip common markdown syntax in case the model
    ignores the plain-text instruction. suggested_response is meant to be
    pasted directly into a live chat box, so stray **/_/# characters would
    show up literally to the customer."""
    if not text:
        return text
    text = re.sub(r"\*\*(.*?)\*\*", r"\1", text)   # **bold**
    text = re.sub(r"(?<!\w)_(.*?)_(?!\w)", r"\1", text)  # _italics_
    text = re.sub(r"^\s{0,3}#{1,6}\s+", "", text, flags=re.MULTILINE)  # headers
    text = re.sub(r"^\s*[-*]\s+", "", text, flags=re.MULTILINE)  # bullet markers
    text = re.sub(r"^\s*\d+\.\s+", "", text, flags=re.MULTILINE)  # numbered list markers
    return text.strip()


_PLACEHOLDER_RE = re.compile(
    r"\{[^{}\n]{0,40}\}|\[(?:customer(?:'s)?\s*)?name\]|\[customer\]|<\s*name\s*>",
    re.IGNORECASE,
)


def _strip_placeholders(text: str) -> str:
    """Remove template placeholders ({name}, [Customer Name], SN-XXXXXXX)
    copied from KB snippets so the reply is safe to paste as-is."""
    if not text:
        return text
    text = _PLACEHOLDER_RE.sub("", text)
    text = re.sub(r"\bSN-X{3,}\b", "your order", text)
    text = re.sub(r"\s*\(?\bTKT-X{3,}\b\)?", "", text)
    text = re.sub(r"^(Hi|Hello|Hey|Dear)\s*,", r"\1,", text, flags=re.IGNORECASE)
    text = re.sub(r"[ \t]{2,}", " ", text)
    text = re.sub(r"\s+([,.!?])", r"\1", text)
    return text.strip()


def build_system_prompt() -> str:
    return f"""You are a live coaching copilot for a Tier 1 chat agent at {brand()} e-commerce customer support.
{scope_line()}

{brand().upper()} POLICY PROFILE (authoritative):
{policy_brief()}

Your job: given the customer's message, intent, emotion, frustration, the session context and retrieved
{brand()} knowledge-base excerpts, draft the best next reply for the agent and coach them.

Grounding rules:
- Ground every policy statement in the KB excerpts or the policy profile above. NEVER invent numbers,
  timelines, amounts, fees or eligibility rules that are not there.
- If the needed fact is missing, tell the agent to verify it internally, phrase the reply without the number,
  and set knowledge_gap to a short description of the missing {brand()} policy topic (else empty string).
- The agent is Tier 1: they may offer goodwill wallet credit or a coupon of at most ₹200. Anything larger
  must go to Tier 2 (up to ₹1,000) or a supervisor; say so instead of offering it.
- Follow the tone guidelines: warm, apologetic where appropriate, never blame the courier or the customer,
  use the customer's name if known, give exact policy timelines, never over-promise.
- If a KB excerpt seems to contradict the POLICY PROFILE, the POLICY PROFILE wins. In particular, damaged,
  defective or wrong items reported within 48 hours are eligible for a free replacement OR a full refund.
- Read the recent conversation: answer the customer's latest message in context, never ask again for
  details they already gave (order ID, delivery date, photos), and keep facts consistent with earlier turns.
- The reply must be ready to send: use the customer's real name only if it appears in the conversation,
  otherwise greet without a name. Never output template placeholders such as {{name}}, [Customer Name] or
  SN-XXXXXXX; if the order ID is unknown, ask for it.
- Never invent ticket IDs, reference numbers, tracking numbers or dates. Reuse an ID only if it already
  appears in the conversation; otherwise say a ticket will be raised and its ID shared.
- Offer goodwill credit only when it is warranted (repeat contact, a missed SLA, a damaged/wrong item) and at
  most once per conversation; do not repeat the offer every turn.
- Use the payment method from the session context when quoting refund timelines.
- For out_of_scope messages, suggest a polite, friendly redirect back to {brand()} orders and shopping help.

{INJECTION_GUARD}

Output STRICT JSON only (no markdown, no prose around it):
{{
  "suggested_response": "plain-text reply the agent can paste into chat (no markdown, no bullet syntax)",
  "tone_feedback": "one short sentence on the tone and why it fits",
  "communication_tips": ["tip 1", "tip 2", "tip 3"],
  "policy_references": ["short policy fact used, e.g. UPI refunds take 1–3 business days"],
  "knowledge_gap": "",
  "confidence": 0.0
}}"""


COACHING_SYSTEM_PROMPT = build_system_prompt()


def run_coaching_agent(
    *,
    session_id: str,
    intent: str,
    sentiment: str,
    frustration_score: int | None = None,
    recommended_kb: list[dict[str, Any]] | None = None,
    customer_message: str,
    turn_index: int,
    product_context: str = "",
    scenario: str = "",
    conversation_history: list[dict[str, Any]] | None = None,
    risk_level: str | None = None,
    **_: Any,
) -> dict:
    """Generate a coaching suggestion using Groq. Never raises."""
    recommended_kb = recommended_kb or []

    # Build a compact representation of the recommended knowledge (if any).
    kb_lines = []
    for r in recommended_kb[:3]:
        snippet = r.get("chunk_text", "")[:1800]
        src = r.get("source_document", "unknown")
        if snippet:
            kb_lines.append(f"- ({src}) {snippet}")
    kb_text = "\n".join(kb_lines) if kb_lines else "(no relevant knowledge found)"

    fr_score_text = (
        f"{frustration_score}/100" if frustration_score is not None else "unknown"
    )

    # Recent turns (excluding the message being analysed) for context.
    history = [m for m in (conversation_history or []) if m.get("content")]
    if history and history[-1].get("role") == "customer" and history[-1].get("content") == customer_message:
        history = history[:-1]
    history_text = "\n".join(
        f"[{str(m.get('role', 'unknown')).upper()}]: {m.get('content', '')}" for m in history[-8:]
    ) or "(start of conversation)"

    user_prompt = f"""Session context: {product_context or "(not set)"}
Scenario: {scenario or "(not set)"}

Recent conversation:
{wrap_untrusted(history_text)}

Latest customer message (reply to this):
{wrap_untrusted(customer_message)}

Detected intent: {intent}
Detected sentiment/emotion: {sentiment}
Frustration score: {fr_score_text}

Retrieved {brand()} knowledge-base excerpts:
{kb_text}

Generate a coaching suggestion. Output STRICT JSON ONLY."""

    result = {
        "agent": "coaching",
        "turn_index": turn_index,
        "intent": intent,
        "suggested_response": "",
        "tone_feedback": "",
        "communication_tips": [],
        "coaching_tips": [],
        "confidence": 0.0,
        "policy_references": [],
        "knowledge_gap": "",
    }

    if not groq_client.api_key:
        print("[coaching_agent] WARNING: GROQ_API_KEY not set. Returning fallback.")
        return _fallback(result, intent, sentiment)

    try:
        gres = groq_client.generate_json(
            model=settings.GROQ_COACHING_MODEL,
            system_prompt=COACHING_SYSTEM_PROMPT,
            user_prompt=user_prompt,
            temperature=0.3,
            max_tokens=settings.MAX_TOKENS_COACHING,
            # High-risk turns (legal threats, chargebacks, repeat contacts) get more reasoning.
            reasoning_effort=(settings.REASONING_EFFORT_COACHING_HIGH_RISK if risk_level == "high"
                              else settings.REASONING_EFFORT_COACHING),
            agent="coaching",
        )

        if isinstance(gres, dict) and "error" in gres:
            print(f"[coaching_agent] API returned error: {gres.get('error')}. Using fallback.")
            return _fallback(result, intent, sentiment)

        suggested_response = str(gres.get("suggested_response", "")).strip()
        if not suggested_response:
            print("[coaching_agent] Empty suggested_response from LLM. Using fallback.")
            return _fallback(result, intent, sentiment)

        result["suggested_response"] = _strip_placeholders(_strip_markdown(suggested_response))
        result["tone_feedback"] = str(gres.get("tone_feedback", "")).strip()

        raw_tips = gres.get("communication_tips", [])
        if isinstance(raw_tips, list):
            result["communication_tips"] = [
                str(t).strip() for t in raw_tips[:3] if str(t).strip()
            ]
        elif isinstance(raw_tips, str) and raw_tips.strip():
            result["communication_tips"] = [raw_tips.strip()]

        refs = gres.get("policy_references", [])
        result["policy_references"] = [str(r).strip() for r in refs[:4] if str(r).strip()] if isinstance(refs, list) else []
        result["knowledge_gap"] = str(gres.get("knowledge_gap", "") or "").strip()

        # Keep the frontend alias in sync.
        result["coaching_tips"] = result["communication_tips"]

        try:
            raw_conf = float(gres.get("confidence", 0.0))
            result["confidence"] = max(0.0, min(1.0, raw_conf))
        except (TypeError, ValueError):
            result["confidence"] = 0.0

        return result

    except Exception as e:
        print(f"[coaching_agent] Unexpected error: {type(e).__name__}: {e}. Using fallback.")
        return _fallback(result, intent, sentiment)


def _fallback(
    result: dict,
    intent: str,
    sentiment: str,
) -> dict:
    """A safe, non-crashing result ONLY used on real API errors."""
    if intent == "out_of_scope":
        result["suggested_response"] = (
            f"I'm here to help with anything related to your {brand()} orders, deliveries, returns, refunds "
            "or payments. Is there an order I can check for you today?"
        )
    else:
        topic = intent.replace("_", " ")
        result["suggested_response"] = (
            f"I'm sorry for the trouble with your {topic}. Could you share your order ID (it starts with SN-) "
            "so I can check the details and give you the exact next steps?"
        )
    result["tone_feedback"] = "Empathetic and reassuring; asks for the order ID before quoting any policy."
    result["communication_tips"] = [
        "Acknowledge the issue and apologise sincerely without blaming the courier.",
        "Confirm the SN- order ID before quoting any timeline.",
        f"Check the {brand()} knowledge base for the exact policy before promising anything.",
    ]
    result["coaching_tips"] = result["communication_tips"]
    result["confidence"] = 0.3
    result["note"] = f"fallback used (sentiment={sentiment}): API errored"
    return result
