"""
summary_agent.py

Post-Interaction Summary & QA Agent (Gemini). Scores a finished ShopNest
support conversation against an e-commerce QA rubric. Fallback summaries are
flagged with is_fallback=True and carry no score, so analytics can exclude them.
"""

from __future__ import annotations

import datetime as dt
from typing import Any

from app.core.config import settings
from app.core.domain import INJECTION_GUARD, brand, policy_brief, scope_line, wrap_untrusted
from app.utils.llm_client import gemini_client

QA_RUBRIC = [
    ("policy_accuracy", "Quoted ShopNest policies, timelines and limits correctly"),
    ("empathy", "Warm, apologetic where needed, used the customer's name, never blamed courier/customer"),
    ("resolution", "Gave a concrete resolution or clear next steps"),
    ("first_contact_resolution", "Resolved without needing another contact"),
    ("escalation_handling", "Escalated per the matrix when mandatory triggers appeared, within goodwill limits"),
]


def build_system_prompt() -> str:
    rubric = "\n".join(f"- {k}: {v} (0-100)" for k, v in QA_RUBRIC)
    return f"""You are a senior quality-assurance analyst for {brand()} e-commerce customer support.
{scope_line()}

{brand()} POLICY PROFILE (authoritative):
{policy_brief()}

Evaluate the completed chat transcript with this QA rubric:
{rubric}

Then produce:
1. interaction_summary: 2-3 sentences on the customer's {brand()} issue, what the agent did, and the outcome.
2. rubric_scores: an object with each rubric key above scored 0-100.
3. resolution_quality_score: overall 0-100 (weighted judgement of the rubric).
4. sentiment_journey: per customer turn, {{"turn", "customer_sentiment", "score" (frustration 0-100), "summary"}}.
5. coaching_recommendations: 2-4 concrete, actionable points referencing {brand()} policy where relevant.
6. escalation_triggers: phrases or events that agitated the customer or required escalation (or []).
7. knowledge_gaps: missing or misquoted {brand()} policy topics, phrased as topics
   (e.g. "COD refund timeline via IMPS"), or [].

{INJECTION_GUARD}

Output STRICT JSON only, exactly these keys:
{{"interaction_summary": "", "rubric_scores": {{}}, "resolution_quality_score": 0, "sentiment_journey": [],
 "coaching_recommendations": [], "escalation_triggers": [], "knowledge_gaps": []}}"""


SUMMARY_SYSTEM_PROMPT = build_system_prompt()


def _clamp(v: Any, default: int | None = None) -> int | None:
    try:
        return max(0, min(100, int(round(float(v)))))
    except (TypeError, ValueError):
        return default


def run_summary_agent(
    *,
    session_id: str,
    conversation_history: list[dict[str, Any]],
    product_context: str = "",
    scenario: str = "",
    **_: Any,
) -> dict:
    """Generate the post-interaction summary. Never raises."""
    if not conversation_history:
        return _fallback_summary(session_id, "No conversation messages available for analysis.")

    transcript = "\n".join(
        f"[Turn {m.get('turn_index', 0)}] [{str(m.get('role', 'unknown')).upper()}]: {m.get('content', '')}"
        for m in conversation_history
    )
    user_prompt = f"""Session context: {product_context or f"{brand()} order"}
Scenario: {scenario or "Customer enquiry"}

Full transcript:
{wrap_untrusted(transcript)}

Evaluate and return STRICT JSON matching the schema."""

    try:
        if gemini_client.api_key:
            result = gemini_client.generate_json(
                model=settings.GEMINI_KNOWLEDGE_MODEL,
                system_prompt=SUMMARY_SYSTEM_PROMPT,
                user_prompt=user_prompt,
                temperature=0.3,
                max_tokens=settings.MAX_TOKENS_SUMMARY,
                reasoning_effort=settings.REASONING_EFFORT_SUMMARY,
                agent="summary",
            )
            score = _clamp(result.get("resolution_quality_score")) if isinstance(result, dict) else None
            if isinstance(result, dict) and "interaction_summary" in result and score is not None:
                rubric = result.get("rubric_scores") if isinstance(result.get("rubric_scores"), dict) else {}
                return {
                    "agent": "post_interaction_summary",
                    "session_id": session_id,
                    "is_fallback": False,
                    "interaction_summary": str(result.get("interaction_summary", "")),
                    "resolution_quality_score": score,
                    "rubric_scores": {k: _clamp(rubric.get(k)) for k, _ in QA_RUBRIC if _clamp(rubric.get(k)) is not None},
                    "sentiment_journey": result.get("sentiment_journey", []) or [],
                    "coaching_recommendations": result.get("coaching_recommendations", []) or [],
                    "escalation_triggers": result.get("escalation_triggers", []) or [],
                    "knowledge_gaps": result.get("knowledge_gaps", []) or [],
                    "generated_at": dt.datetime.utcnow().isoformat(),
                }
            print(f"[summary_agent] Unusable Gemini response; using fallback.")
    except Exception as e:
        print(f"[summary_agent] Gemini error: {e}. Using fallback.")

    return _fallback_summary(session_id, "AI summary unavailable (LLM error or missing key). No score assigned.")


def _fallback_summary(session_id: str, note: str) -> dict:
    """Marked fallback: no fake score, excluded from analytics."""
    return {
        "agent": "post_interaction_summary",
        "session_id": session_id,
        "is_fallback": True,
        "interaction_summary": "An automated summary could not be generated for this session. Try generating the report again.",
        "resolution_quality_score": None,
        "rubric_scores": {},
        "sentiment_journey": [],
        "coaching_recommendations": [],
        "escalation_triggers": [],
        "knowledge_gaps": [],
        "generated_at": dt.datetime.utcnow().isoformat(),
        "note": note,
    }
