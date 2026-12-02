"""
kb_seed.py

Seeds the ShopNest e-commerce knowledge pack (knowledge_base/ecommerce/*.md)
into the shared Chroma collection and records each file in knowledge_docs.

Used by backend/scripts/seed_ecommerce_kb.py and by the startup auto-seed.
--reset clears ONLY the Chroma collection and the knowledge_docs collection.
"""

from __future__ import annotations

from pathlib import Path
from uuid import uuid4

from app.core.config import settings
from app.utils.timeutil import utcnow

REPO_ROOT = Path(__file__).resolve().parents[3]
KB_DIR = REPO_ROOT / "knowledge_base" / "ecommerce"


def kb_files(kb_dir: Path = KB_DIR) -> list[Path]:
    """Policy files to ingest: every .md except README (transcripts live in a subfolder)."""
    return sorted(p for p in kb_dir.glob("*.md") if p.name.lower() != "readme.md")


def safety_banner() -> dict[str, str]:
    """Database name + Chroma folder. Never prints the URI, user or password."""
    from app.services.mongo import mongo

    mongo.connect()
    return {
        "database": mongo.db.name,
        "chroma_dir": str(Path(settings.CHROMA_PERSIST_DIR).resolve()),
        "collection": settings.CHROMA_COLLECTION_NAME,
    }


def reset_knowledge() -> None:
    """Clear the Chroma collection and knowledge_docs. Touches nothing else."""
    from app.services.mongo import mongo
    from app.services.rag import rag_service

    mongo.connect()
    rag_service.delete_collection()
    mongo.knowledge_docs.delete_many({})


def seed(reset: bool = False, kb_dir: Path = KB_DIR) -> dict[str, int]:
    from app.services.mongo import mongo
    from app.services.rag import rag_service

    mongo.connect()
    if reset:
        reset_knowledge()

    counts: dict[str, int] = {}
    for path in kb_files(kb_dir):
        text = path.read_text(encoding="utf-8")
        chunks = rag_service.chunk_text(text)
        if not chunks:
            counts[path.name] = 0
            continue
        n = rag_service.store_in_chroma(path.name, chunks, rag_service.embed_chunks(chunks))
        mongo.knowledge_docs.update_one(
            {"filename": path.name},
            {
                "$set": {"filename": path.name, "upload_date": utcnow(),
                         "chunk_count": n, "source": "shopnest_pack"},
                "$setOnInsert": {"_id": str(uuid4())},
            },
            upsert=True,
        )
        counts[path.name] = n
    return counts


def seed_if_empty() -> None:
    from app.services.rag import rag_service

    if rag_service.shared_collection.count() > 0:
        print("[kb_seed] Knowledge collection already populated; auto-seed not needed.")
        return
    info = safety_banner()
    print(f"[kb_seed] Collection empty: auto-seeding ShopNest pack into DB '{info['database']}', "
          f"Chroma '{info['chroma_dir']}'")
    counts = seed(reset=False)
    print(f"[kb_seed] Seeded {len(counts)} files, {sum(counts.values())} chunks.")
