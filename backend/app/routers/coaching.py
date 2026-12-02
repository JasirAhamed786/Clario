"""coaching.py: read-only coaching feed for a session, built from persisted turns."""

from __future__ import annotations

from fastapi import APIRouter

from app.services.mongo import mongo

router = APIRouter(tags=["coaching"])


@router.get("/coaching/feed/{session_id}")
def get_coaching_feed(session_id: str):
    """Coaching suggestions persisted on this session's customer messages, newest first."""
    mongo.connect()
    docs = mongo.messages.find(
        {"session_id": session_id, "role": "customer", "coaching_result": {"$exists": True, "$ne": None}},
        {"turn_index": 1, "content": 1, "intent_sentiment_result.intent": 1, "coaching_result": 1},
    ).sort("turn_index", -1)
    return {
        "session_id": session_id,
        "items": [
            {
                "turn_index": d.get("turn_index", 0),
                "customer_message": d.get("content", ""),
                "intent": (d.get("intent_sentiment_result") or {}).get("intent"),
                "coaching": d.get("coaching_result"),
            }
            for d in docs
        ],
    }
