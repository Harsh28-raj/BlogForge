"""Provider protocols, plus the retry, validation and fallback logic shared by all of them."""

from __future__ import annotations

import json
import logging
import math
import random
import threading
import time
from collections.abc import Callable, Iterator, Sequence
from dataclasses import dataclass, field
from typing import Any, Literal, Protocol

from pydantic import BaseModel, ValidationError

from app.core.text import model_text
from app.pipeline.errors import ProviderError, RunCancelled

logger = logging.getLogger(__name__)

MAX_WAIT = 75.0
MAX_WAIT_WITH_FALLBACK = 5.0
STRUCTURED_ATTEMPTS = 3
# Seconds one call may spend waiting out rate limits before those waits count as failed attempts.
RATE_LIMIT_PATIENCE = 600.0
# A model that asks for a longer wait than this is skipped until then, if another one can answer.
COOLDOWN_FROM = 30.0


def wait_advice(seconds: float | None) -> str:
    """Tell a reader when to retry. A spent daily quota needs far longer than a minute."""
    if seconds is None or seconds <= 90:
        return "Wait a minute and retry."
    minutes = math.ceil(seconds / 60)
    return (
        f"Retry in about {minutes} minutes."
        if minutes < 90
        else f"Retry in about {round(minutes / 60)} hours."
    )


@dataclass(frozen=True, slots=True)
class Prompt:
    task: Literal["route", "sources", "plan", "section", "images", "seo", "refine"]
    system: str
    user: str
    max_tokens: int = 2000
    # The inputs behind the prompt text. Only the demo provider reads these.
    context: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True, slots=True)
class SearchResult:
    title: str
    url: str
    snippet: str
    published_at: str | None
    score: float


@dataclass(frozen=True, slots=True)
class GeneratedImage:
    data: bytes
    mime: str


class LLMProvider(Protocol):
    name: str

    def structured(self, prompt: Prompt, schema: type[BaseModel]) -> str:
        """Return JSON text that should match `schema`. The caller validates it."""

    def stream(self, prompt: Prompt) -> Iterator[str]: ...


class SearchProvider(Protocol):
    def search(self, query: str, *, news: bool, since: str | None, until: str | None) -> list[SearchResult]:
        """Search the web. Dates are YYYY-MM-DD."""


class ImageProvider(Protocol):
    name: Literal["huggingface", "gemini", "demo"]

    def generate(self, prompt: str) -> GeneratedImage: ...


def with_retry[T](
    call: Callable[[], T],
    *,
    attempts: int,
    cancelled: threading.Event | None = None,
    max_wait: float = MAX_WAIT,
    base_delay: float = 1.0,
    patience: float = 0.0,
) -> T:
    """Retry retryable provider errors with jittered backoff, honouring Retry-After.

    The wait ends at once when the run is cancelled. A Retry-After beyond `max_wait` (a spent daily
    quota, for example) fails immediately instead of holding the run open.

    Sections that share a small per-minute token budget are refused many times in normal operation, so
    up to `patience` seconds of rate limit waits are not counted as attempts.
    """
    failures = free_waits = 0
    waited = 0.0
    while True:
        if cancelled and cancelled.is_set():
            raise RunCancelled
        try:
            return call()
        except ProviderError as error:
            delay = base_delay * 2 ** min(failures + free_waits, 10) * random.uniform(0.75, 1.25)  # noqa: S311
            if error.retry_after is not None:
                delay = max(min(delay, 10 * base_delay), error.retry_after + 0.25)
            if not error.retryable or delay > max_wait:
                raise
            if error.rate_limited and waited + delay <= patience:
                free_waits += 1
                waited += delay
            else:
                failures += 1
                if failures >= attempts:
                    raise
            logger.warning(
                "provider call failed, retrying",
                extra={"attempt": failures + free_waits, "delay_s": round(delay, 1), "reason": error.message},
            )
            if (cancelled or threading.Event()).wait(delay):
                raise RunCancelled from None


