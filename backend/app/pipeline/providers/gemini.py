"""Gemini text (as a fallback model) and Gemini images."""

from __future__ import annotations

import logging
from collections.abc import Iterator

from google import genai
from google.genai import errors, types
from pydantic import BaseModel

from app.pipeline.errors import ProviderError
from app.pipeline.providers.base import GeneratedImage, Prompt, strict_schema
from app.pipeline.providers.imaging import normalise_image

logger = logging.getLogger(__name__)


def _client(api_key: str, timeout: float) -> genai.Client:
    return genai.Client(api_key=api_key, http_options=types.HttpOptions(timeout=int(timeout * 1000)))


class GeminiProvider:
    def __init__(self, api_key: str, model: str, timeout: float) -> None:
        self.name = model
        self._client = _client(api_key, timeout)

    def structured(self, prompt: Prompt, schema: type[BaseModel]) -> str:
        config = types.GenerateContentConfig(
            system_instruction=prompt.system,
            max_output_tokens=prompt.max_tokens + 1000,
            response_mime_type="application/json",
            response_json_schema=strict_schema(schema),
        )
        try:
            reply = self._client.models.generate_content(model=self.name, contents=prompt.user, config=config)
        except Exception as error:
            raise translate(error, "language model") from error
        return reply.text or ""

    def stream(self, prompt: Prompt) -> Iterator[str]:
        config = types.GenerateContentConfig(
            system_instruction=prompt.system, max_output_tokens=prompt.max_tokens + 1000
        )
        try:
            for chunk in self._client.models.generate_content_stream(
                model=self.name, contents=prompt.user, config=config
            ):
                if chunk.text:
                    yield chunk.text
        except Exception as error:
            raise translate(error, "language model") from error


class GeminiImageProvider:
    name = "gemini"

    def __init__(self, api_key: str, model: str, timeout: float) -> None:
        self._model = model
        self._client = _client(api_key, timeout)

    def generate(self, prompt: str) -> GeneratedImage:
        config = types.GenerateContentConfig(
            response_modalities=["IMAGE"], image_config=types.ImageConfig(aspect_ratio="16:9")
        )
        try:
            reply = self._client.models.generate_content(model=self._model, contents=prompt, config=config)
        except Exception as error:
            raise translate(error, "image model") from error
        for candidate in reply.candidates or []:
            for part in (candidate.content.parts if candidate.content else None) or []:
                if part.inline_data and part.inline_data.data:
                    return normalise_image(part.inline_data.data)
        raise ProviderError("The image model returned no image.", retryable=True)


def translate(error: Exception, subject: str) -> ProviderError:
    code = error.code if isinstance(error, errors.APIError) else None
    logger.warning(
        "gemini error", extra={"error_type": type(error).__name__, "status": code, "detail": str(error)[:500]}
    )
    if code == 429:
        return ProviderError(
            f"The {subject} is over its rate limit. Wait a minute and retry.",
            retryable=True, rate_limited=True,
        )  # fmt: skip
    if code in (401, 403):
        return ProviderError(f"The {subject} rejected this server's credentials.")
    if code is not None and code < 500 and code != 408:
        return ProviderError(f"The {subject} could not process this request.")
    return ProviderError(f"The {subject} is not responding. Please retry.", retryable=True)
