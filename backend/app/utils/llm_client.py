"""
llm_client.py

Groq and Gemini clients used by every agent.

- One SDK client per provider, created lazily and reused (connection reuse).
- One retry layer: the SDKs' own retries are disabled; rate limits (429) are
  retried here, honouring the server's retry-after, with the total wait per
  call capped at LLM_MAX_RETRY_WAIT_S.
- gpt-oss models get a reasoning_effort; Gemini is asked for JSON output.
- Groq "json_validate_failed" (output cut off by max_tokens) is retried once
  with low reasoning effort.
- Every provider call is reported to CALL_HOOKS and logged in one line
  (provider, model, agent, latency, tokens, remaining quota when known).
- generate_json never raises: it returns {"error": ...} and agents fall back.
"""

from __future__ import annotations

import json
import re
import threading
import time
from typing import Any, Callable, Generator

from app.core.config import settings


class LLMError(Exception):
    """Base exception for LLM client errors."""


class RateLimitError(LLMError):
    """429 / quota / overload: worth retrying (here or on another provider)."""

    def __init__(self, message: str, retry_after: float | None = None):
        super().__init__(message)
        self.retry_after = retry_after


class JSONParseError(LLMError):
    """The model returned text that is not valid JSON."""


class JSONValidateError(LLMError):
    """Groq json_validate_failed: the JSON was cut off (usually by max_tokens)."""


# Observability: each hook receives one dict per provider call. Used by the
# profiler and tests; hooks must never break a call.
CALL_HOOKS: list[Callable[[dict[str, Any]], None]] = []


def _emit(event: dict[str, Any]) -> None:
    for hook in list(CALL_HOOKS):
        try:
            hook(event)
        except Exception:
            pass
    tokens = ""
    if event.get("prompt_tokens") is not None:
        tokens = f" in={event['prompt_tokens']} out={event.get('completion_tokens')}"
        if event.get("reasoning_tokens"):
            tokens += f" (reasoning {event['reasoning_tokens']})"
    quota = f" tpm_remaining={event['remaining_tokens']}" if event.get("remaining_tokens") else ""
    status = f" ERROR {event['error']}" if event.get("error") else ""
    print(f"[llm] {event['provider']} {event['model']} agent={event.get('agent') or '-'} "
          f"{event['seconds']:.2f}s{tokens}{quota}{status}")


def _retry_with_backoff(
    func: Callable[[], Any],
    max_retries: int | None = None,
    base_delay: float | None = None,
    max_wait: float | None = None,
) -> Any:
    """Retry func on RateLimitError. Waits the server's retry-after when given,
    else exponential backoff; gives up once the total wait would exceed max_wait."""
    max_retries = settings.MAX_RETRIES if max_retries is None else max_retries
    base_delay = settings.RETRY_BASE_DELAY if base_delay is None else base_delay
    max_wait = settings.LLM_MAX_RETRY_WAIT_S if max_wait is None else max_wait

    waited = 0.0
    attempt = 0
    while True:
        try:
            return func()
        except RateLimitError as e:
            delay = e.retry_after if e.retry_after is not None else base_delay * (2 ** attempt)
            if attempt >= max_retries or waited + delay > max_wait:
                raise
            print(f"[llm_client] Rate limited. Retrying in {delay:.1f}s (attempt {attempt + 1}/{max_retries})...")
            time.sleep(delay)
            waited += delay
            attempt += 1


def _parse_json_response(text: str) -> dict[str, Any]:
    """Parse JSON from an LLM response, tolerant of markdown fences and prose."""
    if not text:
        return {}
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned).strip()
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        pass
    match = re.search(r"(\{.*\})", cleaned, re.DOTALL)
    if match:
        try:
            return json.loads(match.group(1))
        except json.JSONDecodeError:
            pass
    raise JSONParseError(f"Failed to parse JSON response. Raw text snippet: {cleaned[:500]}")


def _float_or_none(value: Any) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _supports_reasoning_effort(model: str) -> bool:
    return "gpt-oss" in (model or "")


