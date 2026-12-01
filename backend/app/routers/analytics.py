"""
analytics.py

Cross-session performance analytics. Fallback (non-AI) summaries are excluded
from every report-derived metric so they never inject fake scores.
"""

from __future__ import annotations

from collections import Counter

from fastapi import APIRouter

from app.core.domain import INTENT_LABELS
from app.services.mongo import mongo

router = APIRouter(prefix="/api/analytics", tags=["analytics"])

# Older builds stored heuristic fallback reports without an is_fallback flag.
_LEGACY_FALLBACK_NOTE = "Generated via heuristic analysis due to API fallback."


def is_fallback_report(r: dict) -> bool:
    return bool(r.get("is_fallback")) or r.get("note") == _LEGACY_FALLBACK_NOTE


def compute_dashboard(reports: list[dict], intent_counts: list[dict], total_sessions: int, total_messages: int) -> dict:
    real = [r for r in reports if not is_fallback_report(r)]

    scores = [r["resolution_quality_score"] for r in real
              if isinstance(r.get("resolution_quality_score"), (int, float))]
    avg_score = round(sum(scores) / len(scores), 1) if scores else 0.0

    intent_distribution = [
        {"intent": INTENT_LABELS.get(str(i["_id"]), str(i["_id"]).replace("_", " ").title()),
         "key": str(i["_id"]), "count": i.get("count", 0)}
        for i in intent_counts if i.get("_id")
    ]

    frustration_trend = []
    for r in real[-10:]:
        journey = r.get("sentiment_journey") or []
        pts = [p.get("score") for p in journey if isinstance(p, dict) and isinstance(p.get("score"), (int, float))]
        res = r.get("resolution_quality_score")
        frustration_trend.append({
            "session_id": str(r.get("session_id", ""))[:8],
            "average_frustration": round(sum(pts) / len(pts)) if pts else None,
            "resolution_score": res if isinstance(res, (int, float)) else None,
        })

    triggers: Counter[str] = Counter()
    gaps: Counter[str] = Counter()
    for r in real:
        for t in r.get("escalation_triggers") or []:
            if isinstance(t, str) and t.strip():
                triggers[t.strip()] += 1
        for g in r.get("knowledge_gaps") or []:
            if isinstance(g, str) and g.strip():
                gaps[g.strip()] += 1

    return {
        "summary": {
            "total_sessions": total_sessions,
            "completed_reports": len(real),
            "fallback_reports_excluded": len(reports) - len(real),
            "total_messages": total_messages,
            "avg_resolution_score": avg_score,
        },
        "intent_distribution": intent_distribution,
        "frustration_trend": frustration_trend,
        "top_escalation_triggers": [t for t, _ in triggers.most_common(6)],
        "top_escalation_trigger_counts": [{"trigger": t, "count": c} for t, c in triggers.most_common(6)],
        "identified_knowledge_gaps": [g for g, _ in gaps.most_common(6)],
    }


@router.get("/dashboard")
def get_analytics_dashboard():
    mongo.connect()
    # Only the fields compute_dashboard reads (reports carry long summaries).
    reports = list(mongo.reports.find({}, _REPORT_FIELDS).sort("created_at", 1))
    intent_counts: list[dict] = []
    try:
        intent_counts = list(mongo.messages.aggregate([
            {"$match": {"role": "customer", "intent_sentiment_result.intent": {"$exists": True, "$ne": None}}},
            {"$group": {"_id": "$intent_sentiment_result.intent", "count": {"$sum": 1}}},
            {"$sort": {"count": -1}},
            {"$limit": 8},
        ]))
    except Exception as e:
        print(f"[analytics] Aggregation error: {e}")
    return compute_dashboard(
        reports, intent_counts,
        # Metadata counts: O(1) instead of scanning every document per page load.
        mongo.sessions.estimated_document_count(), mongo.messages.estimated_document_count(),
    )


_REPORT_FIELDS = {
    "_id": 0, "session_id": 1, "is_fallback": 1, "note": 1, "resolution_quality_score": 1,
    "sentiment_journey": 1, "escalation_triggers": 1, "knowledge_gaps": 1, "created_at": 1,
}
