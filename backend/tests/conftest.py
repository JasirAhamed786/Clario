"""
Pytest configuration: every test runs offline.

- Groq/Gemini keys are blanked, so agents take their fallback paths unless a
  test explicitly patches a client.
- MONGODB_URI points at an unroutable dummy and tests replace collections with
  in-memory fakes, so Atlas is never contacted.
- chromadb and sentence_transformers are stubbed before app.services.rag is
  imported, so no model download and no access to backend/chroma_data.
"""

from __future__ import annotations

import os
import sys
import types
from pathlib import Path
from unittest.mock import MagicMock

# Must run before any `app.*` import (pydantic-settings: env beats .env file).
os.environ["MONGODB_URI"] = "mongodb://127.0.0.1:1/clario_pytest_offline"
os.environ["GROQ_API_KEY"] = ""
os.environ["GEMINI_API_KEY"] = ""

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

# Live/manual script that needs real Atlas + API keys: never collect it.
collect_ignore = ["test_milestone2.py"]


def _stub_vector_libs() -> None:
    chromadb = types.ModuleType("chromadb")
    chromadb.PersistentClient = MagicMock(name="PersistentClient")
    config = types.ModuleType("chromadb.config")
    config.Settings = MagicMock(name="ChromaSettings")
    chromadb.config = config
    st = types.ModuleType("sentence_transformers")
    st.SentenceTransformer = MagicMock(name="SentenceTransformer")
    sys.modules.setdefault("chromadb", chromadb)
    sys.modules.setdefault("chromadb.config", config)
    sys.modules.setdefault("sentence_transformers", st)


_stub_vector_libs()