class GroqClient:
    """Client for the Groq API."""

    provider = "groq"

    def __init__(self):
        self.api_key = settings.GROQ_API_KEY
        self._client = None
        self._lock = threading.Lock()
        if not self.api_key:
            print("[GroqClient] WARNING: GROQ_API_KEY not set. Agents will use their fallbacks.")

    def _get_client(self):
        """Create the SDK client once (thread-safe) and reuse it."""
        if self._client is None:
            with self._lock:
                if self._client is None:
                    from groq import Groq

                    # max_retries=0: retries happen in exactly one place (_retry_with_backoff).
                    self._client = Groq(api_key=self.api_key, max_retries=0, timeout=settings.LLM_TIMEOUT_S)
        return self._client

    def _complete(
        self,
        *,
        model: str,
        messages: list[dict[str, str]],
        temperature: float,
        max_tokens: int,
        json_mode: bool,
        reasoning_effort: str | None,
        agent: str,
    ) -> str:
        """One API call. Raises RateLimitError / JSONValidateError / LLMError."""
        if not self.api_key:
            raise LLMError("GROQ_API_KEY not configured")
        kwargs: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if json_mode:
            kwargs["response_format"] = {"type": "json_object"}
        if reasoning_effort and _supports_reasoning_effort(model):
            kwargs["reasoning_effort"] = reasoning_effort

        event: dict[str, Any] = {"provider": self.provider, "model": model, "agent": agent,
                                 "reasoning_effort": kwargs.get("reasoning_effort"), "max_tokens": max_tokens}
        start = time.perf_counter()
        try:
            raw = self._get_client().chat.completions.with_raw_response.create(**kwargs)
            response = raw.parse()
            usage = getattr(response, "usage", None)
            details = getattr(usage, "completion_tokens_details", None)
            event.update(
                prompt_tokens=getattr(usage, "prompt_tokens", None),
                completion_tokens=getattr(usage, "completion_tokens", None),
                reasoning_tokens=getattr(details, "reasoning_tokens", None) if details else None,
                remaining_tokens=raw.headers.get("x-ratelimit-remaining-tokens"),
            )
            content = response.choices[0].message.content
            if not content:
                raise LLMError("Empty response from Groq")
            return content
        except LLMError as e:
            event["error"] = str(e)[:160]
            raise
        except Exception as e:
            event["error"] = f"{type(e).__name__}: {str(e)[:160]}"
            raise self._classify(e) from e
        finally:
            event["seconds"] = time.perf_counter() - start
            _emit(event)

    @staticmethod
    def _classify(e: Exception) -> LLMError:
        text = str(e).lower()
        status = getattr(e, "status_code", None)
        if status == 429 or "rate limit" in text or "429" in text:
            headers = getattr(getattr(e, "response", None), "headers", None) or {}
            return RateLimitError(f"Groq rate limited: {e}", _float_or_none(headers.get("retry-after")))
        if "json_validate_failed" in text:
            return JSONValidateError(f"Groq json_validate_failed: {e}")
        if status in (500, 502, 503) or "overloaded" in text or "unavailable" in text:
            return RateLimitError(f"Groq unavailable: {e}")
        return LLMError(f"Groq API error: {e}")

    def call_json(
        self,
        *,
        model: str,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.7,
        max_tokens: int = 1024,
        reasoning_effort: str | None = None,
        agent: str = "",
        retry_rate_limits: bool = True,
    ) -> dict[str, Any]:
        """Return parsed JSON. Raises RateLimitError / LLMError (incl. JSON errors)."""
        messages = [{"role": "system", "content": system_prompt}, {"role": "user", "content": user_prompt}]

        def once(effort: str | None, cap: int) -> str:
            call = lambda: self._complete(model=model, messages=messages, temperature=temperature,  # noqa: E731
                                          max_tokens=cap, json_mode=True, reasoning_effort=effort, agent=agent)
            return _retry_with_backoff(call) if retry_rate_limits else call()

        try:
            text = once(reasoning_effort, max_tokens)
        except JSONValidateError:
            # Output cut off (usually reasoning ate the budget): one retry with low effort.
            print(f"[GroqClient] json_validate_failed for {agent or model}; retrying once with low reasoning effort")
            text = once("low", max_tokens)
        return _parse_json_response(text)

    def generate_json(
        self,
        model: str,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.7,
        max_tokens: int = 1024,
        reasoning_effort: str | None = None,
        agent: str = "",
    ) -> dict[str, Any]:
        """Always returns a dict; {"error": ...} on any failure."""
        try:
            return self.call_json(model=model, system_prompt=system_prompt, user_prompt=user_prompt,
                                  temperature=temperature, max_tokens=max_tokens,
                                  reasoning_effort=reasoning_effort, agent=agent)
        except RateLimitError as e:
            print(f"[GroqClient] Rate limit error in generate_json (model={model}): {e}")
            return {"error": f"rate_limited: {e}"}
        except JSONParseError as e:
            print(f"[GroqClient] JSON parse error: {e}")
            return {"error": "json_parse_failed"}
        except LLMError as e:
            print(f"[GroqClient] API error in generate_json (model={model}): {e}")
            return {"error": f"llm_error: {e}"}
        except Exception as e:
            print(f"[GroqClient] Unexpected error in generate_json (model={model}): {type(e).__name__}: {e}")
            return {"error": f"unexpected_error: {e}"}

    def generate_stream(self, model: str, system_prompt: str, user_prompt: str, temperature: float = 0.7, max_tokens: int = 2048) -> Generator[str, None, None]:
        if not self.api_key:
            yield "[ERROR: GROQ_API_KEY not configured]"
            return
        try:
            stream = self._get_client().chat.completions.create(
                model=model, messages=[{"role": "system", "content": system_prompt}, {"role": "user", "content": user_prompt}],
                temperature=temperature, max_tokens=max_tokens, stream=True,
            )
            for chunk in stream:
                delta = chunk.choices[0].delta
                if delta and delta.content:
                    yield delta.content
        except Exception as e:
            yield f"[Stream error: {e}]"


