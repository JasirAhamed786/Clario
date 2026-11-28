"""
test_milestone4.py

Post-Interaction Summary Agent: offline contract tests (no Mongo, no Gemini).
"""

from unittest.mock import patch

from app.agents import summary_agent
from app.agents.summary_agent import run_summary_agent

HISTORY = [
    {"role": "customer", "content": "My refund for SN-7731024 hasn't arrived", "turn_index": 0},
    {"role": "agent", "content": "Card refunds take 5–7 business days.", "turn_index": 1},
]


def test_summary_agent_fallback_structure():
    """Without an API key the agent returns a marked fallback with no fake score."""
    result = run_summary_agent(session_id="s1", conversation_history=HISTORY)
    for key in ("interaction_summary", "resolution_quality_score", "sentiment_journey",
                "coaching_recommendations", "escalation_triggers", "knowledge_gaps"):
        assert key in result
    assert result["is_fallback"] is True
    assert result["resolution_quality_score"] is None


def test_summary_agent_empty_history():
    result = run_summary_agent(session_id="s-empty", conversation_history=[])
    assert result["agent"] == "post_interaction_summary"
    assert result["is_fallback"] is True


def test_summary_agent_real_response_is_not_fallback():
    fake = {
        "interaction_summary": "Refund query handled.",
        "resolution_quality_score": 82,
        "rubric_scores": {"policy_accuracy": 90, "empathy": 80},
        "sentiment_journey": [{"turn": 0, "customer_sentiment": "frustrated", "score": 60, "summary": "x"}],
        "coaching_recommendations": ["Use the customer's name"],
        "escalation_triggers": [],
        "knowledge_gaps": [],
    }
    with patch.object(summary_agent.gemini_client, "api_key", "k"), \
         patch.object(summary_agent.gemini_client, "generate_json", return_value=fake):
        result = run_summary_agent(session_id="s2", conversation_history=HISTORY)
    assert result["is_fallback"] is False
    assert result["resolution_quality_score"] == 82
    assert result["rubric_scores"]["policy_accuracy"] == 90


def test_summary_agent_bad_llm_output_falls_back():
    with patch.object(summary_agent.gemini_client, "api_key", "k"), \
         patch.object(summary_agent.gemini_client, "generate_json", return_value={"error": "boom"}):
        result = run_summary_agent(session_id="s3", conversation_history=HISTORY)
    assert result["is_fallback"] is True
