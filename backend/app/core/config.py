from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Required. For local runs you MUST create backend/.env (or root .env that backend picks up).
    MONGODB_URI: str

    # LLM API keys. Every agent has a non-LLM fallback, so both are optional.
    GROQ_API_KEY: str = ""
    GEMINI_API_KEY: str = ""

    CHROMA_PERSIST_DIR: str = "./chroma_data"
    FRONTEND_ORIGIN: str = "http://localhost:5173"
    EMBEDDING_MODEL_NAME: str = "sentence-transformers/all-MiniLM-L6-v2"

    # Shared ChromaDB collection name for all knowledge base documents
    CHROMA_COLLECTION_NAME: str = "clario_knowledge_base"

    # Groq models
    GROQ_SIMULATOR_MODEL: str = "openai/gpt-oss-120b"
    GROQ_INTENT_MODEL: str = "openai/gpt-oss-120b"
    GROQ_COACHING_MODEL: str = "openai/gpt-oss-120b"

    GROQ_KNOWLEDGE_MODEL: str = "openai/gpt-oss-120b"
    GROQ_SUMMARY_MODEL: str = "openai/gpt-oss-120b"

    # Gemini models
    GEMINI_KNOWLEDGE_MODEL: str = "gemini-3.5-flash-lite"
    GEMINI_SIMULATOR_MODEL: str = "gemini-3.5-flash-lite"
    GEMINI_INTENT_MODEL: str = "gemini-3.5-flash-lite"
    # A different model from intent+escalation: own 15 req/min free-tier allowance, and a full
    # flash model (better instruction-following) for coaching failover from Groq.
    GEMINI_COACHING_MODEL: str = "gemini-2.5-flash"
    GEMINI_SUMMARY_MODEL: str = "gemini-3.5-flash-lite"

    # Which provider serves each agent: "groq" or "gemini". On a rate limit or
    # quota error the call fails over to the other provider (if it has a key).
    # Groq's 8k tokens/min is the bottleneck, so the merged intent+escalation
    # call, summaries and knowledge explanations default to Gemini.
    AGENT_PROVIDER_SIMULATOR: str = "groq"
    AGENT_PROVIDER_INTENT_ESCALATION: str = "gemini"
    AGENT_PROVIDER_COACHING: str = "groq"
    AGENT_PROVIDER_KNOWLEDGE: str = "gemini"
    AGENT_PROVIDER_SUMMARY: str = "gemini"

    # Trivial messages ("ok", "thanks", "hi", emoji) skip the LLM pipeline.
    FAST_PATH_ENABLED: bool = True

    # Reasoning effort for gpt-oss models on Groq ("low" | "medium" | "high").
    # Default effort spends ~65% of output tokens on hidden reasoning; "low" is
    # enough for classification and short replies. High-risk turns get more.
    REASONING_EFFORT_SIMULATOR: str = "low"
    REASONING_EFFORT_INTENT: str = "low"
    REASONING_EFFORT_ESCALATION: str = "low"
    REASONING_EFFORT_INTENT_ESCALATION: str = "low"
    REASONING_EFFORT_COACHING: str = "low"
    REASONING_EFFORT_COACHING_HIGH_RISK: str = "medium"
    REASONING_EFFORT_SUMMARY: str = "medium"

    # Coaching prompt budget: knowledge excerpts and conversation history.
    COACHING_KB_CHUNKS: int = 2
    COACHING_KB_CHARS: int = 700
    COACHING_HISTORY_MESSAGES: int = 6

    # Output token caps per agent (reasoning tokens count towards them).
    MAX_TOKENS_SIMULATOR: int = 400
    MAX_TOKENS_INTENT: int = 400
    MAX_TOKENS_ESCALATION: int = 500
    MAX_TOKENS_INTENT_ESCALATION: int = 600
    MAX_TOKENS_COACHING: int = 1000
    MAX_TOKENS_KNOWLEDGE: int = 400
    MAX_TOKENS_SUMMARY: int = 2048

    # Retries on rate limits (429). One retry layer only: the SDKs' own retries
    # are disabled, the server's retry-after is honoured, and the total wait per
    # call is capped so a turn never stalls for long before falling back.
    MAX_RETRIES: int = 3
    RETRY_BASE_DELAY: float = 2.0
    LLM_MAX_RETRY_WAIT_S: float = 10.0
    LLM_TIMEOUT_S: float = 45.0

    # Destructive admin endpoint POST /api/knowledge/delete-all (no auth in this app).
    ALLOW_KB_DELETE_ALL: bool = False
    # Uploads: PDFs with more pages are rejected (parsing is unbounded otherwise).
    MAX_PDF_PAGES: int = 200


settings = Settings()
