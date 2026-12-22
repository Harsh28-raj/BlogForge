"""Request and response models. docs/API.md is the contract these must match."""

from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, PlainSerializer, field_validator

from app.core.text import clean_text, one_line

Status = Literal["queued", "running", "completed", "failed", "cancelled"]
Stage = Literal["routing", "research", "planning", "writing", "editing", "images", "seo"]
# An empty value means "no filter".
StatusFilter = Literal["queued", "running", "completed", "failed", "cancelled", "active", ""]
StageState = Literal["pending", "active", "done", "skipped"]
Mode = Literal["closed_book", "hybrid", "open_book"]
BlogKind = Literal["explainer", "tutorial", "news_roundup", "comparison", "system_design"]
STAGES: tuple[Stage, ...] = ("routing", "research", "planning", "writing", "editing", "images", "seo")


def iso_z(value: datetime) -> str:
    return value.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


Timestamp = Annotated[datetime, PlainSerializer(iso_z, return_type=str)]


def _one_line(value: Any) -> Any:
    return one_line(value) if isinstance(value, str) else value


def _clean(value: Any) -> Any:
    return clean_text(value) if isinstance(value, str) else value


Line = Annotated[str, BeforeValidator(_one_line)]


class CreateBlog(BaseModel):
    model_config = ConfigDict(extra="forbid")

    topic: Annotated[Line, Field(min_length=3, max_length=500)]
    as_of: str = Field(default_factory=lambda: datetime.now(UTC).date().isoformat())
    tone: Literal["auto", "professional", "conversational", "technical", "persuasive", "witty"] = "auto"
    audience: Annotated[Line, Field(max_length=120)] = ""
    length: Literal["short", "medium", "long"] = "medium"
    blog_kind: Literal["auto", "explainer", "tutorial", "news_roundup", "comparison", "system_design"] = (
        "auto"
    )
    research: Literal["auto", "always", "never"] = "auto"
    language: Annotated[Line, Field(max_length=40)] = "English"
    include_images: bool = True

    @field_validator("as_of")
    @classmethod
    def _valid_date(cls, value: str) -> str:
        try:
            parsed = date.fromisoformat(value)
        except ValueError:
            raise ValueError("Use a date in the form YYYY-MM-DD.") from None
        if parsed.isoformat() != value or parsed.year < 1990:
            raise ValueError("Use a date in the form YYYY-MM-DD, from 1990 on.")
        return value

    @field_validator("language")
    @classmethod
    def _default_language(cls, value: str) -> str:
        return value or "English"


class UpdateBlog(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Annotated[Line, Field(min_length=1, max_length=200)] | None = None
    markdown: Annotated[str, BeforeValidator(_clean), Field(max_length=200_000)] | None = None
    favorite: bool | None = None
    text_version: int | None = None


class RefineRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    heading: Annotated[Line, Field(min_length=1, max_length=300)]
    instruction: Annotated[Line, Field(min_length=3, max_length=1000)]
    section_index: Annotated[int, Field(ge=0)] | None = None


class RefineResponse(BaseModel):
    markdown: str


class Task(BaseModel):
    id: int
    title: str
    goal: str
    bullets: list[str]
    target_words: int
    tags: list[str] = []
    requires_research: bool = False
    requires_citations: bool = False
    requires_code: bool = False


class Plan(BaseModel):
    blog_title: str
    audience: str
    tone: str
    blog_kind: BlogKind
    constraints: list[str] = []
    tasks: list[Task]


class Evidence(BaseModel):
    title: str
    url: str
    published_at: str | None = None
    snippet: str | None = None
    source: str | None = None


class Section(BaseModel):
    task_id: int
    title: str
    state: Literal["pending", "writing", "done"] = "pending"
    markdown: str = ""
    word_count: int = 0


class BlogImage(BaseModel):
    id: str
    url: str = ""
    alt: str
    caption: str
    state: Literal["generating", "done", "failed"] = "generating"


class StageInfo(BaseModel):
    stage: Stage
    state: StageState = "pending"
    started_at: Timestamp | None = None
    finished_at: Timestamp | None = None


class SeoCheck(BaseModel):
    id: str
    label: str
    status: Literal["pass", "warn", "fail"]
    detail: str


class Readability(BaseModel):
    flesch: float
    label: str


class Seo(BaseModel):
    score: int
    meta_title: str
    meta_description: str
    slug: str
    keywords: list[str]
    checks: list[SeoCheck]
    readability: Readability


class ErrorInfo(BaseModel):
    code: str
    message: str


class BlogSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    title: str
    topic: str
    status: Status
    stage: Stage | None
    favorite: bool
    word_count: int
    reading_minutes: int
    seo_score: int | None
    blog_kind: str | None
    excerpt: str
    cover_url: str | None
    demo: bool
    created_at: Timestamp
    updated_at: Timestamp


class Blog(BlogSummary):
    input: CreateBlog
    mode: Mode | None
    mode_reason: str | None
    queries: list[str]
    stages: list[StageInfo]
    evidence: list[Evidence]
    plan: Plan | None
    sections: list[Section]
    images: list[BlogImage]
    text_version: int
    markdown: str
    seo: Seo | None
    error: ErrorInfo | None
    duration_ms: int | None


class BlogList(BaseModel):
    items: list[BlogSummary]
    total: int
    limit: int
    offset: int


class Limits(BaseModel):
    max_active_per_workspace: int
    blogs_per_day: int


class Config(BaseModel):
    version: str
    demo_mode: bool
    research_available: bool
    images_available: bool
    model: str
    image_provider: Literal["huggingface", "gemini", "demo"] | None
    limits: Limits


class DayStats(BaseModel):
    date: str
    count: int
    words: int


class Stats(BaseModel):
    total: int
    completed: int
    words: int
    sources: int
    avg_seo_score: float | None
    avg_duration_ms: int | None
    by_day: list[DayStats]


class Health(BaseModel):
    status: Literal["ok"] = "ok"
    version: str


class ErrorDetail(BaseModel):
    code: str
    message: str
    fields: dict[str, str] | None = None


class ErrorResponse(BaseModel):
    error: ErrorDetail