_GEMINI_RETRY_RE = re.compile(r"retry(?:Delay)?['\"]?\s*[:=]?\s*['\"]?(\d+(?:\.\d+)?)s", re.IGNORECASE)


class GeminiClient:
    """Client for the Google Gemini API."""

    provider = "gemini"

    def __init__(self):
        self.api_key = settings.GEMINI_API_KEY
        self._client = None
        self._lock = threading.Lock()
        if not self.api_key:
            print("[GeminiClient] WARNING: GEMINI_API_KEY not set. Agents will use their fallbacks.")

    def _get_client(self):
        """Create the SDK client once (thread-safe) and reuse it."""
        if self._client is None:
            with self._lock:
                if self._client is None:
                    from google import genai
                    from google.genai import types

                    self._client = genai.Client(
                        api_key=self.api_key,
                        # No SDK-level retries: _retry_with_backoff is the only retry layer.
                        http_options=types.HttpOptions(timeout=int(settings.LLM_TIMEOUT_S * 1000)),
                    )
        return self._client

    @staticmethod
    def _classify(e: Exception) -> LLMError:
        text = str(e)
        low = text.lower()
        code = getattr(e, "code", None)
        if code == 429 or any(k in low for k in ("429", "rate limit", "resource_exhausted", "quota")):
            m = _GEMINI_RETRY_RE.search(text)
            # Gemini sends no quota headers; the 429 body names the exhausted quota
            # (e.g. ...PerMinute... / ...PerDay...) and its limit. Surface it in logs.
            qid = re.search(r"'quotaId': '([^']+)'", text)
            qval = re.search(r"'quotaValue': '([^']+)'", text)
            quota = f" quota={qid.group(1)} limit={qval.group(1) if qval else '?'}" if qid else ""
            return RateLimitError(f"Gemini rate limited:{quota} {text[:300]}", float(m.group(1)) if m else None)
        if code in (500, 502, 503, 504) or any(k in low for k in ("503", "unavailable", "overloaded")):
            return RateLimitError(f"Gemini unavailable: {text[:300]}")
        return LLMError(f"Gemini API error: {text[:300]}")

    # Gemini "flash"/"pro" models think by default, and thinking tokens count
    # against max_output_tokens (a 1,000-token cap was eaten by ~950 thinking
    # tokens, truncating the JSON). Map reasoning_effort to a thinking budget
    # and add it on top of the answer's cap. "lite" models don't think by
    # default and reject a budget of 0, so they get no thinking config.
    _THINKING_BUDGET = {"low": 0, "medium": 1024, "high": 4096}

    def _thinking_budget(self, model: str, reasoning_effort: str | None) -> int | None:
        if "lite" in (model or "") or not reasoning_effort:
            return None
        return self._THINKING_BUDGET.get(reasoning_effort)

    def _complete(self, *, model: str, system_prompt: str, user_prompt: str, temperature: float,
                  max_tokens: int, agent: str, reasoning_effort: str | None = None) -> str:
        if not self.api_key:
            raise LLMError("GEMINI_API_KEY not configured")
        from google.genai import types

        budget = self._thinking_budget(model, reasoning_effort)
        event: dict[str, Any] = {"provider": self.provider, "model": model, "agent": agent, "max_tokens": max_tokens,
                                 "reasoning_effort": reasoning_effort if budget is not None else None}
        start = time.perf_counter()
        try:
            extra: dict[str, Any] = {}
            if budget is not None:
                extra["thinking_config"] = types.ThinkingConfig(thinking_budget=budget)
            response = self._get_client().models.generate_content(
                model=model,
                contents=user_prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_prompt or None,
                    temperature=temperature,
                    max_output_tokens=max_tokens + (budget or 0),
                    response_mime_type="application/json",
                    **extra,
                ),
            )
            um = getattr(response, "usage_metadata", None)
            event.update(
                prompt_tokens=getattr(um, "prompt_token_count", None),
                completion_tokens=getattr(um, "candidates_token_count", None),
                reasoning_tokens=getattr(um, "thoughts_token_count", None),
            )
            # Join text parts directly (avoids the SDK warning about thought_signature parts).
            parts = []
            for cand in (getattr(response, "candidates", None) or [])[:1]:
                for part in (getattr(getattr(cand, "content", None), "parts", None) or []):
                    if getattr(part, "text", None) and not getattr(part, "thought", False):
                        parts.append(part.text)
            text = "".join(parts)
            if not text:
                raise LLMError("Empty response from Gemini")
            return text
        except LLMError as e:
            event["error"] = str(e)[:160]
            raise
        except Exception as e:
            event["error"] = f"{type(e).__name__}: {str(e)[:160]}"
            raise self._classify(e) from e
        finally:
            event["seconds"] = time.perf_counter() - start
            _emit(event)

    def call_json(
        self,
        *,
        model: str,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.7,
        max_tokens: int = 1024,
        reasoning_effort: str | None = None,  # mapped to a thinking budget (see _thinking_budget)
        agent: str = "",
        retry_rate_limits: bool = True,
    ) -> dict[str, Any]:
        """Return parsed JSON. Raises RateLimitError / LLMError (incl. JSON errors)."""
        call = lambda: self._complete(model=model, system_prompt=system_prompt, user_prompt=user_prompt,  # noqa: E731
                                      temperature=temperature, max_tokens=max_tokens, agent=agent,
                                      reasoning_effort=reasoning_effort)
        text = _retry_with_backoff(call) if retry_rate_limits else call()
        return _parse_json_response(text)

    def generate_json(
        self,
        model: str,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.7,
        max_tokens: int = 1024,
        reasoning_effort: str | None = None,
        agent: str = "",
    ) -> dict[str, Any]:
        """Always returns a dict; {"error": ...} on any failure."""
        if not self.api_key:
            print("[GeminiClient] WARNING: GEMINI_API_KEY not set. Returning mock.")
            return {"error": "GEMINI_API_KEY not configured", "mock": True}
        try:
            return self.call_json(model=model, system_prompt=system_prompt, user_prompt=user_prompt,
                                  temperature=temperature, max_tokens=max_tokens, agent=agent,
                                  reasoning_effort=reasoning_effort)
        except Exception as e:
            print(f"[GeminiClient] Error in generate_json (model={model}): {type(e).__name__}: {e}")
            return {"error": str(e), "results": [], "note": "Gemini API call failed"}


