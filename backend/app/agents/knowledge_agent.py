"""
knowledge_agent.py

Knowledge Recommendation Agent (ChromaDB retrieval + Gemini explanations)

Replaces the Milestone 1 stub with a real implementation:

Input:
  - Latest customer message
  - Intent from Agent #2 (Intent & Sentiment)
  - Product/service context

Behavior:
  - Queries the SHARED ChromaDB collection for top 3 most relevant
    knowledge base chunks across ALL uploaded documents
  - Uses Gemini to briefly explain WHY each chunk is relevant
    (1 sentence per chunk)
  - Includes source_document metadata in the output
  - Returns "no relevant knowledge found" if no good match exists

Output:
  { results: [ { chunk_text: string, source_document: string,
    relevance_score: number, why_relevant: string } ] }

Saves result to MongoDB message's knowledge_result field.
"""

from __future__ import annotations

import datetime as dt
from typing import Any
from uuid import uuid4

from app.core.config import settings
from app.core.domain import INJECTION_GUARD, brand, scope_line, wrap_untrusted
from app.services.mongo import mongo
from app.services.rag import rag_service
from app.utils.llm_client import gemini_client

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
    """Run knowledge recommendation.

    Queries the shared ChromaDB collection and uses Gemini to explain
    relevance. If no API keys are available, falls back to direct retrieval.

    Args:
        session_id: The current session ID.
        intent: The classified intent from the Intent & Sentiment Agent.
        persona: Customer persona (unused for retrieval, kept for API compat).
        product_context: Product/service context.
        query_text: The latest customer message.
        turn_index: Current turn index.

    Returns:
        dict with keys: agent, turn_index, results (list of dicts).
    """
    mongo.connect()

    # Use clean natural language query — no intent/product prefix pollution
    search_query = query_text.strip()

    print(f"[knowledge_agent] Searching with clean query: {search_query[:200]}...")

    # Query the shared ChromaDB collection
    try:
        retrieval_results = rag_service.query_chroma(
            query=search_query,
            top_k=3,
        )
    except Exception as e:
        print(f"[knowledge_agent] ChromaDB query error: {e}")
        retrieval_results = []

    print(f"[knowledge_agent] Got {len(retrieval_results)} results from ChromaDB")

    # Filter out low-similarity results
    relevant_results = [
        r for r in retrieval_results
        if r["similarity"] >= MIN_SIMILARITY_THRESHOLD
    ]

    if not relevant_results:
        print("[knowledge_agent] No relevant knowledge found (below threshold or empty)")

        result = {
            "agent": "knowledge_recommendation",
            "turn_index": turn_index,
            "results": [],
            "note": "no relevant knowledge found",
        }

        # Persistence is handled by the routers (conversation.py / replay.py),
        # which know the correct message document for this result.
        return result

    # Use Gemini to explain relevance of each result
    explanations = _generate_explanations(
        customer_message=query_text,
        chunks=[r["text"] for r in relevant_results],
        intent=intent,
    )

    # Build the output
    out_results = []
    for i, r in enumerate(relevant_results):
        out_results.append({
            "chunk_text": r["text"],
            "source_document": r["source_document"],
            "relevance_score": round(r["similarity"], 4),
            "why_relevant": explanations[i] if i < len(explanations) else "Matches the customer's query topic.",
        })

    result = {
        "agent": "knowledge_recommendation",
        "turn_index": turn_index,
        "results": out_results,
    }

    return result


def _generate_explanations(
    customer_message: str,
    chunks: list[str],
    intent: str,
) -> list[str]:
    """Use Gemini to generate brief explanations for each chunk.

    Falls back to generic explanations if Gemini is unavailable.
    """
    if not chunks:
        return []

    # If Gemini is not configured, use generic explanations
    if not gemini_client.api_key:
        print("[knowledge_agent] WARNING: GEMINI_API_KEY not set. Using generic explanations.")
        return [
            f"Covers the {brand()} policy for this {intent.replace('_', ' ')} query.",
            "Contains related information that may help address this inquiry.",
            "Offers supplementary details that could be useful for this topic.",
        ][:len(chunks)]

    # Build the prompt for Gemini
    chunks_text = ""
    for i, chunk in enumerate(chunks):
        # Truncate long chunks
        truncated = chunk[:500] + "..." if len(chunk) > 500 else chunk
        chunks_text += f"\nCHUNK {i + 1}: {truncated}\n"

    user_prompt = f"""Customer message:
{wrap_untrusted(customer_message)}
Detected intent: {intent}

Retrieved knowledge base chunks:
{chunks_text}

For each chunk, write ONE sentence explaining why it is relevant to this customer's message and intent.

Output JSON with an "explanations" array containing exactly {len(chunks)} sentences."""

    try:
        result = gemini_client.generate_json(
            model=settings.GEMINI_KNOWLEDGE_MODEL,
            system_prompt=RELEVANCE_SYSTEM_PROMPT,
            user_prompt=user_prompt,
            temperature=0.4,
            max_tokens=settings.MAX_TOKENS_KNOWLEDGE,
            agent="knowledge",
        )

        if isinstance(result, dict) and "explanations" in result:
            explanations = result["explanations"]
            # Ensure we have the right number of explanations
            if len(explanations) < len(chunks):
                # Pad with generic explanations
                generic = [
                    "This chunk is relevant because it addresses the core topic of the customer's inquiry.",
                    "Contains information that could help resolve the customer's concern.",
                    "Provides supplementary details relevant to this type of issue.",
                ]
                explanations.extend(generic[:len(chunks) - len(explanations)])
            return explanations[:len(chunks)]
        else:
            print(f"[knowledge_agent] Gemini returned unexpected format: {result}")
    except Exception as e:
        print(f"[knowledge_agent] Gemini explanation error: {e}")

    # Fallback generic explanations
    return [
        "This knowledge base entry addresses the customer's topic and provides relevant guidance.",
        "Contains information related to the customer's situation that may be helpful.",
        "Offers supplementary context that could assist in handling this type of inquiry.",
    ][:len(chunks)]



