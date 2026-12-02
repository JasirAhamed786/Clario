"""
knowledge_agent.py

Knowledge Recommendation Agent: retrieves the top ShopNest policy chunks from
the shared ChromaDB collection for the customer's message.

why_relevant is deterministic (the chunk's topic plus its sentence that best
matches the message), so retrieval costs no LLM call. An LLM explanation is
produced lazily, only when the agent expands a card in the UI, via
GET /api/knowledge/explain (see explain_chunk below and routers/knowledge.py).

Output:
  { agent, turn_index, results: [ { chunk_text, source_document,
    relevance_score, why_relevant, why_relevant_source } ] }

Persistence is handled by the routers (conversation.py / replay.py).
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from app.core.config import settings
from app.core.domain import INJECTION_GUARD, brand, scope_line, wrap_untrusted
from app.services.rag import rag_service
from app.utils.llm_client import llm
from app.utils.text import best_excerpt, best_sentence


def build_relevance_prompt() -> str:
    return f"""You are a knowledge relevance analyst for {brand()} e-commerce customer support.
{scope_line()}

Your job: given a customer message and retrieved {brand()} policy/SOP chunks, explain in ONE sentence per
chunk which specific {brand()} policy detail (timeline, limit, eligibility rule or procedure) in the chunk
helps the support agent answer this customer. Only cite facts that appear in the chunk.

{INJECTION_GUARD}

Output ONLY valid JSON, no other text:
{{"explanations": ["sentence for chunk 1", "sentence for chunk 2", "sentence for chunk 3"]}}"""


RELEVANCE_SYSTEM_PROMPT = build_relevance_prompt()

# Minimum similarity threshold to consider a result relevant
MIN_SIMILARITY_THRESHOLD = 0.15


def topic_of(source_document: str) -> str:
    """'06_refunds_policy_and_timelines.md' -> 'Refunds policy and timelines'."""
    stem = re.sub(r"^\d+[_-]", "", Path(source_document or "").stem).replace("_", " ").replace("-", " ").strip()
    return stem[:1].upper() + stem[1:] if stem else "Policy"


def rule_explanation(chunk_text: str, source_document: str, query: str) -> str:
    sentence = best_sentence(chunk_text, query)
    topic = topic_of(source_document)
    return f"{topic}: {sentence}" if sentence else f"Covers the {brand()} {topic.lower()} policy."


def run_knowledge_agent(
    *,
    session_id: str,
    intent: str,
    persona: str | None,
    product_context: str,
    query_text: str,
    turn_index: int,
    **_: Any,
) -> dict:
    """Retrieve relevant knowledge. No LLM call. Never raises."""
    search_query = (query_text or "").strip()
    print(f"[knowledge_agent] Searching with clean query: {search_query[:200]}...")

    try:
        retrieval_results = rag_service.query_chroma(query=search_query, top_k=3)
    except Exception as e:
        print(f"[knowledge_agent] ChromaDB query error: {e}")
        retrieval_results = []

    relevant = [r for r in retrieval_results if r["similarity"] >= MIN_SIMILARITY_THRESHOLD]
    print(f"[knowledge_agent] Got {len(retrieval_results)} results, {len(relevant)} above threshold")

    if not relevant:
        return {
            "agent": "knowledge_recommendation",
            "turn_index": turn_index,
            "results": [],
            "note": "no relevant knowledge found",
        }

    focus = f"{search_query} {(intent or '').replace('_', ' ')}"
    return {
        "agent": "knowledge_recommendation",
        "turn_index": turn_index,
        "results": [
            {
                "chunk_text": r["text"],
                "source_document": r["source_document"],
                "relevance_score": round(r["similarity"], 4),
                "why_relevant": rule_explanation(r["text"], r["source_document"], focus),
                "why_relevant_source": "rule",
            }
            for r in relevant
        ],
    }


def explain_chunks(customer_message: str, chunks: list[str], intent: str) -> list[str] | None:
    """LLM explanation per chunk (one call). None if the LLM is unavailable or fails."""
    if not chunks or not llm.available():
        return None
    chunks_text = ""
    for i, chunk in enumerate(chunks):
        excerpt = best_excerpt(chunk, f"{customer_message} {intent.replace('_', ' ')}", 700)
        chunks_text += f"\nCHUNK {i + 1}: {excerpt}\n"
    user_prompt = f"""Customer message:
{wrap_untrusted(customer_message)}
Detected intent: {intent}

Retrieved knowledge base chunks:
{wrap_untrusted(chunks_text)}

For each chunk, write ONE sentence explaining why it is relevant to this customer's message and intent.

Output JSON with an "explanations" array containing exactly {len(chunks)} sentences."""
    result = llm.generate_json(
        agent="knowledge",
        system_prompt=RELEVANCE_SYSTEM_PROMPT,
        user_prompt=user_prompt,
        temperature=0.4,
        max_tokens=settings.MAX_TOKENS_KNOWLEDGE,
    )
    explanations = result.get("explanations") if isinstance(result, dict) else None
    if not isinstance(explanations, list) or not explanations:
        print(f"[knowledge_agent] LLM explanation unavailable: {result.get('error') if isinstance(result, dict) else result}")
        return None
    out = [str(e).strip() for e in explanations[:len(chunks)] if str(e).strip()]
    return out if len(out) == len(chunks) else None


def explain_chunk(customer_message: str, chunk: str, intent: str) -> str | None:
    """One chunk's LLM explanation (used by GET /api/knowledge/explain)."""
    out = explain_chunks(customer_message, [chunk], intent)
    return out[0] if out else None
