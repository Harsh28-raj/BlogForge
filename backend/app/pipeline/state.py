"""Graph state and the schemas the language model fills in."""

from __future__ import annotations

import operator
from dataclasses import dataclass
from typing import Annotated, TypedDict

from pydantic import BaseModel, Field, field_validator

from app.pipeline.providers.base import Providers
from app.schemas.blog import BlogKind, CreateBlog, Evidence, Mode, Plan, Seo
from app.services.progress import Progress

SECTION_RANGE = {"short": (3, 4), "medium": (5, 7), "long": (7, 9)}
RECENCY_DAYS: dict[Mode, int] = {"open_book": 7, "hybrid": 45, "closed_book": 3650}


class RouterDecision(BaseModel):
    mode: Mode
    reason: str = Field(description="One or two sentences explaining the choice.")
    queries: list[str] = Field(default_factory=list, description="Search queries; empty for closed_book.")


class SourceSelection(BaseModel):
    ids: list[int] = Field(description="Ids of the sources to keep, best first.")


class TaskDraft(BaseModel):
    title: str = Field(min_length=1)
    goal: str = Field(description="One sentence: what the reader will understand or be able to do.")
    bullets: list[str] = Field(min_length=1, description="3 to 6 points to cover, in order.")
    target_words: int = Field(description="120 to 550.")
    tags: list[str] = Field(default_factory=list)
    requires_research: bool = False
    requires_citations: bool = False
    requires_code: bool = False


class PlanDraft(BaseModel):
    blog_title: str = Field(min_length=1, description="Specific, at most 65 characters.")
    audience: str
    tone: str
    blog_kind: BlogKind
    constraints: list[str] = Field(default_factory=list)
    tasks: list[TaskDraft] = Field(min_length=3)


class ImageSpec(BaseModel):
    task_id: int = Field(description="Id of the section the image follows.")
    alt: str = Field(min_length=1, description="What the image shows, for someone who cannot see it.")
    caption: str
    prompt: str = Field(min_length=1, description="Prompt for the image model.")


class ImagePlan(BaseModel):
    images: list[ImageSpec] = Field(default_factory=list)


class SeoProposal(BaseModel):
    meta_title: str = Field(min_length=1, description="30 to 60 characters.")
    meta_description: str = Field(min_length=1, description="120 to 155 characters.")
    keywords: list[str] = Field(min_length=1, description="3 to 8 phrases, most important first.")

    @field_validator("keywords")
    @classmethod
    def _not_blank(cls, value: list[str]) -> list[str]:
        cleaned = [" ".join(item.split()) for item in value if item.strip()]
        if not cleaned:
            raise ValueError("give at least one keyword")
        return cleaned


class PlacedImage(TypedDict):
    task_id: int
    markdown: str


class PipelineState(TypedDict, total=False):
    input: CreateBlog
    mode: Mode
    reason: str
    queries: list[str]
    recency_days: int
    evidence: list[Evidence]
    sources_missing: bool
    plan: Plan
    sections: Annotated[list[tuple[int, str]], operator.add]
    image_specs: list[ImageSpec]
    placed_images: Annotated[list[PlacedImage], operator.add]
    markdown: str
    seo: Seo


class SectionJob(TypedDict):
    task_id: int
    plan: Plan
    input: CreateBlog
    mode: Mode
    evidence: list[Evidence]


class ImageJob(TypedDict):
    spec: ImageSpec


@dataclass(frozen=True, slots=True)
class PipelineContext:
    providers: Providers
    progress: Progress
    max_images: int
