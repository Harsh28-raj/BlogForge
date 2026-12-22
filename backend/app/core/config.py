"""Application settings, read from environment variables and an optional .env file."""

from __future__ import annotations

import re
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import AliasChoices, Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        populate_by_name=True,
        env_ignore_empty=True,
        # Startup errors are logged by the host, and the rejected input can include API keys.
        hide_input_in_errors=True,
    )

    # Providers
    demo_mode: Literal["auto", "true", "false"] = "auto"
    demo_delay: float = Field(0.04, ge=0, le=5)
    groq_api_key: SecretStr | None = None
    groq_model: str = "openai/gpt-oss-120b"
    groq_fallback_model: str = "openai/gpt-oss-20b"
    google_api_key: SecretStr | None = None
    gemini_model: str = "gemini-3.5-flash-lite"
    gemini_image_model: str = "gemini-3.1-flash-lite-image"
    tavily_api_key: SecretStr | None = None
    huggingface_api_key: SecretStr | None = None
    hf_image_model: str = "black-forest-labs/FLUX.1-schnell"
    hf_inference_provider: str = "auto"
    image_provider: Literal["auto", "huggingface", "gemini", "none"] = "auto"
    max_images_per_blog: int = Field(3, ge=0, le=3)
    provider_timeout_seconds: float = Field(60, gt=0)
    provider_max_attempts: int = Field(4, ge=1, le=10)

    # Storage
    database_url: str = f"sqlite:///{(BACKEND_ROOT / 'data' / 'blogforge.db').as_posix()}"

    # Jobs
    max_concurrent_jobs: int = Field(2, ge=1, le=32)
    max_queued_jobs: int = Field(20, ge=1)
    worker_concurrency: int = Field(2, ge=1, le=9)
    run_timeout_seconds: float = Field(1200, gt=0)
    heartbeat_seconds: float = Field(10, gt=0)
    orphan_after_seconds: float = Field(60, gt=0)

    # Abuse and cost limits. A window of "per day" means the last 24 hours.
    max_active_per_workspace: int = Field(2, ge=1)
    blogs_per_day: int = Field(10, ge=1)
    blogs_per_day_per_ip: int = Field(20, ge=1)
    blogs_per_day_global: int = Field(100, ge=1)
    refines_per_minute_per_ip: int = Field(6, ge=1)
    refines_per_day_per_ip: int = Field(60, ge=1)
    refines_per_day_global: int = Field(300, ge=1)
    requests_per_minute_per_ip: int = Field(240, ge=1)
    max_request_bytes: int = Field(1_000_000, ge=1024)

    # HTTP
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    cors_origin_regex: str | None = None
    public_base_url: str | None = Field(
        default=None,
        # Render sets RENDER_EXTERNAL_URL on every web service.
        validation_alias=AliasChoices("PUBLIC_BASE_URL", "RENDER_EXTERNAL_URL"),
    )
    trusted_proxy_hops: int = Field(0, ge=0, le=10)
    client_ip_header: str | None = None
    ip_hash_salt: SecretStr = SecretStr("blogforge")
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    @field_validator("demo_mode", mode="before")
    @classmethod
    def _bool_like(cls, value: object) -> object:
        text = str(value).strip().lower()
        return {"1": "true", "yes": "true", "on": "true", "0": "false", "no": "false", "off": "false"}.get(
            text, text
        )

    @field_validator("log_level", mode="before")
    @classmethod
    def _upper(cls, value: object) -> object:
        return str(value).upper()

    @model_validator(mode="after")
    def _heartbeat_margin(self) -> Settings:
        if self.orphan_after_seconds < 3 * self.heartbeat_seconds:
            raise ValueError("ORPHAN_AFTER_SECONDS must be at least three times HEARTBEAT_SECONDS.")
        return self

    @field_validator("database_url")
    @classmethod
    def _normalise_database_url(cls, value: str) -> str:
        # Hosts hand out postgres:// URLs; SQLAlchemy needs the driver spelled out.
        return re.sub(r"^postgres(ql)?://", "postgresql+psycopg://", value.strip())

    @field_validator("public_base_url")
    @classmethod
    def _no_trailing_slash(cls, value: str | None) -> str | None:
        return value.rstrip("/") if value else None

    @property
    def is_demo(self) -> bool:
        if self.demo_mode == "auto":
            return self.groq_api_key is None
        return self.demo_mode == "true"

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip().rstrip("/") for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def secrets(self) -> list[str]:
        keys = (self.groq_api_key, self.google_api_key, self.tavily_api_key, self.huggingface_api_key)
        return [key.get_secret_value() for key in keys if key and key.get_secret_value()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
