"""
pipeline.py

LangGraph orchestration pipeline — Milestone 2 real implementation,
now extended for Milestone 3 Manual + Replay mode support.

Staged flow:
- Stage 1a: Customer Simulator runs FIRST in Simulator Mode ONLY — it
  must produce this turn's customer message before Intent/Sentiment can
  analyze it (see Stage 1b fix note below).
- Stage 1b: Intent & Sentiment Analysis runs on that fresh message
  (or on the externally-supplied message in Manual/Replay mode).
- Stage 2: Knowledge Recommendation runs for every e-commerce intent
  except out_of_scope
- Stage 3: Coaching & Response Suggestion (Groq, every turn)
- Stage 4: Escalation Risk Monitor (Groq, every turn)
- Stage 5: Post-Interaction Summary (real Gemini agent, run separately
  after a session ends — see summary_agent.py / reports.py)

FIX (previously a bug): Stage 1a and 1b used to run concurrently via
ThreadPoolExecutor. In Simulator mode this meant Intent/Sentiment
analyzed the last customer message already sitting in
conversation_history — i.e. the PREVIOUS turn — while the Simulator
generated the NEW message in parallel. The API response then paired a
brand-new customer_simulation.customer_message with a stale
intent_sentiment reading, so the coaching console always displayed
sentiment for the message before the one on screen. Simulator now runs
first and its output feeds Intent/Sentiment.

Manual / Replay mode support:
  In these two modes, the "customer message" doesn't come from the
  Simulator Agent — in Manual mode the agent pastes it in, in Replay mode
  it comes from an uploaded transcript. Either way, the caller (see
  conversation.py / replay.py) persists that text as a role="customer"
  message BEFORE calling this pipeline, so customer_message_to_analyze
  (extracted below from conversation_history) already holds the right
  text. The only change needed here is surfacing that same text back out
  through customer_simulation.customer_message, so the frontend's existing
  contract (which always reads customer_simulation.customer_message from
  the pipeline response) keeps working identically across all three modes
  without any special-casing on the client.

Includes:
- Retry-with-backoff for 429 rate limit errors
- Clear error logging showing which agent failed and why
"""

from __future__ import annotations

import traceback
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Literal

from app.agents.intent_sentiment_agent import run_intent_sentiment_agent
from app.agents.knowledge_agent import run_knowledge_agent
from app.agents.simulator_agent import run_simulator_agent
from app.agents.coaching_agent import run_coaching_agent
from app.agents.escalation_agent import run_escalation_agent
from app.core.config import settings
from app.orchestration.fast_path import build_fast_path_results, classify_fast_path


