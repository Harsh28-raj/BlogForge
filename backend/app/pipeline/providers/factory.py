"""Choose providers from settings."""

from __future__ import annotations

from pydantic import SecretStr

from app.core.config import Settings
from app.pipeline.providers.base import ImageProvider, LanguageModel, LLMProvider, Providers
from app.pipeline.providers.demo import DemoImages, DemoModel, DemoSearch
from app.pipeline.providers.gemini import GeminiImageProvider, GeminiProvider
from app.pipeline.providers.groq import GroqProvider
from app.pipeline.providers.huggingface import HuggingFaceImageProvider
from app.pipeline.providers.tavily import TavilyProvider


def _value(secret: SecretStr | None) -> str | None:
    return secret.get_secret_value() if secret else None


def build_providers(settings: Settings) -> Providers:
    if settings.is_demo:
        return Providers(
            llm=LanguageModel([DemoModel(settings.demo_delay)], attempts=1),
            search=DemoSearch(settings.demo_delay),
            images=None if settings.image_provider == "none" else DemoImages(settings.demo_delay),
            demo=True,
            attempts=1,
        )

    timeout = settings.provider_timeout_seconds
    models: list[LLMProvider] = []
    if key := _value(settings.groq_api_key):
        names = dict.fromkeys((settings.groq_model, settings.groq_fallback_model.strip()))
        models += [GroqProvider(key, name, timeout) for name in names if name]
    if key := _value(settings.google_api_key):
        models.append(GeminiProvider(key, settings.gemini_model, timeout))
    if not models:
        raise RuntimeError("DEMO_MODE=false needs GROQ_API_KEY or GOOGLE_API_KEY.")

    tavily = _value(settings.tavily_api_key)
    return Providers(
        llm=LanguageModel(models, attempts=settings.provider_max_attempts),
        search=TavilyProvider(tavily, min(timeout, 30)) if tavily else None,
        images=_image_provider(settings),
        attempts=settings.provider_max_attempts,
    )


def _image_provider(settings: Settings) -> ImageProvider | None:
    choice = settings.image_provider
    hf_key, google_key = _value(settings.huggingface_api_key), _value(settings.google_api_key)
    timeout = settings.provider_timeout_seconds
    if hf_key and choice in ("auto", "huggingface"):
        return HuggingFaceImageProvider(
            hf_key, settings.hf_image_model, settings.hf_inference_provider, timeout
        )
    if google_key and choice in ("auto", "gemini"):
        return GeminiImageProvider(google_key, settings.gemini_image_model, timeout)
    return None
