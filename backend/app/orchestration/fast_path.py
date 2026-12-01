"""
fast_path.py

Rule-based fast path for trivial customer messages (acknowledgements,
greetings, thanks, goodbyes, emoji). These skip every LLM call: the previous
turn's intent, knowledge and escalation are reused (with the escalation
keyword floor re-applied) and a templated coaching reply is returned. Results
keep the exact shapes of the LLM agents plus source="rule".

A message takes the fast path ONLY if all of these hold:
- it consists entirely of known trivial phrases / emoji (<= 8 words),
- it has no digits, order IDs, or domain / complaint / escalation keywords,
- the previous agent message was not a question (no "?", not phrased as a
  yes/no or choice question). When the agent's message is unknown (Manual
  mode stores only customer messages), "ok"/"yes"-style replies mid-
  conversation run the full pipeline because they may answer a question,
- the previous turn's escalation risk was not medium or high.
"""

from __future__ import annotations

import re
from typing import Any

from app.agents.escalation_agent import _level as risk_level_for, keyword_triggers
from app.agents.intent_sentiment_agent import _EMOTION_RULES, _INTENT_KEYWORDS, _SHOPPING_WORDS, _has_any
from app.core.domain import brand

_PHRASES: dict[str, list[str]] = {
    "thanks": [
        "thank you so much", "thank you very much", "thanks a lot", "thanks so much", "many thanks",
        "thank you", "thankyou", "thanks", "thanx", "thx", "ty", "tysm", "appreciate it",
        "much appreciated", "shukriya", "dhanyavad", "dhanyawad",
    ],
    "goodbye": ["bye bye", "goodbye", "bye", "see you", "take care", "have a nice day", "have a good day"],
    "greeting": [
        "good morning", "good afternoon", "good evening", "hello there", "hi there", "hello", "hey",
        "hiii", "hii", "hi", "namaste", "greetings",
    ],
    "affirm": ["yes please", "yes", "yeah", "yep", "yup", "sure", "haan", "han", "ji"],
    "ack": [
        "sounds good", "no problem", "no worries", "got it", "all right", "theek hai", "thik hai",
        "ok", "okay", "okk", "okie", "k", "kk", "alright", "fine", "noted", "understood", "cool",
        "great", "perfect", "accha", "achha", "acha", "hmm", "hmmm",
    ],
}
# Most specific category wins when a message mixes them ("ok thanks" -> thanks).
_PRECEDENCE = ["thanks", "goodbye", "greeting", "affirm", "ack", "emoji"]
# Replies that can answer a question: need a known, non-question agent message.
_ANSWER_LIKE = {"affirm", "ack", "emoji"}

_PHRASE_INDEX: list[tuple[list[str], str]] = sorted(
    ((p.split(), cat) for cat, phrases in _PHRASES.items() for p in phrases),
    key=lambda x: -len(x[0]),
)

_MAX_WORDS = 8
_ORDER_ID_RE = re.compile(r"\b(sn|tkt)-?\w*", re.IGNORECASE)
_QUESTION_START_RE = re.compile(
    r"^(can|could|would|will|do|does|did|is|are|was|were|shall|should|may|have|has|"
    r"which|what|when|where|who|whom|how|why|whether)\b"
)
_QUESTION_PHRASES = (
    "would you like", "do you want", "would you prefer", "shall i", "should i", "let me know if",
    "let me know whether", "please confirm", "can you confirm", "could you confirm", "please let me know",
    "is that okay", "is that ok", " or ",
)
_DOMAIN_WORDS = [w for _, words in _INTENT_KEYWORDS for w in words] + _SHOPPING_WORDS + [
    w for name, _, words in _EMOTION_RULES if name in ("angry", "frustrated", "confused") for w in words
]


def _words(text: str) -> list[str]:
    return re.sub(r"[^a-z0-9\s]", " ", (text or "").lower()).split()


def match_trivial(message: str) -> str | None:
    """Return the trivial category of a message, or None if it says anything more."""
    raw = (message or "").strip()
    if not raw or any(ch.isdigit() for ch in raw) or _ORDER_ID_RE.search(raw):
        return None
    words = _words(raw)
    if not words:
        # Only emoji / punctuation (but not a lone "?", which asks something).
        return "emoji" if "?" not in raw else None
    if len(words) > _MAX_WORDS:
        return None
    lowered = " ".join(words)
    if _has_any(lowered, _DOMAIN_WORDS) or keyword_triggers(lowered):
        return None
    found: set[str] = set()
    i = 0
    while i < len(words):
        for phrase, cat in _PHRASE_INDEX:
            if words[i:i + len(phrase)] == phrase:
                found.add(cat)
                i += len(phrase)
                break
        else:
            return None  # a word that isn't a trivial phrase
    return next(c for c in _PRECEDENCE if c in found)


def is_question(agent_text: str) -> bool:
    text = (agent_text or "").strip().lower()
    if not text:
        return False
    if "?" in text:
        return True
    if any(p in f" {text} " for p in _QUESTION_PHRASES):
        return True
    sentences = [s.strip() for s in re.split(r"[.!\n]+", text) if s.strip()]
    return any(_QUESTION_START_RE.match(s) for s in sentences)