def run_pipeline(
    *,
    session_id: str,
    mode: Literal["Simulator", "Manual", "Replay"],
    input_message: str,
    product_context: str,
    scenario: str,
    persona: str | None = None,
    conversation_history: list[dict[str, Any]] | None = None,
    turn_index: int = 0,
    skip_simulator: bool = False,
) -> dict:
    """Execute the orchestration pipeline with REAL agent calls.

    Pipeline order:
    1. Customer Simulator (Simulator mode only) — generates this turn's
       customer message first
    2. Intent & Sentiment Analysis — analyzes that fresh message
    3. Knowledge Recommendation (every intent except out_of_scope)
    4. Coaching & Response Suggestion (Groq, every turn)
    5. Escalation Risk Monitor (Groq, every turn)

    Args:
        session_id: The current session ID.
        mode: Session mode.
        input_message: The latest agent/customer message.
        product_context: Product/service context.
        scenario: Customer scenario.
        persona: Customer persona (optional).
        conversation_history: Previous conversation messages (optional).
        turn_index: Current turn index.
        skip_simulator: If True, skips generating a new simulator message.

    Returns:
        dict with results from all pipeline stages.
    """
    # ============================================================
    # Extract the actual customer message to analyze
    # Intent & Knowledge should analyze what the CUSTOMER said,
    # not what the agent typed. We look for the last customer
    # message in the conversation history.
    # ============================================================
    customer_message_to_analyze = ""
    if conversation_history:
        # Find the last customer message from conversation history
        for msg in reversed(conversation_history):
            if msg.get("role") == "customer":
                customer_message_to_analyze = msg.get("content", "")
                break

    # If no customer message found in history, use input_message
    # (this handles the first-turn initiation case)
    if not customer_message_to_analyze:
        customer_message_to_analyze = input_message

    print(f"[pipeline] customer_message_to_analyze: "
          f"'{customer_message_to_analyze[:80]}{'...' if len(customer_message_to_analyze) > 80 else ''}'")

    # ============================================================
    # Stage 1: Customer Simulator runs FIRST in Simulator Mode, THEN
    # Intent & Sentiment Analysis.
    # ============================================================
    # BUG FIX (was): Simulator and Intent/Sentiment previously ran
    # concurrently via ThreadPoolExecutor. In Simulator mode, the
    # customer's message for THIS turn doesn't exist yet when the
    # pipeline call begins — the Simulator Agent generates it during
    # this same call. Because they ran in parallel, Intent/Sentiment
    # always analyzed conversation_history's last stored customer
    # message (i.e. the PREVIOUS turn), while customer_simulation
    # carried the FRESH new message — so the sentiment panel shown next
    # to a given customer bubble was always one turn behind. Running
    # Simulator first and feeding its output into
    # customer_message_to_analyze before Intent/Sentiment runs fixes
    # this. Manual/Replay mode is unaffected (Simulator is skipped and
    # customer_message_to_analyze already holds the caller-supplied text).
    run_sim = (not skip_simulator) and mode == "Simulator"

    if run_sim:
        print(f"[pipeline] Customer Simulator (turn {turn_index})")
        customer_simulation = _safe_run_agent(
            agent_name="simulator",
            agent_func=run_simulator_agent,
            session_id=session_id,
            mode=mode,
            product_context=product_context,
            scenario=scenario,
            persona=persona,
            user_agent_message=input_message,
            turn_index=turn_index,
            conversation_history=conversation_history,
        )
        print(f"[pipeline] Simulator frustration: "
              f"{customer_simulation.get('internal_frustration_level')}")
        fresh_customer_message = customer_simulation.get("customer_message", "")
        if fresh_customer_message and fresh_customer_message.strip():
            # This turn's real analysis target is the message the
            # Simulator just generated — not whatever history lookup
            # produced above.
            customer_message_to_analyze = fresh_customer_message
    else:
        print("[pipeline] Customer Simulator skipped (mode not Simulator or skip_simulator=True)")
        customer_simulation = {
            "agent": "customer_simulator",
            "turn_index": turn_index,
            "customer_message": "",
            "internal_frustration_level": 35,
            "metadata": {"tone": "neutral", "language": "en"},
            "note": "skipped — not Simulator mode",
        }

    skip_intent = not customer_message_to_analyze or not customer_message_to_analyze.strip()

    # Fast path: trivial messages ("ok", "thanks", "hi", emoji) skip every LLM
    # call and reuse the previous turn's analysis (see fast_path.py for the
    # exact conditions). Results keep the agents' shapes plus source="rule".
    fast_category = None
    if settings.FAST_PATH_ENABLED and not skip_intent:
        fast_category = classify_fast_path(customer_message_to_analyze, conversation_history)
    fast_results: dict[str, dict] | None = None
    if fast_category:
        print(f"[pipeline] FAST PATH ({fast_category}): no LLM calls for this turn")
        fast_results = build_fast_path_results(
            category=fast_category, message=customer_message_to_analyze,
            turn_index=turn_index, history=conversation_history,
        )
        intent_sentiment = fast_results["intent_sentiment"]
    elif skip_intent:
        print("[pipeline] Intent & Sentiment SKIPPED — no customer message to analyze")
        intent_sentiment = {
            "agent": "intent_sentiment",
            "turn_index": turn_index,
            "intent": "out_of_scope",
            "emotion": "neutral",
            "frustration_score": 30,
            "satisfaction_trend": "baseline",
            "note": "skipped — no customer message available for analysis",
        }
    else:
        print(f"[pipeline] Intent & Sentiment Analysis (turn {turn_index})")
        intent_sentiment = _safe_run_agent(
            agent_name="intent_sentiment",
            agent_func=run_intent_sentiment_agent,
            session_id=session_id,
            customer_message=customer_message_to_analyze,
            turn_index=turn_index,
            conversation_context=conversation_history,
        )
        print(f"[pipeline] Intent: {intent_sentiment.get('intent')} | "
              f"Emotion: {intent_sentiment.get('emotion')} | "
              f"Frustration: {intent_sentiment.get('frustration_score')}")

    # ============================================================
    # Manual / Replay: surface the externally-supplied customer message
    # through customer_simulation.customer_message so the frontend's
    # existing contract keeps working unchanged across all three modes.
    # See module docstring for the full explanation.
    # ============================================================
    if mode in ("Manual", "Replay") and customer_message_to_analyze:
        customer_simulation = {
            **customer_simulation,
            "customer_message": customer_message_to_analyze,
            "turn_index": turn_index,
            "internal_frustration_level": intent_sentiment.get(
                "frustration_score",
                customer_simulation.get("internal_frustration_level", 35),
            ),
            "note": f"{mode} mode — message supplied externally, not simulator-generated",
        }

    if fast_results is not None:
        return {
            "session_id": session_id,
            "mode": mode,
            "turn_index": turn_index,
            "intent_sentiment": fast_results["intent_sentiment"],
            "knowledge": fast_results["knowledge"],
            "coaching": fast_results["coaching"],
            "escalation": fast_results["escalation"],
            "customer_simulation": customer_simulation,
        }

    # ============================================================
    # Determine whether to query the knowledge base
    # ============================================================
    # Every e-commerce intent may need ShopNest policy; only out_of_scope skips retrieval.
    should_query_knowledge = should_retrieve_knowledge(skip_intent, intent_sentiment.get("intent"))

    # ============================================================
    # Stage 2-5: Knowledge / Coaching / Escalation (RUN IN PARALLEL)
    # ============================================================
    # All three depend only on the intent result (and knowledge feeds
    # coaching), so they are independent of each other and can run
    # concurrently, cutting the second wave down from ~3 sequential
    # LLM calls to a single max().

    def _do_knowledge() -> dict:
        if skip_intent:
            print("[pipeline] Knowledge SKIPPED — no customer message available")
            return {
                "agent": "knowledge_recommendation",
                "turn_index": turn_index,
                "results": [],
                "note": "no relevant knowledge found",
            }
        if not should_query_knowledge:
            print(f"[pipeline] Knowledge skipped (intent: {intent_sentiment.get('intent')})")
            return {
                "agent": "knowledge_recommendation",
                "turn_index": turn_index,
                "results": [],
                "note": "skipped: out_of_scope message, no ShopNest policy needed",
            }
        print(f"[pipeline] Knowledge Recommendation (intent: {intent_sentiment.get('intent')})")
        result = _safe_run_agent(
            agent_name="knowledge",
            agent_func=run_knowledge_agent,
            session_id=session_id,
            intent=intent_sentiment.get("intent", "out_of_scope"),
            persona=persona,
            product_context=product_context,
            query_text=build_retrieval_query(customer_message_to_analyze, conversation_history),
            turn_index=turn_index,
        )
        print(f"[pipeline] Knowledge: {len(result.get('results', []))} results found")
        return result

    def _do_coaching(recommended_kb: list[dict[str, Any]], risk_level: str | None = None) -> dict:
        print(f"[pipeline] Coaching (turn {turn_index})")
        result = _safe_run_agent(
            agent_name="coaching",
            agent_func=run_coaching_agent,
            session_id=session_id,
            intent=intent_sentiment.get("intent", "out_of_scope"),
            sentiment=intent_sentiment.get("emotion", "neutral"),
            frustration_score=intent_sentiment.get("frustration_score"),
            recommended_kb=recommended_kb,
            customer_message=customer_message_to_analyze,
            turn_index=turn_index,
            product_context=product_context,
            scenario=scenario,
            conversation_history=conversation_history,
            risk_level=risk_level,
        )
        print(f"[pipeline] Coaching suggested_response "
              f"({len(result.get('suggested_response', ''))} chars)")
        return result

    def _do_escalation() -> dict:
        print(f"[pipeline] Escalation Risk (turn {turn_index})")
        result = _safe_run_agent(
            agent_name="escalation",
            agent_func=run_escalation_agent,
            session_id=session_id,
            intent=intent_sentiment.get("intent", "out_of_scope"),
            sentiment=intent_sentiment.get("emotion", "neutral"),
            frustration_score=intent_sentiment.get("frustration_score"),
            turn_index=turn_index,
            customer_message=customer_message_to_analyze,
            product_context=product_context,
            conversation_history=conversation_history,
        )
        print(f"[pipeline] Escalation risk: {result.get('risk_level')} "
              f"({result.get('escalation_risk')})")
        return result

    # Knowledge can run in parallel with escalation; coaching needs the
    # knowledge result, so we run knowledge + escalation concurrently first,
    # then coaching once knowledge is available.
    with ThreadPoolExecutor(max_workers=2) as executor:
        knowledge_fut = executor.submit(_do_knowledge)
        escalation = executor.submit(_do_escalation).result()
        knowledge_result = knowledge_fut.result()

    coaching = _do_coaching(knowledge_result.get("results", []), escalation.get("risk_level"))

    # ============================================================
    # Build and return the combined pipeline result
    # ============================================================
    return {
        "session_id": session_id,
        "mode": mode,
        "turn_index": turn_index,
        "intent_sentiment": intent_sentiment,
        "knowledge": knowledge_result,
        "coaching": coaching,
        "escalation": escalation,
        "customer_simulation": customer_simulation,
    }


