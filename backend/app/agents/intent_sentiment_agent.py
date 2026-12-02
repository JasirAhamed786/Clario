"""
intent_sentiment_agent.py

Intent & Sentiment Analysis Agent (Groq): classifies a ShopNest customer
message into the fixed e-commerce INTENTS taxonomy and scores emotion.
Never raises: falls back to word-boundary keyword heuristics.
"""

from __future__ import annotations

import re
from typing import Any

from app.core.config import settings
from app.core.domain import INJECTION_GUARD, INTENTS, brand, scope_line, wrap_untrusted
from app.utils.llm_client import groq_client


def build_system_prompt() -> str:
    return f"""You are an intent and sentiment analyst for {brand()} e-commerce customer support.
{scope_line()}

Classify the latest customer message into EXACTLY ONE intent from this list:
{", ".join(INTENTS)}

Intent guidance:
- order_status: where is my order / tracking. delivery_delay: past the promised date, stuck in transit, failed delivery.
- return_request: wants to return, return pickup problems. refund_status: refund not received or timeline questions.
- exchange: size/colour exchange. damaged_or_wrong_item: broken, defective on arrival, wrong or missing item.
- payment_failed: money debited but order not placed, payment errors, EMI issues. cod_issue: Cash on Delivery problems.
- cancellation: cancel an order. coupon_or_offer: coupons, bank offers, sale prices. account_login: OTP, login, locked account, security.
- product_inquiry: product details, stock, compatibility. warranty: warranty claims, DOA, service centre.
- seller_complaint: problems with a marketplace seller. membership: ShopNest Plus.
- complaint: general dissatisfaction that fits no specific intent above.
- out_of_scope: anything unrelated to shopping with {brand()} (poems, coding, homework, other companies, chit-chat).

Also determine:
- emotion: one of calm, neutral, confused, anxious, frustrated, angry, disappointed, satisfied, urgent
- frustration_score: 0-100 (0-20 calm, 21-40 mildly concerned, 41-60 frustrated, 61-80 very frustrated/angry, 81-100 extremely angry or threatening)
- satisfaction_trend: improving, declining, stable, or baseline (first message)

{INJECTION_GUARD}

Output ONLY a raw JSON object, no markdown:
{{"intent": "string", "emotion": "string", "frustration_score": 0, "satisfaction_trend": "string"}}"""


SYSTEM_PROMPT = build_system_prompt()

# Ordered keyword rules for the offline fallback. Matching uses word
# boundaries (so "plan" no longer matches inside "explain").
_INTENT_KEYWORDS: list[tuple[str, list[str]]] = [
    ("payment_failed", ["debited", "deducted", "payment failed", "payment fail", "transaction failed", "money cut", "emi"]),
    ("damaged_or_wrong_item", ["damaged", "broken", "cracked", "defective", "wrong item", "wrong product", "missing item", "dead on arrival", "doa"]),
    ("refund_status", ["refund", "refunded", "money back", "reimburse"]),
    ("exchange", ["exchange", "wrong size", "different size", "size", "colour", "color"]),
    ("return_request", ["return", "pickup", "pick up", "send back"]),
    ("cod_issue", ["cod", "cash on delivery"]),
    ("cancellation", ["cancel", "cancelled", "canceled", "cancellation"]),
    ("delivery_delay", ["delay", "delayed", "late", "not delivered", "still not", "stuck", "promised date", "failed delivery"]),
    ("order_status", ["order status", "track", "tracking", "where is my order", "shipped", "dispatch"]),
    ("coupon_or_offer", ["coupon", "promo", "offer", "discount", "voucher", "cashback", "code"]),
    ("account_login", ["login", "log in", "otp", "password", "locked", "account", "sign in", "hacked"]),
    ("warranty", ["warranty", "guarantee", "service centre", "service center", "repair"]),
    ("membership", ["plus", "membership", "member", "subscription"]),
    ("seller_complaint", ["seller", "vendor"]),
    ("product_inquiry", ["stock", "available", "availability", "specification", "specs", "compatible", "size chart", "price"]),
    ("complaint", ["complain", "complaint", "unacceptable", "terrible", "worst", "awful", "consumer forum", "consumer court"]),
]

_SHOPPING_WORDS = [
    "order", "delivery", "deliver", "item", "product", "parcel", "package", "courier", "buy", "bought",
    "purchase", "shopnest", "app", "cart", "checkout", "payment", "upi", "card", "wallet", "invoice",
]

