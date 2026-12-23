"""FLUX.1 through Hugging Face Inference Providers."""

from __future__ import annotations

import logging

from huggingface_hub import InferenceClient

from app.pipeline.errors import ProviderError
from app.pipeline.providers.base import GeneratedImage
from app.pipeline.providers.imaging import normalise_image

logger = logging.getLogger(__name__)


class HuggingFaceImageProvider:
    name = "huggingface"

    def __init__(self, api_key: str, model: str, inference_provider: str, timeout: float) -> None:
        self._model = model
        self._client = InferenceClient(provider=inference_provider, api_key=api_key, timeout=timeout)

    def generate(self, prompt: str) -> GeneratedImage:
        try:
            image = self._client.text_to_image(prompt, model=self._model, width=1024, height=576)
        except Exception as error:
            raise translate(error) from error
        return normalise_image(image)


def translate(error: Exception) -> ProviderError:
    status = getattr(getattr(error, "response", None), "status_code", None)
    logger.warning(
        "hugging face error",
        extra={"error_type": type(error).__name__, "status": status, "detail": str(error)[:500]},
    )
    if status == 402:
        return ProviderError("The image model's monthly credits are used up.")
    if status in (401, 403):
        return ProviderError("The image model rejected this server's credentials.")
    if status == 429:
        return ProviderError("The image model is over its rate limit.", retryable=True, rate_limited=True)
    if status is not None and status < 500 and status != 408:
        return ProviderError("The image model could not process this request.")
    return ProviderError("The image model is not responding.", retryable=True)