def _context(message: str, history: list[dict[str, Any]]) -> tuple[str | None, bool, dict | None]:
    """(previous agent message or None if unknown, any earlier customer message?, previous analysed customer doc)."""
    msgs = [m for m in (history or []) if m.get("content")]
    # Drop the message being analysed if it is already persisted (Manual / Replay).
    if msgs and msgs[-1].get("role") == "customer" and msgs[-1].get("content") == message:
        msgs = msgs[:-1]
    prev_agent = msgs[-1]["content"] if msgs and msgs[-1].get("role") == "agent" else None
    earlier_customer = any(m.get("role") == "customer" for m in msgs)
    prev_analysed = next(
        (m for m in reversed(msgs) if m.get("role") == "customer" and m.get("intent_sentiment_result")), None
    )
    return prev_agent, earlier_customer, prev_analysed


def classify_fast_path(message: str, history: list[dict[str, Any]] | None) -> str | None:
    """Return the trivial category if the message may skip the LLM pipeline, else None."""
    category = match_trivial(message)
    if not category:
        return None
    prev_agent, earlier_customer, prev = _context(message, history or [])
    if prev_agent is not None and is_question(prev_agent):
        return None
    if prev_agent is None and earlier_customer and category in _ANSWER_LIKE:
        return None  # agent's last message unknown: "ok"/"yes" may be answering a question
    prev_risk = ((prev or {}).get("escalation_result") or {}).get("risk_level")
    if prev_risk in ("medium", "high"):
        return None
    return category


_REPLIES = {
    "thanks": "You're very welcome! Is there anything else I can help you with on your {brand} order today?",
    "goodbye": "Thank you for contacting {brand}. Have a great day!",
    "greeting_first": "Hi! Thanks for reaching out to {brand}. How can I help you with your order today?",
    "greeting": "Hi again! How can I help you further with your order?",
    "default": "Thanks for confirming. Is there anything else I can help you with today?",
}


def build_fast_path_results(
    *, category: str, message: str, turn_index: int, history: list[dict[str, Any]] | None
) -> dict[str, dict[str, Any]]:
    """Agent results for a fast-path turn, in the same shapes as the LLM agents."""
    _, _, prev = _context(message, history or [])
    prev_is = (prev or {}).get("intent_sentiment_result") or {}
    prev_kb = (prev or {}).get("knowledge_result") or {}
    prev_esc = (prev or {}).get("escalation_result") or {}
    tag = {"source": "rule", "fast_path": category}

    intent = prev_is.get("intent") or "out_of_scope"
    prev_emotion = prev_is.get("emotion") or "neutral"
    if category in ("thanks", "goodbye"):
        emotion, trend = "satisfied", "improving"
    else:
        emotion = prev_emotion if prev_emotion in ("calm", "neutral", "satisfied") else "neutral"
        trend = "stable"
    try:
        frustration = int(prev_is.get("frustration_score", 20))
    except (TypeError, ValueError):
        frustration = 20
    if not prev_is:
        trend = "baseline"

    intent_sentiment = {
        "agent": "intent_sentiment", "turn_index": turn_index, "intent": intent, "emotion": emotion,
        "frustration_score": frustration, "satisfaction_trend": trend, **tag,
    }

    results = prev_kb.get("results") or []
    knowledge = {
        "agent": "knowledge_recommendation", "turn_index": turn_index, "results": results,
        "note": "reused from the previous turn (quick reply)" if results else "no new question: knowledge not searched",
        **tag,
    }

    risk = prev_esc.get("escalation_risk", 15)
    try:
        risk = int(risk)
    except (TypeError, ValueError):
        risk = 15
    triggers = []
    for score, name, _tier in keyword_triggers(message):  # keyword floor (normally none for trivial text)
        risk = max(risk, score)
        triggers.append(name)
    level = risk_level_for(risk)
    escalation = {
        "agent": "escalation_risk", "turn_index": turn_index, "escalation_risk": risk, "risk_level": level,
        "reasoning": ["Short acknowledgement; no new issue raised."], "triggers": triggers,
        "recommended_tier": prev_esc.get("recommended_tier") or "Tier 1",
        "recommended_action": "Continue at Tier 1 and confirm nothing else is needed.",
        "alert_triggered": level == "high", **tag,
    }

    if category == "greeting":
        key = "greeting" if prev else "greeting_first"
    else:
        key = category if category in _REPLIES else "default"
    tips = [
        "Keep it short and warm; the customer has not raised a new issue.",
        "Offer further help before closing the chat.",
        "Do not repeat policy details the customer already has.",
    ]
    coaching = {
        "agent": "coaching", "turn_index": turn_index, "intent": intent,
        "suggested_response": _REPLIES[key].format(brand=brand()),
        "tone_feedback": "Friendly and brief, matching a short customer message.",
        "communication_tips": tips, "coaching_tips": tips, "confidence": 0.6,
        "policy_references": [], "knowledge_gap": "", **tag,
    }
    return {"intent_sentiment": intent_sentiment, "knowledge": knowledge, "escalation": escalation, "coaching": coaching}
