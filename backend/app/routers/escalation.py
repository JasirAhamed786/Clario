"""escalation.py: escalation alerts across sessions, built from persisted turns."""

from __future__ import annotations

from fastapi import APIRouter

from app.services.mongo import mongo

router = APIRouter(tags=["escalation"])


@router.get("/escalation/alerts")
def get_escalation_alerts(min_level: str = "medium", limit: int = 50):
    """Medium/high escalation results on customer messages, newest first."""
    mongo.connect()
    levels = ["high"] if min_level == "high" else ["medium", "high"]
    docs = mongo.messages.find(
        {"role": "customer", "escalation_result.risk_level": {"$in": levels}},
        # Only the fields used below (skips the large knowledge/coaching results).
        {"session_id": 1, "turn_index": 1, "content": 1, "escalation_result": 1},
    ).sort("created_at", -1).limit(max(1, min(limit, 200)))
    alerts = []
    for d in docs:
        e = d.get("escalation_result") or {}
        risk = e.get("escalation_risk", 0)
        alerts.append({
            "session_id": d.get("session_id"),
            "turn_index": d.get("turn_index", 0),
            "risk": e.get("risk_level", "low"),
            "score": risk,
            "reasons": e.get("reasoning", []),
            "recommended_action": e.get("recommended_action"),
            "recommended_tier": e.get("recommended_tier"),
            "customer_message": d.get("content", ""),
        })
    return {"alerts": alerts}