# Singleton instances
groq_client = GroqClient()
gemini_client = GeminiClient()


# ── Provider routing ─────────────────────────────────────────────────────────

AGENTS = ("simulator", "intent_escalation", "coaching", "knowledge", "summary")

_MODEL_SETTINGS = {
    "groq": {
        "simulator": "GROQ_SIMULATOR_MODEL",
        "intent_escalation": "GROQ_INTENT_MODEL",
        "coaching": "GROQ_COACHING_MODEL",
        "knowledge": "GROQ_KNOWLEDGE_MODEL",
        "summary": "GROQ_SUMMARY_MODEL",
    },
    "gemini": {
        "simulator": "GEMINI_SIMULATOR_MODEL",
        "intent_escalation": "GEMINI_INTENT_MODEL",
        "coaching": "GEMINI_COACHING_MODEL",
        "knowledge": "GEMINI_KNOWLEDGE_MODEL",
        "summary": "GEMINI_SUMMARY_MODEL",
    },
}

_DEFAULT_COOLDOWN_S = 20.0


class LLMRouter:
    """Sends each agent's call to its configured provider (AGENT_PROVIDER_<AGENT>).

    On a rate-limit / quota / overload error the same call is retried once on
    the other provider straight away (no waiting), and the limited provider is
    put on a short cool-down (its retry-after, else 20 s) so the next calls go
    to the other provider first. If every provider is limited, the primary is
    retried with the capped backoff; after that the caller falls back as before.
    """

    def __init__(self, clients: dict[str, Any]):
        self.clients = clients
        self._cooldown_until: dict[str, float] = {}
        self._lock = threading.Lock()

    def provider_for(self, agent: str) -> str:
        value = str(getattr(settings, f"AGENT_PROVIDER_{agent.upper()}", "groq") or "groq").strip().lower()
        return value if value in self.clients else "groq"

    @staticmethod
    def model_for(agent: str, provider: str) -> str:
        return getattr(settings, _MODEL_SETTINGS[provider][agent])

    def available(self) -> bool:
        return any(c.api_key for c in self.clients.values())

    def _cooling(self, provider: str) -> bool:
        return self._cooldown_until.get(provider, 0.0) > time.monotonic()

    def _cool_down(self, provider: str, retry_after: float | None) -> None:
        with self._lock:
            self._cooldown_until[provider] = time.monotonic() + (retry_after or _DEFAULT_COOLDOWN_S)

    def order(self, agent: str) -> list[str]:
        """Providers to try, primary first; providers in cool-down go last."""
        primary = self.provider_for(agent)
        candidates = [primary] + [p for p in self.clients if p != primary]
        candidates = [p for p in candidates if self.clients[p].api_key]
        return [p for p in candidates if not self._cooling(p)] + [p for p in candidates if self._cooling(p)]

    def generate_json(
        self,
        *,
        agent: str,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.7,
        max_tokens: int = 1024,
        reasoning_effort: str | None = None,
    ) -> dict[str, Any]:
        """Always returns a dict; {"error": ...} when no provider could answer."""
        order = self.order(agent)
        if not order:
            return {"error": "no LLM provider configured"}

        def call(provider: str, retry: bool) -> dict[str, Any]:
            return self.clients[provider].call_json(
                model=self.model_for(agent, provider), system_prompt=system_prompt, user_prompt=user_prompt,
                temperature=temperature, max_tokens=max_tokens, reasoning_effort=reasoning_effort,
                agent=agent, retry_rate_limits=retry,
            )

        try:
            for i, provider in enumerate(order):
                last = i == len(order) - 1
                try:
                    # Only wait out a rate limit when there is nowhere else to go.
                    out = call(provider, retry=len(order) == 1)
                    if provider != self.provider_for(agent):
                        print(f"[llm] {agent} served by {provider} (failover from {self.provider_for(agent)})")
                    return out
                except RateLimitError as e:
                    self._cool_down(provider, e.retry_after)
                    if not last:
                        print(f"[llm] {provider} rate-limited for {agent}; failing over to {order[i + 1]}")
                        continue
                    if len(order) == 1:
                        raise
                    # Every provider is limited: wait (capped) for the primary once more.
                    print(f"[llm] all providers rate-limited for {agent}; waiting for {order[0]}")
                    return call(order[0], retry=True)
        except RateLimitError as e:
            print(f"[llm] {agent}: rate limited on every provider: {e}")
            return {"error": f"rate_limited: {e}"}
        except JSONParseError as e:
            print(f"[llm] {agent}: JSON parse error: {e}")
            return {"error": "json_parse_failed"}
        except LLMError as e:
            print(f"[llm] {agent}: API error: {e}")
            return {"error": f"llm_error: {e}"}
        except Exception as e:
            print(f"[llm] {agent}: unexpected error: {type(e).__name__}: {e}")
            return {"error": f"unexpected_error: {e}"}
        return {"error": "no provider answered"}


llm = LLMRouter({"groq": groq_client, "gemini": gemini_client})
