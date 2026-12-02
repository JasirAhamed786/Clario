"""
conversation.py

Milestone 2 — Conversation Management with real pipeline integration and
Milestone 3 persistence of coaching + escalation results.

Milestone 3 addition: Manual mode support. In Simulator mode, req.user_message
is what the AGENT typed to the (simulated) customer, and the Simulator Agent
generates the customer's reply inside the pipeline. In Manual mode there is
no Simulator Agent generating anything — the agent instead pastes in the
REAL customer's incoming message, so req.user_message IS the customer's
message and is persisted as role="customer" directly. Replay mode is driven
by /api/replay/next (see replay.py), not this endpoint, but the same branch
is kept here for safety if a client posts a Replay turn directly through
this endpoint.

Provides the /conversation/turn endpoint that runs the full orchestration
pipeline (Intent/Sentiment → Knowledge → Simulator → Coaching → Escalation),
persists messages to MongoDB, and attaches the coaching + escalation results
to the relevant message documents so they survive across turns and sessions.
"""

from __future__ import annotations

import datetime as dt
from typing import Any, Literal
from uuid import uuid4

from fastapi import APIRouter, HTTPException
from pymongo.errors import DuplicateKeyError
from pydantic import BaseModel, Field

from app.orchestration.pipeline import HISTORY_PROJECTION, run_pipeline
from app.services.mongo import mongo
from app.utils.timeutil import utcnow

router = APIRouter(tags=["conversation"])


class ConversationTurnRequest(BaseModel):
    session_id: str
    mode: Literal["Simulator", "Manual", "Replay"]
    product_context: str
    scenario: str
    persona: str | None = None
    user_message: str = Field(..., min_length=1)
    turn_index: int = 0


class ConversationTurnResponse(BaseModel):
    session_id: str
    mode: Literal["Simulator", "Manual", "Replay"]
    turn_index: int
    intent_sentiment: dict[str, Any]
    knowledge: dict[str, Any]
    coaching: dict[str, Any]
    escalation: dict[str, Any]
    customer_simulation: dict[str, Any]