class LanguageModel:
    """Calls the first provider, retrying as needed, and falls back to the next one if it fails."""

    def __init__(
        self,
        providers: Sequence[LLMProvider],
        *,
        attempts: int = 4,
        max_wait: float = MAX_WAIT,
        base_delay: float = 1.0,
        patience: float = RATE_LIMIT_PATIENCE,
        cooldowns: dict[str, float] | None = None,
    ) -> None:
        self._providers = list(providers)
        self._cooldowns = {} if cooldowns is None else cooldowns  # model name -> monotonic time
        self._attempts = attempts
        self._max_wait = max_wait
        self._base_delay = base_delay
        self._patience = patience

    @property
    def name(self) -> str:
        return self._providers[0].name

    def impatient(self) -> LanguageModel:
        """A variant for interactive requests, where a long wait is worse than an error."""
        return LanguageModel(
            self._providers,
            attempts=min(2, self._attempts),
            max_wait=min(10.0, self._max_wait),
            base_delay=self._base_delay,
            patience=0.0,
            cooldowns=self._cooldowns,
        )

    def _each[T](
        self, run: Callable[[LLMProvider, dict[str, Any]], T], cancelled: threading.Event | None
    ) -> T:
        last = len(self._providers) - 1
        for index, provider in enumerate(self._providers):
            if index < last and time.monotonic() < self._cooldowns.get(provider.name, 0.0):
                continue
            options = {
                "attempts": self._attempts if index == last else min(2, self._attempts),
                "max_wait": self._max_wait if index == last else min(MAX_WAIT_WITH_FALLBACK, self._max_wait),
                "base_delay": self._base_delay,
                "patience": self._patience if index == last else 0.0,
                "cancelled": cancelled,
            }
            try:
                return run(provider, options)
            except ProviderError as error:
                if index == last:
                    raise
                if error.rate_limited and (error.retry_after or 0) > COOLDOWN_FROM:
                    self._cooldowns[provider.name] = time.monotonic() + error.retry_after
                logger.warning(
                    "falling back to the next model", extra={"model": provider.name, "reason": error.message}
                )
        raise AssertionError("unreachable")

    def structured[M: BaseModel](
        self,
        prompt: Prompt,
        schema: type[M],
        *,
        cancelled: threading.Event | None = None,
        check: Callable[[M], None] | None = None,
    ) -> M:
        """Return a validated `schema`. On invalid output the model is shown its mistake and asked again.

        `check` may raise ValueError for rules that JSON Schema cannot express.
        """

        def run(provider: LLMProvider, options: dict[str, Any]) -> M:
            attempt_prompt = prompt
            for attempt in range(1, STRUCTURED_ATTEMPTS + 1):
                current = attempt_prompt
                raw = with_retry(lambda current=current: provider.structured(current, schema), **options)
                try:
                    result = schema.model_validate_json(model_text(_json_object(raw)))
                    if check:
                        check(result)
                    return result
                except ValueError as error:  # pydantic's ValidationError is a ValueError
                    logger.warning(
                        "model output failed validation",
                        extra={"task": prompt.task, "attempt": attempt, "model": provider.name},
                    )
                    problem = _describe(error)
                    attempt_prompt = Prompt(
                        task=prompt.task,
                        system=prompt.system,
                        user=f"{prompt.user}\n\nYour previous reply was rejected: {problem}\n"
                        "Reply again with corrected JSON only.",
                        max_tokens=prompt.max_tokens,
                        context=prompt.context,
                    )
            raise ProviderError("The language model kept returning output we could not use.")

        return self._each(run, cancelled)

    def stream(
        self,
        prompt: Prompt,
        *,
        on_text: Callable[[str], None],
        on_restart: Callable[[], None] = lambda: None,
        cancelled: threading.Event | None = None,
    ) -> str:
        """Stream text to `on_text` and return all of it.

        If an attempt breaks after producing text, `on_restart` is called before the next one so the
        reader can drop the partial text.
        """
        started = False

        def attempt(provider: LLMProvider) -> str:
            nonlocal started
            if started:
                on_restart()
                started = False
            parts: list[str] = []
            for piece in provider.stream(prompt):
                if cancelled and cancelled.is_set():
                    raise RunCancelled
                if piece := model_text(piece):
                    started = True
                    parts.append(piece)
                    on_text(piece)
            text = "".join(parts).strip()
            if not text:
                raise ProviderError("The language model returned an empty reply.", retryable=True)
            return text

        return self._each(
            lambda provider, options: with_retry(lambda: attempt(provider), **options), cancelled
        )


def _json_object(raw: str) -> str:
    """Drop code fences or chatter that some models put around JSON."""
    start, end = raw.find("{"), raw.rfind("}")
    return raw[start : end + 1] if 0 <= start < end else raw


def _describe(error: ValueError) -> str:
    if isinstance(error, ValidationError):
        problems = [
            f"{'.'.join(map(str, item['loc'])) or 'reply'}: {item['msg']}" for item in error.errors()[:5]
        ]
        return "; ".join(problems)
    return str(error)[:300]


def strict_schema(schema: type[BaseModel]) -> dict[str, Any]:
    """JSON Schema in the subset strict structured output accepts.

    Every property is required, extra properties are banned, and constraint keywords are removed.
    The constraints still apply when the reply is validated.
    """
    dropped = {"title", "default", "minLength", "maxLength", "minItems", "maxItems", "minimum", "maximum"}

    def convert(node: Any, *, names: bool = False) -> Any:
        if isinstance(node, list):
            return [convert(item) for item in node]
        if not isinstance(node, dict):
            return node
        # Inside "properties" and "$defs" the keys are field names, not schema keywords.
        out = {
            key: convert(value, names=key in ("properties", "$defs"))
            for key, value in node.items()
            if names or key not in dropped
        }
        if not names and "properties" in out:
            out["required"] = list(out["properties"])
            out["additionalProperties"] = False
        return out

    return convert(schema.model_json_schema())


def schema_instruction(schema: type[BaseModel]) -> str:
    return "Reply with one JSON object only, matching this JSON Schema:\n" + json.dumps(strict_schema(schema))


@dataclass(frozen=True, slots=True)
class Providers:
    llm: LanguageModel
    search: SearchProvider | None
    images: ImageProvider | None
    demo: bool = False
    attempts: int = 4
    base_delay: float = 1.0
