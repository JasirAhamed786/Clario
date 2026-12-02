import datetime as dt
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.core.domain import COMPANY_PROFILE, DEFAULT_SESSION, get_persona, get_scenario
from app.services.mongo import mongo
from app.utils.timeutil import utcnow

router = APIRouter(tags=["sessions"])


class SessionCreateRequest(BaseModel):
    mode: Literal["Simulator", "Manual", "Replay"]
    # Legacy free-text fields: still accepted, derived from the structured
    # e-commerce fields below when omitted.
    product_context: str | None = None
    scenario: str | None = None
    persona: str | None = None
    # E-commerce session fields (all optional, with sensible defaults).
    product_category: str | None = None
    order_value: float | None = Field(default=None, ge=0)
    payment_method: str | None = None
    scenario_preset: str | None = None


class SessionCreateResponse(BaseModel):
    session_id: str


def build_product_context(category: str, order_value: float, payment_method: str) -> str:
    sym = COMPANY_PROFILE["currency_symbol"]
    return f"{COMPANY_PROFILE['brand']} {category} order worth {sym}{order_value:,.0f}, paid via {payment_method}"


def _ecommerce_fields(s: dict) -> dict:
    """New optional fields; old sessions simply return None for them."""
    return {
        "product_category": s.get("product_category"),
        "order_value": s.get("order_value"),
        "payment_method": s.get("payment_method"),
        "scenario_preset": s.get("scenario_preset"),
    }


def _iso(value) -> str:
    return value.isoformat() if isinstance(value, dt.datetime) else str(value or "")


@router.post("/sessions", response_model=SessionCreateResponse)
def create_session(req: SessionCreateRequest):
    mongo.connect()

    category = req.product_category or DEFAULT_SESSION["product_category"]
    order_value = req.order_value if req.order_value is not None else DEFAULT_SESSION["order_value"]
    payment_method = req.payment_method or DEFAULT_SESSION["payment_method"]

    preset = get_scenario(req.scenario_preset) if req.scenario_preset else None
    if req.scenario_preset and not preset:
        raise HTTPException(status_code=400, detail=f"Unknown scenario_preset '{req.scenario_preset}'")
    if not preset and not (req.scenario and req.scenario.strip()):
        preset = get_scenario(DEFAULT_SESSION["scenario_preset"])

    persona = req.persona
    p = get_persona(persona)
    if p:
        persona = p["label"]

    session_id = str(uuid4())
    doc = {
        "_id": session_id,
        "mode": req.mode,
        "product_context": (req.product_context or "").strip()
        or build_product_context(category, order_value, payment_method),
        "scenario": preset["label"] if preset else req.scenario.strip(),
        "persona": persona,
        "product_category": category,
        "order_value": order_value,
        "payment_method": payment_method,
        "scenario_preset": preset["id"] if preset else None,
        "created_at": utcnow(),
        "status": "created",
    }
    mongo.sessions.insert_one(doc)
    return SessionCreateResponse(session_id=session_id)


class SessionDetailResponse(BaseModel):
    session_id: str
    mode: str
    product_context: str
    scenario: str
    persona: str | None
    created_at: str
    status: str
    product_category: str | None = None
    order_value: float | None = None
    payment_method: str | None = None
    scenario_preset: str | None = None


class SessionListItem(SessionDetailResponse):
    pass


class SessionListResponse(BaseModel):
    sessions: list[SessionListItem]


def _to_detail(s: dict, cls=SessionDetailResponse):
    return cls(
        session_id=s["_id"],
        mode=s.get("mode", ""),
        product_context=s.get("product_context", "") or "",
        scenario=s.get("scenario", "") or "",
        persona=s.get("persona"),
        created_at=_iso(s.get("created_at")),
        status=s.get("status", "unknown"),
        **_ecommerce_fields(s),
    )


@router.get("/sessions", response_model=SessionListResponse)
def list_sessions(limit: int = 20):
    """List the most recently created sessions (newest first)."""
    mongo.connect()
    limit = max(1, min(limit, 200))
    docs = list(mongo.sessions.find().sort("created_at", -1).limit(limit))
    return SessionListResponse(sessions=[_to_detail(s, SessionListItem) for s in docs])


class SessionMessage(BaseModel):
    role: str
    content: str
    turn_index: int
    # Stored per-turn analysis (customer messages), so a reloaded console can
    # restore its insights panel. Absent on older/agent messages.
    created_at: str | None = None
    intent_sentiment: dict | None = None
    knowledge: dict | None = None
    coaching: dict | None = None
    escalation: dict | None = None


class SessionMessagesResponse(BaseModel):
    session_id: str
    messages: list[SessionMessage]


@router.get("/sessions/{session_id}/messages", response_model=SessionMessagesResponse)
def get_session_messages(session_id: str):
    """Return a session's persisted messages ordered by turn, so the Live
    Console can restore history when loading an existing session."""
    mongo.connect()

    if not mongo.sessions.find_one({"_id": session_id}):
        raise HTTPException(status_code=404, detail="Session not found")

    docs = mongo.messages.find({"session_id": session_id}).sort("turn_index", 1)
    return SessionMessagesResponse(
        session_id=session_id,
        messages=[
            SessionMessage(
                role=d.get("role", ""),
                content=d.get("content", ""),
                turn_index=d.get("turn_index", 0),
                # stored as naive UTC; mark it so browsers convert to local time
                created_at=(_iso(d["created_at"]) + "Z") if isinstance(d.get("created_at"), dt.datetime) else None,
                intent_sentiment=d.get("intent_sentiment_result") if d.get("role") == "customer" else None,
                knowledge=d.get("knowledge_result") if d.get("role") == "customer" else None,
                coaching=d.get("coaching_result") if d.get("role") == "customer" else None,
                escalation=d.get("escalation_result") if d.get("role") == "customer" else None,
            )
            for d in docs
        ],
    )


@router.get("/sessions/{session_id}", response_model=SessionDetailResponse)
def get_session(session_id: str):
    """Retrieve an existing session by its ID (old general-domain sessions included)."""
    mongo.connect()
    session = mongo.sessions.find_one({"_id": session_id})
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    return _to_detail(session)
