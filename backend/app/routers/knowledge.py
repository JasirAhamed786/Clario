"""
knowledge.py

Milestone 2 — Refactored for SHARED ChromaDB collection.

Upload endpoint now stores all documents into the single shared collection
with metadata tagging. Query endpoint uses the shared collection by default
with optional metadata filtering.

Milestone 1 functionality (Session Config, Knowledge Base upload, RAG test
query) is preserved and improved.
"""

from __future__ import annotations

import datetime as dt
import re
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel

from app.agents.knowledge_agent import explain_chunk
from app.core.config import settings
from app.services.mongo import mongo
from app.services.rag import rag_service
from app.utils.timeutil import utcnow

router = APIRouter(tags=["knowledge"])


def safe_filename(name: str | None) -> str:
    """Base name only, safe characters, bounded length (it becomes Chroma IDs/metadata)."""
    base = Path((name or "").replace("\\", "/")).name
    stem, suffix = Path(base).stem, Path(base).suffix.lower()
    stem = re.sub(r"[^A-Za-z0-9._ -]+", "_", stem).strip(" ._") or "upload"
    return f"{stem[:100]}{suffix}"


class KnowledgeExplainResponse(BaseModel):
    why_relevant: str
    source: str  # "llm" or "rule"
    cached: bool


@router.get("/knowledge/explain", response_model=KnowledgeExplainResponse)
def explain_knowledge(
    session_id: str,
    turn_index: int,
    index: int = Query(..., ge=0),
):
    """LLM explanation of why one recommended chunk is relevant, generated only
    when the agent expands that card. Cached on the message, so it is generated
    at most once per card. Falls back to the rule-based explanation."""
    mongo.connect()
    doc = mongo.messages.find_one({
        "session_id": session_id, "role": "customer", "knowledge_result.turn_index": turn_index,
    })
    if not doc:
        raise HTTPException(status_code=404, detail="No knowledge results for this turn")
    results = (doc.get("knowledge_result") or {}).get("results") or []
    if index >= len(results):
        raise HTTPException(status_code=404, detail="No such knowledge result")
    item = results[index]
    if item.get("why_relevant_llm"):
        return KnowledgeExplainResponse(why_relevant=item["why_relevant_llm"], source="llm", cached=True)

    intent = (doc.get("intent_sentiment_result") or {}).get("intent") or ""
    text = explain_chunk(doc.get("content", ""), item.get("chunk_text", ""), intent)
    if not text:
        return KnowledgeExplainResponse(why_relevant=item.get("why_relevant", ""), source="rule", cached=False)
    mongo.messages.update_one(
        {"_id": doc["_id"]}, {"$set": {f"knowledge_result.results.{index}.why_relevant_llm": text}}
    )
    return KnowledgeExplainResponse(why_relevant=text, source="llm", cached=False)

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB


class KnowledgeQueryRequest(BaseModel):
    query: str
    top_k: int = 3
    filter_source_document: str | None = None
    filter_category: str | None = None


class KnowledgeResult(BaseModel):
    text: str
    similarity: float
    source_document: str
    chunk_index: int
    upload_date: str


class KnowledgeQueryResponse(BaseModel):
    results: list[KnowledgeResult]
    total_chunks_in_collection: int


class UploadResponse(BaseModel):
    filename: str
    chunk_count: int
    total_chunks_in_collection: int
    chroma_collection_id: str


class CollectionStatsResponse(BaseModel):
    collection_name: str
    total_chunks: int
    embedding_model: str