@router.post("/conversation/turn", response_model=ConversationTurnResponse)
def conversation_turn(req: ConversationTurnRequest):
    """Process a conversation turn through the full pipeline.

    Simulator mode:
      1. Persists the agent's message to MongoDB (idempotent, role="agent")
      2. Runs the pipeline (Intent/Sentiment → Knowledge → Simulator →
         Coaching → Escalation)
      3. Persists the customer simulation message (idempotent,
         role="customer") and attaches coaching + escalation to it
      4. Attaches intent/sentiment + coaching/escalation to the agent message

    Manual mode:
      1. Persists req.user_message as the CUSTOMER's message (idempotent,
         role="customer") — there is no separate simulator-generated reply
      2. Runs the pipeline (Simulator Agent is skipped automatically since
         mode != "Simulator")
      3. Attaches intent/sentiment + knowledge + coaching + escalation
         directly onto that same customer message document
    """
    mongo.connect()

    if not req.user_message.strip():
        raise HTTPException(status_code=400, detail="user_message must not be empty")

    now = utcnow()

    # Load the authoritative session doc (Bug A). Prefer stored values so the
    # pipeline always runs with the config the user actually saved — never stale
    # or blank values sent from a stale frontend form. Fall back to the request
    # body only if a stored field is missing.
    session = mongo.sessions.find_one({"_id": req.session_id})
    effective_mode = session.get("mode") if session and session.get("mode") else req.mode
    effective_context = (
        session.get("product_context") if session and session.get("product_context") else req.product_context
    )
    effective_scenario = (
        session.get("scenario") if session and session.get("scenario") else req.scenario
    )
    effective_persona = (
        session.get("persona") if session and session.get("persona") else req.persona
    )

    is_manual_or_replay = effective_mode in ("Manual", "Replay")

    # ── Persist the incoming message ──
    # Simulator mode: req.user_message is what the AGENT typed -> role="agent".
    # Manual/Replay mode: req.user_message IS the customer's message -> role="customer".
    primary_role = "customer" if is_manual_or_replay else "agent"
    key = {"session_id": req.session_id, "turn_index": req.turn_index, "role": primary_role}

    existing_primary = mongo.messages.find_one(key)
    if not existing_primary:
        try:
            mongo.messages.insert_one({"_id": str(uuid4()), **key, "content": req.user_message, "created_at": now})
        except DuplicateKeyError:
            pass  # a concurrent request inserted it first (unique index); handled below
        existing_primary = mongo.messages.find_one(key)
    primary_msg_id = existing_primary["_id"]

    # Idempotency: a retry (e.g. after a client timeout) must not re-run the
    # pipeline or diverge from what is stored.
    if (existing_primary.get("content") or "").strip() != req.user_message.strip():
        raise HTTPException(
            status_code=409,
            detail=f"Turn {req.turn_index} already exists with a different message; reload the session.",
        )
    if existing_primary.get("coaching_result"):
        print(f"[conversation] turn {req.turn_index} already processed; returning the stored result")
        return _stored_response(req, effective_mode, existing_primary)

    # Claim the turn atomically so two concurrent requests can't both run the
    # pipeline (a stale claim older than _CLAIM_TTL is taken over).
    claimed = mongo.messages.update_one(
        {"_id": primary_msg_id, "coaching_result": {"$exists": False},
         "$or": [{"processing": {"$ne": True}}, {"processing_at": {"$lt": now - _CLAIM_TTL}}]},
        {"$set": {"processing": True, "processing_at": now}},
    )
    if not claimed.matched_count:
        latest = mongo.messages.find_one({"_id": primary_msg_id}) or {}
        if latest.get("coaching_result"):
            return _stored_response(req, effective_mode, latest)
        raise HTTPException(status_code=409, detail=f"Turn {req.turn_index} is already being processed.")

    try:
        # Conversation history for context (includes the message just inserted above).
        conversation_history = list(
            mongo.messages.find({"session_id": req.session_id}, HISTORY_PROJECTION).sort("turn_index", 1)
        )
        out = run_pipeline(
            session_id=req.session_id,
            mode=effective_mode,
            input_message=req.user_message,
            product_context=effective_context,
            scenario=effective_scenario,
            persona=effective_persona,
            conversation_history=conversation_history,
            turn_index=req.turn_index,
        )

        if not is_manual_or_replay:
            # Simulator: persist the simulator-generated customer reply as its
            # own document (turn N + 1) carrying this turn's analysis.
            customer_msg = out.get("customer_simulation", {}).get("customer_message")
            if customer_msg:
                customer_turn_index = out.get("customer_simulation", {}).get("turn_index", req.turn_index + 1)
                try:
                    mongo.messages.insert_one({
                        "_id": str(uuid4()),
                        "session_id": req.session_id,
                        "turn_index": customer_turn_index,
                        "role": "customer",
                        "content": customer_msg,
                        "created_at": now,
                        "intent_sentiment_result": out.get("intent_sentiment"),
                        "knowledge_result": out.get("knowledge"),
                        "coaching_result": out.get("coaching"),
                        "escalation_result": out.get("escalation"),
                        "frustration_level": out.get("customer_simulation", {}).get("internal_frustration_level"),
                    })
                except DuplicateKeyError:
                    print(f"[conversation] Customer message already exists for turn {customer_turn_index}, skipping insert")

        # Attach the analysis to the primary message. Manual/Replay: it IS the
        # customer message. Simulator: the agent message also carries the
        # turn's analytics (and marks the turn as processed for retries).
        fields = {
            "intent_sentiment_result": out.get("intent_sentiment"),
            "coaching_result": out.get("coaching"),
            "escalation_result": out.get("escalation"),
        }
        if is_manual_or_replay:
            fields["knowledge_result"] = out.get("knowledge")
            fields["frustration_level"] = out.get("customer_simulation", {}).get("internal_frustration_level")
        mongo.messages.update_one(
            {"_id": primary_msg_id}, {"$set": fields, "$unset": {"processing": "", "processing_at": ""}}
        )
    except Exception:
        mongo.messages.update_one({"_id": primary_msg_id}, {"$unset": {"processing": "", "processing_at": ""}})
        raise

    return ConversationTurnResponse(**out)


_CLAIM_TTL = dt.timedelta(minutes=3)


def _stored_response(req: ConversationTurnRequest, mode: str, primary: dict) -> ConversationTurnResponse:
    """Rebuild the turn response from what is stored (no LLM calls)."""
    analysed = primary
    customer = primary
    if primary.get("role") == "agent":
        reply = mongo.messages.find_one({"session_id": req.session_id, "role": "customer",
                                         "turn_index": req.turn_index + 1})
        if reply:
            analysed = customer = reply
        else:
            customer = {"turn_index": req.turn_index + 1, "content": ""}
    return ConversationTurnResponse(
        session_id=req.session_id,
        mode=mode,
        turn_index=req.turn_index,
        intent_sentiment=analysed.get("intent_sentiment_result") or {},
        knowledge=analysed.get("knowledge_result") or {"results": []},
        coaching=analysed.get("coaching_result") or {},
        escalation=analysed.get("escalation_result") or {},
        customer_simulation={
            "agent": "customer_simulator",
            "turn_index": customer.get("turn_index", req.turn_index),
            "customer_message": customer.get("content", ""),
            "internal_frustration_level": customer.get("frustration_level"),
            "note": "stored result: this turn was already processed",
        },
    )