def build_retrieval_query(message: str, history: list[dict[str, Any]] | None) -> str:
    """Short follow-ups ("yesterday evening", "uploaded the photos") retrieve
    poorly on their own, so prepend the previous customer message for context."""
    message = (message or "").strip()
    if len(message.split()) >= 12:
        return message
    prev = [m.get("content", "") for m in (history or []) if m.get("role") == "customer" and m.get("content")]
    if prev and prev[-1].strip() == message:
        prev = prev[:-1]
    return f"{prev[-1]} {message}".strip() if prev else message


def should_retrieve_knowledge(skip_intent: bool, intent: str | None) -> bool:
    """Knowledge retrieval runs for every intent except out_of_scope."""
    return (not skip_intent) and str(intent or "") != "out_of_scope"


def _safe_run_agent(
    agent_name: str,
    agent_func: callable,
    **kwargs: Any,
) -> dict:
    """Safely run an agent with error handling and logging.

    Wraps agent calls to catch exceptions, log them clearly,
    and return a fallback result instead of crashing the pipeline.

    Args:
        agent_name: Human-readable name for logging.
        agent_func: The agent function to call.
        **kwargs: Arguments to pass to the agent function.

    Returns:
        dict: The agent's result, or a fallback error dict.
    """
    try:
        return agent_func(**kwargs)
    except Exception as e:
        error_msg = f"[pipeline] AGENT FAILED: {agent_name} — {type(e).__name__}: {e}"
        print(error_msg)
        traceback.print_exc()
        return {
            "agent": agent_name,
            "error": str(e),
            "error_type": type(e).__name__,
            "note": f"Agent {agent_name} failed to execute",
        }