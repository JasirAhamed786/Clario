"""
coaching_agent.py

Coaching & Response Suggestion Agent (Groq), grounded in the ShopNest KB + COMPANY_PROFILE

Generates live coaching tips and suggested responses for the support agent.
"""

from __future__ import annotations

import re
from functools import lru_cache
from typing import Any

from app.core.config import settings
from app.core.domain import INJECTION_GUARD, INTENT_POLICY_SECTIONS, brand, policy_brief, scope_line, wrap_untrusted
from app.utils.llm_client import llm
from app.utils.text import best_excerpt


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
    r"\{[^{}\n]{0,40}\}|\[(?:customer(?:'s)?\s*)?name\]|\[customer\]|<\s*name\s*>"
    r"|%[A-Z][A-Z_]{2,30}%",  # %CUSTOMER_NAME% style (seen in a live Simulator reply)
    re.IGNORECASE,
)


def _strip_placeholders(text: str) -> str:
    """Remove template placeholders ({name}, [Customer Name], SN-XXXXXXX)
    copied from KB snippets so the reply is safe to paste as-is."""
    if not text:
        return text
    text = _PLACEHOLDER_RE.sub("", text)
    text = re.sub(r"\bSN-(?:X{3,}|[*#?]{2,})", "your order", text)
    text = re.sub(r"\s*\(?\bTKT-(?:X{3,}|[*#?]{2,})\)?", "", text)
    text = re.sub(r"^(Hi|Hello|Hey|Dear)\s*,", r"\1,", text, flags=re.IGNORECASE)
    text = re.sub(r"[ \t]{2,}", " ", text)
    text = re.sub(r"\s+([,.!?])", r"\1", text)
    text = re.sub(r",([.!?])", r"\1", text)  # "inconvenience, %NAME%." -> "inconvenience."
    return text.strip()


@lru_cache(maxsize=32)
def build_system_prompt(intent: str | None = None) -> str:
    """System prompt with only the policy sections the intent needs (full profile when None)."""
    return f"""You are a live coaching copilot for a Tier 1 chat agent at {brand()} e-commerce customer support.
{scope_line()}

{brand().upper()} POLICY PROFILE (authoritative):
{policy_brief(intent)}

Draft the agent's best next reply to the customer's latest message and coach the agent.

Rules:
- Ground every policy statement in the profile or the KB excerpts; never invent numbers, timelines, fees or
  eligibility. If a fact is missing, word the reply without it, tell the agent to verify, and set knowledge_gap
  to the missing {brand()} policy topic (else ""). If an excerpt contradicts the profile, the profile wins.
- The agent is Tier 1: goodwill credit or coupon up to ₹200 only, and only when warranted (repeat contact,
  missed SLA, damaged/wrong item), at most once per conversation. Larger amounts: say it goes to Tier 2/supervisor.
- Follow the tone guidelines. Answer in context; never re-ask for details already given; stay consistent.
- Ready to send: the customer's real name only if it appears in the chat; no placeholders ({{name}},
  [Customer Name], SN-XXXXXXX); ask for the order ID if unknown. Never invent ticket, tracking or reference
  IDs or dates: reuse one from the chat or say a ticket will be raised.
- Quote refund timelines for the session's payment method.
- Reply in English; light Tamil ok, never Hindi.
- out_of_scope: a friendly redirect to {brand()} orders and shopping help.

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
    # Top chunks, each trimmed to the window that best matches this message
    # (keeps the relevant timeline/limit instead of the chunk's first N chars).
    kb_lines = []
    focus = f"{customer_message} {intent.replace('_', ' ')}"
    for r in recommended_kb[:settings.COACHING_KB_CHUNKS]:
        snippet = best_excerpt(r.get("chunk_text", ""), focus, settings.COACHING_KB_CHARS)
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
        f"[{str(m.get('role', 'unknown')).upper()}]: {m.get('content', '')}" for m in history[-settings.COACHING_HISTORY_MESSAGES:]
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
{wrap_untrusted(kb_text)}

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

    if not llm.available():
        print("[coaching_agent] WARNING: no LLM key set. Returning fallback.")
        return _fallback(result, intent, sentiment)

    try:
        gres = llm.generate_json(
            agent="coaching",
            system_prompt=build_system_prompt(intent if intent in INTENT_POLICY_SECTIONS else None),
            user_prompt=user_prompt,
            temperature=0.3,
            max_tokens=settings.MAX_TOKENS_COACHING,
            # High-risk turns (legal threats, chargebacks, repeat contacts) get more reasoning.
            reasoning_effort=(settings.REASONING_EFFORT_COACHING_HIGH_RISK if risk_level == "high"
                              else settings.REASONING_EFFORT_COACHING),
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
