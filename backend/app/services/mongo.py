import threading

from pymongo import ASCENDING, DESCENDING, MongoClient
from pymongo.errors import OperationFailure

from app.core.config import settings

# Indexes the app's queries rely on: (collection, keys, options).
INDEXES: list[tuple[str, list[tuple[str, int]], dict]] = [
    # Per-session history (sorted by turn) and the per-turn idempotency lookups.
    # Unique: one message per (session, turn, role), so concurrent requests
    # can't insert the same turn twice (see routers/conversation.py).
    ("messages", [("session_id", ASCENDING), ("turn_index", ASCENDING), ("role", ASCENDING)],
     {"name": "session_turn_role", "unique": True}),
    # Escalation alerts across sessions, newest first.
    ("messages", [("role", ASCENDING), ("escalation_result.risk_level", ASCENDING), ("created_at", DESCENDING)],
     {"name": "alerts"}),
    # One report per session (reports are upserted by session_id).
    ("reports", [("session_id", ASCENDING)], {"name": "session_id", "unique": True}),
    ("reports", [("created_at", DESCENDING)], {"name": "created_at"}),
    # Recent sessions list.
    ("sessions", [("created_at", DESCENDING)], {"name": "created_at"}),
]


class MongoService:
    """MongoDB connection + collection access."""

    def __init__(self):
        self.client: MongoClient | None = None
        self.db = None
        self._lock = threading.Lock()

        # Collections (created/used as plain collections; schema enforced by app)
        self.sessions = None
        self.messages = None
        self.reports = None
        self.knowledge_docs = None
        # Replay mode: the parsed transcript + current step position per session_id.
        self.replay_transcripts = None

    def connect(self):
        # Locked so two threads can't each create a MongoClient on first use.
        if self.client is not None:
            return
        with self._lock:
            if self.client is not None:
                return
            client = MongoClient(settings.MONGODB_URI)
            # The database name comes from the URI (pymongo falls back to 'test').
            self.db = client.get_default_database()
            self.sessions = self.db["sessions"]
            self.messages = self.db["messages"]
            self.reports = self.db["reports"]
            self.knowledge_docs = self.db["knowledge_docs"]
            self.replay_transcripts = self.db["replay_transcripts"]
            self.client = client

            # Log WHICH database stores sessions so it can be found in Compass.
            print(f"[mongo] Writing to database '{self.db.name}' -> collection "
                  f"'sessions' ({self.sessions.name}). Look in '{self.db.name}' "
                  f"in MongoDB Compass to see your created sessions.")

    def log_mongo_connection(self):
        self.connect()
        try:
            # ping is cheap; proves connectivity
            self.client.admin.command("ping")
            print(f"[mongo] Connected successfully. DB={self.db.name}")
        except Exception as e:
            print(f"[mongo] Connection failed: {e}")
            raise

    def ensure_indexes(self) -> list[str]:
        """Create the indexes in INDEXES. Idempotent: existing indexes are left
        alone. Never raises: a failure (e.g. duplicate legacy rows blocking a
        unique index) is logged and the app keeps working without that index."""
        self.connect()
        created = []
        for collection, keys, options in INDEXES:
            try:
                created.append(self.db[collection].create_index(keys, **options))
            except OperationFailure as e:
                if options.get("unique") and getattr(e, "code", None) == 11000:
                    # Existing duplicate rows (legacy data) block the unique index.
                    # Keep the query speed-up with a non-unique index; turns stay
                    # protected by the atomic claim in routers/conversation.py.
                    # Data is never deleted here.
                    print(f"[mongo] Duplicate rows block unique index {options['name']} on {collection}; "
                          f"creating it non-unique. Remove the duplicates to enforce uniqueness.")
                    fallback = {k: v for k, v in options.items() if k != "unique"}
                    try:
                        created.append(self.db[collection].create_index(keys, **fallback))
                    except Exception as e2:
                        print(f"[mongo] Could not create index {options.get('name')} on {collection}: {e2}")
                elif options.get("unique") and getattr(e, "code", None) in (85, 86):
                    # A non-unique index with this name already exists (created by the
                    # fallback above on an earlier start): expected, keep it.
                    print(f"[mongo] Index {options['name']} on {collection} exists non-unique "
                          f"(duplicate legacy rows); keeping it.")
                else:
                    print(f"[mongo] Could not create index {options.get('name')} on {collection}: {e}")
            except Exception as e:  # pragma: no cover - defensive
                print(f"[mongo] Index {options.get('name')} on {collection} skipped: {type(e).__name__}: {e}")
        return created


mongo = MongoService()
