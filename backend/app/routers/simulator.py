"""
simulator.py

Milestone 2 — Customer Simulator Agent endpoints with real pipeline integration.
"""

from __future__ import annotations

import datetime as dt
from typing import Any, Literal
from uuid import uuid4

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.agents.simulator_agent import run_simulator_agent
from app.core.config import settings
from app.orchestration.pipeline import run_pipeline
from app.services.mongo import mongo
from app.utils.llm_client import groq_client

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


class SimulatorTurnRequest(BaseModel):
    session_id: str
    thread_id: str
    user_message: str = Field(..., min_length=1)
    turn_index: int = 0


class SimulatorTurnResponse(BaseModel):
    session_id: str
    thread_id: str
    turn_index: int
    customer_message: str
    metadata: dict[str, Any]
    intent_sentiment: dict[str, Any] | None = None
    knowledge: dict[str, Any] | None = None
    frustration_level: int | None = None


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
        "Hi, I need some help with an issue I'm having.",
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
        "created_at": dt.datetime.utcnow(),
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


@router.post("/simulator/message", response_model=SimulatorTurnResponse)
def simulator_message(req: SimulatorTurnRequest):
    mongo.connect()

    if not req.user_message.strip():
        raise HTTPException(status_code=400, detail="user_message must not be empty")

    now = dt.datetime.utcnow()

    # Validate the session before writing anything (avoids orphan messages).
    session = mongo.sessions.find_one({"_id": req.session_id})
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    # 1. Persist the human agent's message
    existing_agent = mongo.messages.find_one({
        "session_id": req.session_id,
        "turn_index": req.turn_index,
        "role": "agent",
    })
    
    if not existing_agent:
        mongo.messages.insert_one({
            "_id": str(uuid4()),
            "session_id": req.session_id,
            "turn_index": req.turn_index,
            "role": "agent",
            "content": req.user_message,
            "created_at": now,
        })

    # 2. Use this turn's feedback from the pipeline as the single source of truth.
    customer_turn_index = req.turn_index

    # 3. Pull history and pass it to the pipeline for context.
    conversation_history = list(
        mongo.messages.find({"session_id": req.session_id}).sort("turn_index", 1)
    )

    # 4. Run the pipeline (NOT skipping the simulator) so it generates the fresh
    #    customer message; it is persisted below.
    pipeline_result = run_pipeline(
        session_id=req.session_id,
        mode=session.get("mode", "Simulator"),
        input_message=req.user_message,
        product_context=session.get("product_context", ""),
        scenario=session.get("scenario", ""),
        persona=session.get("persona"),
        conversation_history=conversation_history,
        turn_index=customer_turn_index,
        skip_simulator=False,  # <-- Let the pipeline generate the fresh customer message
    )

    intent_sent = pipeline_result.get("intent_sentiment", {})
    knowledge = pipeline_result.get("knowledge", {})
    customer_sim = pipeline_result.get("customer_simulation", {})

    actual_customer_message = customer_sim.get("customer_message", "")
    if customer_sim.get("turn_index") is not None:
        customer_turn_index = customer_sim.get("turn_index")

    current_frustration = customer_sim.get(
        "internal_frustration_level",
        intent_sent.get("frustration_score", 30) if intent_sent else 30,
    )

    # 5. Persist the simulated customer reply (idempotent), mirroring
    #    /conversation/turn so this endpoint no longer loses data.
    if actual_customer_message and not mongo.messages.find_one({
        "session_id": req.session_id,
        "turn_index": customer_turn_index,
        "role": "customer",
    }):
        mongo.messages.insert_one({
            "_id": str(uuid4()),
            "session_id": req.session_id,
            "turn_index": customer_turn_index,
            "role": "customer",
            "content": actual_customer_message,
            "created_at": now,
            "intent_sentiment_result": intent_sent,
            "knowledge_result": knowledge,
            "coaching_result": pipeline_result.get("coaching"),
            "escalation_result": pipeline_result.get("escalation"),
            "frustration_level": current_frustration,
        })

    return {
        "session_id": req.session_id,
        "thread_id": req.thread_id,
        "turn_index": customer_turn_index,
        "customer_message": actual_customer_message,
        "metadata": {"tone": intent_sent.get("emotion", "neutral") if intent_sent else "neutral"},
        "intent_sentiment": intent_sent,
        "knowledge": knowledge,
        "frustration_level": current_frustration,
    }


@router.get("/simulator/stream/{session_id}")
async def stream_simulator_message(
    session_id: str,
    agent_message: str = "",
    turn_index: int = 0,
):
    mongo.connect()

    session = mongo.sessions.find_one({"_id": session_id})
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    conversation_history = list(
        mongo.messages.find({"session_id": session_id}).sort("turn_index", 1)
    )

    persona = session.get("persona")
    product_context = session.get("product_context", "")
    scenario = session.get("scenario", "")
    current_frustration = 35

    if conversation_history:
        last_msg = conversation_history[-1]
        last_frustration = last_msg.get("frustration_level")
        if last_frustration is not None:
            current_frustration = last_frustration

    system_prompt = (
        f"You are a CUSTOMER SIMULATOR. Your persona: {persona or 'a typical customer'}. "
        f"Product: {product_context}. Scenario: {scenario}. "
        f"Frustration: {current_frustration}/100. "
        f"Generate ONE realistic customer message. Be natural and in character."
    )

    context_lines = []
    for msg in conversation_history[-6:]:
        context_lines.append(f"[{msg.get('role', 'unknown').upper()}]: {msg.get('content', '')}")
    if agent_message:
        context_lines.append(f"[AGENT]: {agent_message}")

    user_prompt = "Conversation:\n" + "\n".join(context_lines) + "\n\nGenerate next customer message:"

    async def generate():
        collected_message = ""
        
        if groq_client.api_key:
            try:
                for token in groq_client.generate_stream(
                    model=settings.GROQ_SIMULATOR_MODEL,
                    system_prompt=system_prompt,
                    user_prompt=user_prompt,
                    temperature=0.8,
                    max_tokens=512,
                ):
                    collected_message += token
                    yield f"data: {token}\n\n"
            except Exception as e:
                yield f"data: [Error: {e}]\n\n"
        else:
            fallback = "I'm having trouble with this issue. Can you please help me understand what's going on?"
            collected_message = fallback
            for char in fallback:
                yield f"data: {char}\n\n"
                import asyncio
                await asyncio.sleep(0.05)

        if collected_message:
            mongo.messages.insert_one({
                "_id": str(uuid4()),
                "session_id": session_id,
                "turn_index": turn_index + 1,
                "role": "customer",
                "content": collected_message.strip(),
                "created_at": dt.datetime.utcnow(),
                "frustration_level": current_frustration,
            })

        yield "data: [DONE]\n\n"

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )