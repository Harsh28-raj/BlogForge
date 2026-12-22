"""Real provider clients against a local transport. No network is used."""

from __future__ import annotations

import io
import json

import groq
import httpx
import pytest
from PIL import Image

from app.core.config import Settings
from app.pipeline.errors import ProviderError
from app.pipeline.providers import gemini, huggingface, tavily
from app.pipeline.providers import groq as groq_module
from app.pipeline.providers.base import Prompt
from app.pipeline.providers.factory import build_providers
from app.pipeline.providers.imaging import normalise_image
from app.pipeline.state import RouterDecision

PROMPT = Prompt("route", "system", "user", 100)


def config(**values) -> Settings:
    return Settings(_env_file=None, **values)


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    for name in ("GROQ_API_KEY", "GOOGLE_API_KEY", "TAVILY_API_KEY", "HUGGINGFACE_API_KEY", "DEMO_MODE"):
        monkeypatch.delenv(name, raising=False)


def groq_provider(handler, model="openai/gpt-oss-120b") -> groq_module.GroqProvider:
    provider = groq_module.GroqProvider("test-key", model, 5)
    client = groq.Groq(
        api_key="test-key", max_retries=0, http_client=httpx.Client(transport=httpx.MockTransport(handler))
    )
    provider._chat.client = client.chat.completions
    return provider


def completion(content: str) -> dict:
    return {
        "id": "1", "object": "chat.completion", "created": 1, "model": "m",
        "choices": [
            {"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": content}}
        ],
        "usage": {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2},
    }  # fmt: skip


@pytest.mark.parametrize(
    ("model", "kind"), [("openai/gpt-oss-120b", "json_schema"), ("some/other-model", "json_object")]
)
def test_groq_structured_request(model, kind):
    seen = {}

    def handler(request):
        seen.update(json.loads(request.content))
        return httpx.Response(200, json=completion('{"mode": "hybrid"}'))

    assert groq_provider(handler, model).structured(PROMPT, RouterDecision) == '{"mode": "hybrid"}'
    assert seen["model"] == model
    assert seen["response_format"]["type"] == kind
    if kind == "json_schema":
        assert seen["response_format"]["json_schema"]["strict"] is True
        assert seen["reasoning_effort"] == "low"
        assert seen["max_tokens"] == 1100
    else:
        assert "JSON Schema" in seen["messages"][0]["content"]


def test_groq_stream():
    def handler(request):
        assert json.loads(request.content)["stream"] is True
        chunks = [
            {"id": "1", "object": "chat.completion.chunk", "created": 1, "model": "m",
             "choices": [{"index": 0, "delta": {"content": text}, "finish_reason": reason}]}
            for text, reason in (("Hel", None), ("lo", None), ("", "stop"))
        ]  # fmt: skip
        body = "".join(f"data: {json.dumps(chunk)}\n\n" for chunk in chunks) + "data: [DONE]\n\n"
        return httpx.Response(200, text=body, headers={"content-type": "text/event-stream"})

    assert "".join(groq_provider(handler).stream(PROMPT)) == "Hello"


@pytest.mark.parametrize(
    ("status", "headers", "retryable", "retry_after"),
    [
        (429, {"retry-after": "7"}, True, 7.0),
        (401, {}, False, None),
        (404, {}, False, None),
        (413, {}, False, None),
        (503, {}, True, None),
    ],
)
def test_groq_errors_are_translated(status, headers, retryable, retry_after):
    def handler(_request):
        return httpx.Response(status, headers=headers, json={"error": {"message": "org_secret detail"}})

    with pytest.raises(ProviderError) as caught:
        groq_provider(handler).structured(PROMPT, RouterDecision)
    assert (caught.value.retryable, caught.value.retry_after) == (retryable, retry_after)
    assert "org_secret" not in caught.value.message


def test_groq_connection_error_is_retryable():
    def handler(_request):
        raise httpx.ConnectError("no route")

    with pytest.raises(ProviderError) as caught:
        list(groq_provider(handler).stream(PROMPT))
    assert caught.value.retryable


