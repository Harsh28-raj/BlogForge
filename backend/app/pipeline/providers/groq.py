"""Groq chat models through langchain-groq."""

from __future__ import annotations

import logging
from collections.abc import Iterator
from typing import Any

import groq
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_groq import ChatGroq
from pydantic import BaseModel

from app.pipeline.errors import ProviderError
from app.pipeline.providers.base import Prompt, schema_instruction, strict_schema, wait_advice

logger = logging.getLogger(__name__)

# Models Groq documents as supporting constrained decoding (strict JSON Schema).
STRICT_MODELS = {
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "qwen/qwen3.8-27b",
    "meta-models/muse-spark-open",
}
# Reasoning tokens count towards the completion limit, so leave room for them.
REASONING_ALLOWANCE = 1000


class GroqProvider:
    def __init__(self, api_key: str, model: str, timeout: float) -> None:
        self.name = model
        self._strict = model in STRICT_MODELS
        self._reasoning = 0
        options: dict[str, Any] = {}
        if model.startswith("openai/gpt-oss"):
            options["reasoning_effort"] = "low"
            self._reasoning = REASONING_ALLOWANCE
        elif model.startswith("qwen/"):
            options["reasoning_format"] = "hidden"
            self._reasoning = REASONING_ALLOWANCE
        # Retries are handled by with_retry, which can be cancelled; the SDK's own cannot.
        self._chat = ChatGroq(
            model=model, api_key=api_key, temperature=0.6, max_retries=0, timeout=timeout, **options
        )

    def structured(self, prompt: Prompt, schema: type[BaseModel]) -> str:
        system = prompt.system
        if self._strict:
            response_format: dict[str, Any] = {
                "type": "json_schema",
                "json_schema": {"name": schema.__name__, "strict": True, "schema": strict_schema(schema)},
            }
        else:
            response_format = {"type": "json_object"}
            system = f"{system}\n\n{schema_instruction(schema)}"
        try:
            reply = self._chat.invoke(
                [SystemMessage(system), HumanMessage(prompt.user)],
                response_format=response_format,
                max_tokens=prompt.max_tokens + self._reasoning,
            )
        except Exception as error:
            raise translate(error) from error
        return reply.text

    def stream(self, prompt: Prompt) -> Iterator[str]:
        try:
            for chunk in self._chat.stream(
                [SystemMessage(prompt.system), HumanMessage(prompt.user)],
                max_tokens=prompt.max_tokens + self._reasoning,
            ):
                if chunk.text:
                    yield chunk.text
                if chunk.response_metadata.get("finish_reason") == "length":
                    logger.warning("reply hit the token limit", extra={"task": prompt.task})
        except Exception as error:
            raise translate(error) from error


def translate(error: Exception) -> ProviderError:
    status = getattr(error, "status_code", None)
    logger.warning(
        "groq error", extra={"error_type": type(error).__name__, "status": status, "detail": str(error)[:500]}
    )
    if isinstance(error, groq.RateLimitError):
        delay = _retry_after(error)
        return ProviderError(
            f"The language model is over its rate limit. {wait_advice(delay)}",
            retryable=True, retry_after=delay, rate_limited=True,
        )  # fmt: skip
    if isinstance(error, groq.AuthenticationError | groq.PermissionDeniedError):
        return ProviderError("The language model rejected this server's credentials.")
    if isinstance(error, groq.NotFoundError):
        return ProviderError("The configured language model is not available. Check GROQ_MODEL.")
    if status == 413:
        return ProviderError("The request was too large for the language model's rate limit tier.")
    if isinstance(error, groq.BadRequestError) and "json_validate_failed" in str(error):
        return ProviderError("The language model returned malformed output.", retryable=True)
    if isinstance(error, groq.BadRequestError | groq.UnprocessableEntityError):
        return ProviderError("The language model could not process this request.")
    # Timeouts, dropped connections, 5xx and mid-stream failures.
    return ProviderError("The language model is not responding. Please retry.", retryable=True)


def _retry_after(error: groq.RateLimitError) -> float | None:
    try:
        return float(error.response.headers["retry-after"])
    except (KeyError, ValueError):
        return None
