"""
simulator.py

Simulator session start: generates (or returns) the opening customer message.
Turns go through /conversation/turn.
"""

from __future__ import annotations

from typing import Any, Literal
from uuid import uuid4

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.agents.simulator_agent import run_simulator_agent
from app.services.mongo import mongo
from app.utils.timeutil import utcnow

router = APIRouter(tags=["simulator"])


class SimulatorStartRequest(BaseModel):
    session_id: str
    mode: Literal["Simulator", "Manual", "Replay"]
    product_context: str
    scenario: str
    persona: str | None = None


class SimulatorStartResponse(BaseModel):
    session_id: str
    thread_id: str
    messages: list[dict[str, Any]]


@router.post("/simulator/start", response_model=SimulatorStartResponse)
def start_simulator(req: SimulatorStartRequest):
    mongo.connect()

    session = mongo.sessions.find_one({"_id": req.session_id})
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    thread_id = str(uuid4())

    # Source of truth = the stored session (Bug A). Prefer the authoritative Mongo
    # session doc over the request body so the Live Console never shows stale or
    # mismatched config (e.g. prior session's persona/context). Fall back to the
    # request body only if a field is missing.
    effective_mode = session.get("mode") or req.mode
    effective_context = session.get("product_context") or req.product_context
    effective_scenario = session.get("scenario") or req.scenario
    effective_persona = session.get("persona") or req.persona

    # Idempotent: if this session already has its opening customer message
    # (turn 0), return it instead of generating and storing a new one. This
    # keeps reloading an existing session non-destructive.
    existing_opening = mongo.messages.find_one({
        "session_id": req.session_id,
        "turn_index": 0,
        "role": "customer",
    })
    if existing_opening:
        return {
            "session_id": req.session_id,
            "thread_id": thread_id,
            "messages": [{
                "role": "customer",
                "content": existing_opening.get("content", ""),
                "turn_index": 0,
            }],
        }

    # Fast session start: call the simulator agent DIRECTLY (ONE LLM call)
    # instead of the full 5-agent pipeline. The full pipeline is only needed
    # once a turn is submitted (/conversation/turn). Previously this endpoint
    # ran the entire pipeline just to produce a welcome message, which made
    # Live Console session creation dramatically slower than Session Config.
    sim_result = run_simulator_agent(
        session_id=req.session_id,
        mode=effective_mode,
        product_context=effective_context,
        scenario=effective_scenario,
        persona=effective_persona,
        user_agent_message="",
        # The agent returns turn_index + 1, so -1 makes the opening message turn 0.
        turn_index=-1,
        conversation_history=[],
    )

    customer_msg = sim_result.get(
        "customer_message",
        "Hi, I need help with my ShopNest order.",
    )
    frustration_level = sim_result.get("internal_frustration_level", 35)

    # Turn convention: opening customer message = turn 0; afterwards agent
    # messages are N and the simulated customer reply is N + 1. Persisting the
    # opening at turn 0 keeps it ordered first and can't collide with the first
    # /conversation/turn writes (agent 1, customer 2).
    mongo.messages.insert_one({
        "_id": str(uuid4()),
        "session_id": req.session_id,
        "turn_index": 0,
        "role": "customer",
        "content": customer_msg,
        "created_at": utcnow(),
        "frustration_level": frustration_level,
    })

    welcome = {
        "role": "customer",
        "content": customer_msg,
        "turn_index": 0,
    }

    return {
        "session_id": req.session_id,
        "thread_id": thread_id,
        "messages": [welcome],
    }