def test_images_are_reencoded_and_checked():
    buffer = io.BytesIO()
    Image.new("RGBA", (3000, 1500), "red").save(buffer, "PNG")
    image = normalise_image(buffer.getvalue())
    assert image.mime == "image/jpeg"
    assert Image.open(io.BytesIO(image.data)).size == (1536, 768)
    with pytest.raises(ProviderError):
        normalise_image(b"<svg onload=alert(1)>")


def test_tavily_results_and_errors(monkeypatch):
    provider = tavily.TavilyProvider("k", 5)
    seen = {}

    def search(query, **options):
        seen.update(options)
        return {
            "results": [
                {"title": "T", "url": "https://a.example", "content": "c", "score": 0.5,
                 "published_date": "Tue, 04 Mar 2025 23:30:00 GMT"},
                {"url": "https://b.example"},
            ]
        }  # fmt: skip

    monkeypatch.setattr(provider._client, "search", search)
    results = provider.search("q", news=True, since="2025-03-01", until="2025-03-08")
    assert [item.published_at for item in results] == ["2025-03-04", None]
    assert (seen["topic"], seen["start_date"], seen["end_date"]) == ("news", "2025-03-01", "2025-03-08")

    def fail(query, **options):
        raise tavily.UsageLimitExceededError("key tvly-secret over plan")

    monkeypatch.setattr(provider._client, "search", fail)
    with pytest.raises(ProviderError) as caught:
        provider.search("q", news=False, since=None, until=None)
    assert "tvly" not in caught.value.message


@pytest.mark.parametrize(
    ("value", "expected"),
    [("2025-03-04T10:00:00Z", "2025-03-04"), ("yesterday", None), (None, None), (5, None)],
)
def test_iso_date(value, expected):
    assert tavily.iso_date(value) == expected


def test_provider_selection():
    assert build_providers(config()).demo is True
    assert build_providers(config(demo_mode="1", groq_api_key="k")).demo is True
    with pytest.raises(RuntimeError, match="GROQ_API_KEY"):
        build_providers(config(demo_mode="false"))

    groq_only = build_providers(config(groq_api_key="k"))
    assert (groq_only.demo, groq_only.search, groq_only.images) == (False, None, None)
    assert groq_only.llm.name == "openai/gpt-oss-120b"

    everything = {
        "groq_api_key": "k", "google_api_key": "k", "tavily_api_key": "k", "huggingface_api_key": "k"
    }  # fmt: skip
    providers = build_providers(config(**everything))
    assert isinstance(providers.search, tavily.TavilyProvider)
    assert isinstance(providers.images, huggingface.HuggingFaceImageProvider)
    assert [model.name for model in providers.llm._providers] == [
        "openai/gpt-oss-120b", "openai/gpt-oss-20b", "gemini-3.5-flash-lite"
    ]  # fmt: skip
    alone = build_providers(config(groq_api_key="k", groq_fallback_model=""))
    assert [model.name for model in alone.llm._providers] == ["openai/gpt-oss-120b"]
    chosen = build_providers(config(**everything, image_provider="gemini"))
    assert isinstance(chosen.images, gemini.GeminiImageProvider)
    assert build_providers(config(**everything, image_provider="none")).images is None


def test_settings_parsing(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgres://u:p@h/db?sslmode=require")
    monkeypatch.setenv("RENDER_EXTERNAL_URL", "https://api.example/")
    monkeypatch.setenv("CORS_ORIGINS", "https://a.example/, https://b.example")
    monkeypatch.setenv("GROQ_API_KEY", "")
    settings = Settings(_env_file=None)
    assert settings.database_url == "postgresql+psycopg://u:p@h/db?sslmode=require"
    assert settings.public_base_url == "https://api.example"
    assert settings.cors_origin_list == ["https://a.example", "https://b.example"]
    assert settings.is_demo is True


def test_settings_errors_do_not_show_keys():
    with pytest.raises(ValueError, match="ORPHAN_AFTER_SECONDS") as caught:
        config(groq_api_key="gsk_SECRETVALUE", orphan_after_seconds=1)
    assert "gsk_" not in str(caught.value)