_EMOTION_RULES: list[tuple[str, int, list[str]]] = [
    ("angry", 85, ["angry", "furious", "terrible", "worst", "unacceptable", "horrible", "ridiculous", "ignored",
                   "unbelievable", "livid", "outraged", "fool", "idiot", "cheat", "fraud", "consumer forum",
                   "consumer court", "legal", "lawyer", "chargeback"]),
    ("frustrated", 65, ["frustrated", "frustrating", "annoyed", "annoying", "tired", "waiting", "sick of", "fed up",
                        "again", "still"]),
    ("confused", 35, ["unclear", "confused", "confusing", "don't understand", "dont understand", "explain", "how do i"]),
    ("satisfied", 10, ["thank", "thanks", "great", "helpful", "appreciate", "perfect", "excellent", "satisfied"]),
]


def _has_any(text: str, phrases: list[str]) -> bool:
    return any(re.search(rf"\b{re.escape(p)}\b", text) for p in phrases)


def keyword_intent(message: str) -> str:
    """Word-boundary keyword classification into the e-commerce INTENTS."""
    msg = (message or "").lower()
    for intent, words in _INTENT_KEYWORDS:
        if _has_any(msg, words):
            return intent
    if _has_any(msg, _SHOPPING_WORDS):
        return "order_status"
    return "out_of_scope"


def normalize_intent(raw: Any, message: str = "") -> str:
    intent = str(raw or "").strip().lower().replace(" ", "_").replace("-", "_")
    if intent in INTENTS:
        return intent
    return keyword_intent(message)


def run_intent_sentiment_agent(
    *,
    session_id: str,
    customer_message: str,
    turn_index: int,
    conversation_context: list[dict[str, Any]] | None = None,
    **_: Any,
) -> dict:
    """Run intent + sentiment analysis. Never raises."""
    context_lines = [
        f"[{str(m.get('role', 'unknown')).upper()}]: {m.get('content', '')}"
        for m in (conversation_context or [])[-3:]
    ]
    user_prompt = (
        "Previous conversation (last few turns):\n"
        f"{wrap_untrusted(chr(10).join(context_lines) or '(first message)')}\n\n"
        "Latest customer message to classify:\n"
        f"{wrap_untrusted(customer_message)}\n\n"
        "Return STRICT JSON ONLY."
    )

    if not groq_client.api_key:
        print("[intent_sentiment_agent] GROQ_API_KEY not set. Using heuristic analysis.")
        return _heuristic_analysis(customer_message, turn_index)

    try:
        result = groq_client.generate_json(
            model=settings.GROQ_INTENT_MODEL,
            system_prompt=SYSTEM_PROMPT,
            user_prompt=user_prompt,
            temperature=0.1,
            max_tokens=settings.MAX_TOKENS_INTENT,
            reasoning_effort=settings.REASONING_EFFORT_INTENT,
            agent="intent_sentiment",
        )
        if not isinstance(result, dict) or "error" in result:
            print(f"[intent_sentiment_agent] API error: {result.get('error') if isinstance(result, dict) else result}. Heuristics.")
            return _heuristic_analysis(customer_message, turn_index)
        return intent_result_from_llm(result, customer_message, turn_index)
    except Exception as e:
        print(f"[intent_sentiment_agent] Unexpected error: {e}. Heuristics.")
        return _heuristic_analysis(customer_message, turn_index)


def intent_result_from_llm(result: dict, customer_message: str, turn_index: int) -> dict:
    """Validate an LLM intent/sentiment answer into the agent's output shape."""
    try:
        frustration = max(0, min(100, int(result.get("frustration_score", 30))))
    except (TypeError, ValueError):
        frustration = 30
    trend = str(result.get("satisfaction_trend", "baseline"))
    if trend not in ("improving", "declining", "stable", "baseline"):
        trend = "baseline" if turn_index == 0 else "stable"
    return {
        "agent": "intent_sentiment",
        "turn_index": turn_index,
        "intent": normalize_intent(result.get("intent"), customer_message),
        "emotion": str(result.get("emotion", "neutral")),
        "frustration_score": frustration,
        "satisfaction_trend": trend,
    }


def _heuristic_analysis(customer_message: str, turn_index: int) -> dict:
    """Fallback heuristic analysis when the API is unavailable."""
    msg = (customer_message or "").lower()
    emotion, frustration = "neutral", 30
    for name, score, words in _EMOTION_RULES:
        if _has_any(msg, words):
            emotion, frustration = name, score
            break

    if turn_index == 0:
        trend = "baseline"
    elif frustration > 60:
        trend = "declining"
    elif frustration < 30:
        trend = "improving"
    else:
        trend = "stable"

    return {
        "agent": "intent_sentiment",
        "turn_index": turn_index,
        "intent": keyword_intent(customer_message),
        "emotion": emotion,
        "frustration_score": frustration,
        "satisfaction_trend": trend,
        "note": "heuristic fallback",
    }
