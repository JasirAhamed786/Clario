import sys
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

# Logs echo customer text (e.g. "₹"). When stdout is a file or pipe on Windows it
# defaults to cp1252, and printing such characters raises UnicodeEncodeError and
# fails the request. Force UTF-8 and never let a log line crash a request.
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8", errors="replace")

from app.core.config import settings
from app.core.domain import COMPANY_PROFILE, DOMAIN_NAME


@asynccontextmanager
async def lifespan(_app: FastAPI):
    startup()
    yield


app = FastAPI(title=f"Clario: {DOMAIN_NAME} copilot for {COMPANY_PROFILE['brand']}", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.FRONTEND_ORIGIN],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health():
    return {"status": "ok", "domain": DOMAIN_NAME, "brand": COMPANY_PROFILE["brand"]}


def startup() -> None:
    """Connectivity check, indexes, provider log, knowledge auto-seed."""
    from app.services.mongo import mongo

    mongo.log_mongo_connection()
    # Idempotent: existing indexes are left as they are.
    created = mongo.ensure_indexes()
    print(f"[mongo] Indexes ensured: {', '.join(created) or 'none'}")

    if settings.GROQ_API_KEY:
        print(f"[startup] Groq configured (simulator/intent/coaching/escalation): {settings.GROQ_SIMULATOR_MODEL}")
    else:
        print("[startup] WARNING: GROQ_API_KEY not set. Simulator, intent, coaching & escalation use fallbacks.")

    if settings.GEMINI_API_KEY:
        print(f"[startup] Gemini configured (knowledge explanations/summary): {settings.GEMINI_KNOWLEDGE_MODEL}")
    else:
        print("[startup] WARNING: GEMINI_API_KEY not set. Knowledge explanations & summaries use fallbacks.")

    # Auto-seed the ShopNest knowledge pack when the Chroma collection is empty.
    # Never crash startup over this.
    try:
        from app.services.kb_seed import seed_if_empty

        seed_if_empty()
    except Exception as e:  # pragma: no cover - defensive
        print(f"[startup] Knowledge auto-seed skipped: {type(e).__name__}: {e}")


from app.routers.domain import router as domain_router
from app.routers.sessions import router as sessions_router
from app.routers.knowledge import router as knowledge_router
from app.routers.simulator import router as simulator_router
from app.routers.conversation import router as conversation_router
from app.routers.coaching import router as coaching_router
from app.routers.escalation import router as escalation_router
from app.routers import replay as replay_router
from app.routers.reports import router as reports_router
from app.routers.analytics import router as analytics_router

app.include_router(domain_router, prefix="/api")
app.include_router(sessions_router, prefix="/api")
app.include_router(knowledge_router, prefix="/api")
app.include_router(simulator_router, prefix="/api")
app.include_router(conversation_router, prefix="/api")
app.include_router(coaching_router, prefix="/api")
app.include_router(escalation_router, prefix="/api")
app.include_router(replay_router.router, prefix="/api")
# reports/analytics routers carry their own "/api/..." prefixes.
app.include_router(reports_router)
app.include_router(analytics_router)


@app.get("/")
def root():
    return {
        "app": "Clario: E-commerce Support Copilot",
        "store": COMPANY_PROFILE["brand"],
        "features": [
            "Session configuration: Simulator, Manual and Replay modes with ShopNest scenario presets",
            "ShopNest knowledge pack (RAG over a shared ChromaDB collection)",
            f"Customer Simulator, Intent & Sentiment, Coaching, Escalation agents (Groq {settings.GROQ_SIMULATOR_MODEL})",
            f"Knowledge explanations and post-interaction summaries (Gemini {settings.GEMINI_KNOWLEDGE_MODEL})",
            "Reports and cross-session analytics",
        ],
    }
