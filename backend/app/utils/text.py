"""Small text helpers for trimming knowledge-base excerpts without losing the relevant fact."""

from __future__ import annotations

import re

_STOP = {
    "a", "an", "and", "are", "as", "at", "be", "but", "by", "can", "do", "for", "from", "has", "have", "how",
    "i", "if", "in", "is", "it", "its", "me", "my", "no", "not", "of", "on", "or", "our", "so", "that", "the",
    "their", "them", "then", "there", "this", "to", "was", "we", "what", "when", "where", "which", "why",
    "will", "with", "you", "your", "yet", "still", "hasn", "hasnt", "isn", "dont", "didn", "after", "about",
    "please", "hi", "hello",
}

# Sentence ends, markdown headings and list bullets all start a new fragment.
_SPLIT_RE = re.compile(r"(?<=[.!?])\s+|\s+(?=#{1,6}\s)|\s+(?=[-*•]\s)|\n+")


def keywords(text: str) -> set[str]:
    words = re.findall(r"[a-z0-9₹]+", (text or "").lower())
    out = set()
    for w in words:
        if w in _STOP or len(w) < 3:
            continue
        out.add(w.rstrip("s") if len(w) > 4 else w)  # crude singular: refunds -> refund
    return out


def clean_markdown(text: str) -> str:
    """Drop bold markers and table separator rows; keep the words and numbers."""
    text = re.sub(r"\*\*|__", "", text or "")
    text = re.sub(r"\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?", " ", text)
    return re.sub(r"[ \t]{2,}", " ", text)


def fragments(text: str) -> list[str]:
    text = clean_markdown(text)
    return [f.strip(" -*•#").strip() for f in _SPLIT_RE.split(text) if f and f.strip(" -*•#").strip()]


def _score(fragment: str, query_words: set[str]) -> float:
    words = keywords(fragment)
    score = float(len(words & query_words))
    if re.search(r"\d", fragment):
        score += 0.5  # policy facts are usually numbers: timelines, limits, fees
    return score


def best_excerpt(text: str, query: str, limit: int = 700) -> str:
    """The run of consecutive fragments (<= limit chars) that best matches the query."""
    text = clean_markdown((text or "").strip())
    if len(text) <= limit:
        return text
    frags = fragments(text)
    if not frags:
        return text[:limit].rstrip() + "…"
    q = keywords(query)
    scores = [_score(f, q) for f in frags]
    best_start, best_end, best_score = 0, 0, -1.0
    for start in range(len(frags)):
        length, score, end = 0, 0.0, start
        while end < len(frags) and length + len(frags[end]) + 1 <= limit:
            length += len(frags[end]) + 1
            score += scores[end]
            end += 1
        if end == start:  # a single fragment longer than the limit
            end, score = start + 1, scores[start]
        if score > best_score:
            best_start, best_end, best_score = start, end, score
    excerpt = " ".join(frags[best_start:best_end])
    if len(excerpt) > limit:
        excerpt = excerpt[:limit].rsplit(" ", 1)[0]
    prefix = "… " if best_start > 0 else ""
    suffix = " …" if best_end < len(frags) else ""
    return f"{prefix}{excerpt}{suffix}"


def best_sentence(text: str, query: str, limit: int = 160) -> str:
    """The single fragment that best matches the query, shortened to limit chars."""
    frags = fragments(text)
    if not frags:
        return ""
    q = keywords(query)
    # Prefer informative fragments over bare headings.
    best = max(frags, key=lambda f: (_score(f, q), min(len(f), 120)))
    return best if len(best) <= limit else best[: limit - 1].rsplit(" ", 1)[0] + "…"