@router.post("/knowledge/upload", response_model=UploadResponse)
def upload_knowledge(
    file: UploadFile = File(...),
    persona: str | None = Form(default=None),
):
    """Upload a document to the SHARED knowledge base collection.

    All documents are stored in a single ChromaDB collection with metadata
    tags (source_document, chunk_index, upload_date) for provenance tracking.
    """
    mongo.connect()

    filename = safe_filename(file.filename)
    suffix = Path(filename).suffix.lower()

    if suffix not in [".pdf", ".txt", ".md"]:
        raise HTTPException(status_code=400, detail="Only PDF, .txt, and .md files are supported")

    raw_bytes = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File too large: the limit is 10 MB")
    try:
        text = rag_service.extract_text_from_bytes(raw_bytes, suffix=suffix)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Could not read file: {e}")
    if not text.strip():
        raise HTTPException(status_code=400, detail="Uploaded file contained no extractable text")

    chunks = rag_service.chunk_text(text)
    if not chunks:
        raise HTTPException(status_code=400, detail="Uploaded file contained no extractable text")
    embeddings = rag_service.embed_chunks(chunks)

    chunk_count = rag_service.store_in_chroma(
        filename=filename,
        chunks=chunks,
        embeddings=embeddings,
    )

    now = utcnow()
    # Re-uploading a file replaces its chunks (see store_in_chroma), so keep
    # one knowledge_docs record per filename as well.
    mongo.knowledge_docs.update_one(
        {"filename": filename},
        {
            "$set": {"filename": filename, "upload_date": now, "chunk_count": chunk_count,
                     "persona": persona, "source": "upload"},
            "$setOnInsert": {"_id": str(uuid4())},
        },
        upsert=True,
    )

    stats = rag_service.get_collection_stats()

    return UploadResponse(
        filename=filename,
        chunk_count=chunk_count,
        total_chunks_in_collection=stats["total_chunks"],
        chroma_collection_id=settings.CHROMA_COLLECTION_NAME,
    )


@router.post("/knowledge/query", response_model=KnowledgeQueryResponse)
def query_knowledge(req: KnowledgeQueryRequest):
    """Query the SHARED knowledge base collection with optional metadata filters.

    If filter_source_document is provided, only chunks from that document
    are searched. Otherwise, search across ALL uploaded documents.
    """
    mongo.connect()

    if not req.query.strip():
        raise HTTPException(status_code=400, detail="query must not be empty")

    # Build optional metadata filter
    filter_metadata = None
    if req.filter_category:
        # No category metadata is stored, so this filter could never match.
        raise HTTPException(status_code=400, detail="filter_category is not supported; use filter_source_document")
    if req.filter_source_document:
        filter_metadata = {"source_document": req.filter_source_document}

    results = rag_service.query_chroma(
        query=req.query,
        top_k=req.top_k,
        filter_metadata=filter_metadata,
    )

    stats = rag_service.get_collection_stats()

    return KnowledgeQueryResponse(
        results=[
            KnowledgeResult(
                text=r["text"],
                similarity=float(r["similarity"]),
                source_document=r["source_document"],
                chunk_index=r["chunk_index"],
                upload_date=r["upload_date"],
            )
            for r in results
        ],
        total_chunks_in_collection=stats["total_chunks"],
    )


class KnowledgeDocument(BaseModel):
    filename: str
    chunk_count: int
    upload_date: str
    source: str | None = None


class KnowledgeDocumentsResponse(BaseModel):
    documents: list[KnowledgeDocument]
    total_chunks_in_collection: int


@router.get("/knowledge/documents", response_model=KnowledgeDocumentsResponse)
def list_knowledge_documents():
    """List every document in the knowledge base (ShopNest pack + uploads)."""
    mongo.connect()
    docs = mongo.knowledge_docs.find().sort("filename", 1)
    out = []
    for d in docs:
        ud = d.get("upload_date")
        out.append(KnowledgeDocument(
            filename=d.get("filename", ""),
            chunk_count=int(d.get("chunk_count", 0) or 0),
            upload_date=ud.isoformat() if isinstance(ud, dt.datetime) else str(ud or ""),
            source=d.get("source"),
        ))
    return KnowledgeDocumentsResponse(
        documents=out, total_chunks_in_collection=rag_service.get_collection_stats()["total_chunks"],
    )


@router.get("/knowledge/stats", response_model=CollectionStatsResponse)
def get_knowledge_stats():
    """Get statistics about the knowledge base collection."""
    stats = rag_service.get_collection_stats()
    return CollectionStatsResponse(**stats)


@router.post("/knowledge/delete-all")
def delete_all_knowledge():
    """Delete all knowledge base data and recreate the collection.

    The app has no authentication, so this destructive endpoint is disabled
    unless ALLOW_KB_DELETE_ALL=true (use scripts/seed_ecommerce_kb --reset
    for routine resets)."""
    if not settings.ALLOW_KB_DELETE_ALL:
        raise HTTPException(status_code=403, detail="Disabled. Set ALLOW_KB_DELETE_ALL=true to enable this endpoint.")
    rag_service.delete_collection()
    mongo.connect()
    mongo.knowledge_docs.delete_many({})
    return {"status": "deleted", "message": "All knowledge base data deleted. Collection recreated."}

