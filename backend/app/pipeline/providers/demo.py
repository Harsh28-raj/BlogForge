"""Scripted providers. They make no network calls and give the same output for the same input."""

from __future__ import annotations

import io
import re
import time
from collections.abc import Iterator
from itertools import islice

from PIL import Image, ImageDraw, ImageFont
from pydantic import BaseModel

from app.core.text import slugify, truncate
from app.pipeline.providers.base import GeneratedImage, Prompt, SearchResult
from app.pipeline.providers.demo_content import BY_TITLE, Script, capitalised, outline_for, subject_of
from app.pipeline.state import (
    ImagePlan,
    ImageSpec,
    PlanDraft,
    RouterDecision,
    SeoProposal,
    SourceSelection,
    TaskDraft,
)
from app.schemas.blog import CreateBlog

NEWS_WORDS = re.compile(r"\b(news|latest|this week|weekly|roundup|announced|pricing|today)\b", re.I)
WORDS_PER_CHUNK = 3
KIND_TITLES = {
    "explainer": "{}: a practical introduction",
    "tutorial": "{}: a hands-on tutorial",
    "news_roundup": "{}: a roundup",
    "comparison": "{}: comparing your options",
    "system_design": "{}: designing the system",
}


class DemoModel:
    name = "demo"

    def __init__(self, delay: float) -> None:
        self._delay = delay

    def structured(self, prompt: Prompt, schema: type[BaseModel]) -> str:
        time.sleep(self._delay * 15)
        answer = {
            "route": _route,
            "sources": lambda context: SourceSelection(ids=list(range(context["count"]))),
            "plan": _plan,
            "images": _images,
            "seo": _seo,
        }[prompt.task](prompt.context)
        return answer.model_dump_json()

    def stream(self, prompt: Prompt) -> Iterator[str]:
        text = _section(prompt.context) if prompt.task == "section" else _refine(prompt.context)
        pieces = iter(re.findall(r"\S+\s*|\s+", text))
        while chunk := "".join(islice(pieces, WORDS_PER_CHUNK)):
            time.sleep(self._delay)
            yield chunk


def _route(context: dict) -> RouterDecision:
    data: CreateBlog = context["input"]
    subject = subject_of(data.topic)
    if data.blog_kind == "news_roundup" or NEWS_WORDS.search(data.topic):
        return RouterDecision(
            mode="open_book",
            reason="Demo routing: the topic asks for recent events, so every claim needs a source.",
            queries=[f"{subject} news this week", f"{subject} announcement", f"{subject} analysis"],
        )
    return RouterDecision(
        mode="hybrid",
        reason="Demo routing: the ideas are evergreen, but current examples would make them concrete.",
        queries=[f"{subject} overview", f"{subject} best practices", f"{subject} examples"],
    )


def _plan(context: dict) -> PlanDraft:
    data: CreateBlog = context["input"]
    news = context["mode"] == "open_book"
    kind = data.blog_kind if data.blog_kind != "auto" else ("news_roundup" if news else "explainer")
    sections = outline_for(data.length, kind == "news_roundup")
    return PlanDraft(
        blog_title=KIND_TITLES[kind].format(capitalised(subject_of(data.topic))),
        audience="Curious practitioners",
        tone="Plain and practical",
        blog_kind=kind,
        constraints=["Sample content from demo mode", "Short paragraphs"],
        tasks=[
            TaskDraft(
                title=item.title,
                goal=item.goal,
                bullets=item.bullets,
                target_words=200,
                tags=list(item.tags),
                requires_research=item.cites,
                requires_citations=item.cites,
                requires_code=item.code,
            )
            for item in sections
        ],
    )


def _section(context: dict) -> str:
    task, data = context["task"], context["input"]
    script = Script(subject_of(data.topic), context["evidence"], data)
    return f"## {task.title}\n\n{BY_TITLE[task.title].write(script)}"


def _images(context: dict) -> ImagePlan:
    specs = [
        ImageSpec(task_id=task.id, alt=section.alt, caption=section.caption, prompt=section.figure)
        for task in context["plan"].tasks
        if (section := BY_TITLE.get(task.title)) and section.figure
    ]
    return ImagePlan(images=specs[: context["limit"]])


def _seo(context: dict) -> SeoProposal:
    subject = subject_of(context["input"].topic)
    description = (
        f"A practical look at {subject}: the parts that matter, how they fit together, a small example "
        "and a checklist for your first week."
    )
    return SeoProposal(
        meta_title=truncate(context["title"], 60),
        meta_description=truncate(description, 155),
        keywords=[subject.lower(), f"{subject.lower()} guide", f"{subject.lower()} example"],
    )


def _refine(context: dict) -> str:
    heading, _, body = context["markdown"].partition("\n")
    body = body.strip()
    if re.search(r"\b(short|shorter|concise|trim|cut)\b", context["instruction"], re.I):
        body = "\n\n".join(body.split("\n\n")[:2])
    instruction = truncate(context["instruction"], 120)
    note = f"*Sample rewrite for \u201c{instruction}\u201d. Demo mode does not call a model.*"
    return f"{heading}\n\n{note}\n\n{body}".rstrip()


class DemoSearch:
    def __init__(self, delay: float) -> None:
        self._delay = delay

    def search(self, query: str, *, news: bool, since: str | None, until: str | None) -> list[SearchResult]:
        time.sleep(self._delay * 10)
        slug = slugify(query)
        label = capitalised(query)
        return [
            SearchResult(
                title=f"{label}: sample source {number}",
                url=f"https://example.com/{slug}/{number}",
                snippet=f"Placeholder {kind} used by demo mode. No page was fetched for \u201c{query}\u201d.",
                published_at=until if number == 1 else None,
                score=1 - number / 10,
            )
            for number, kind in enumerate(("overview", "field report"), start=1)
        ]


# Palette from docs/DESIGN.md.
PAPER, INK, LEAD, RULE, COOL, SHEET = "#FAFBFB", "#13191D", "#4B585F", "#C9D0D4", "#1F6B5C", "#E8EBED"


class DemoImages:
    name = "demo"

    def __init__(self, delay: float) -> None:
        self._delay = delay

    def generate(self, prompt: str) -> GeneratedImage:
        """Draw the figure described by "flow: A > B" or "layers: A > B"."""
        time.sleep(self._delay * 30)
        kind, _, labels = prompt.partition(":")
        items = [label.strip() for label in labels.split(">") if label.strip()][:5] or ["Sample"]
        image = Image.new("RGB", (1280, 720), PAPER)
        draw = ImageDraw.Draw(image)
        (_draw_layers if kind == "layers" else _draw_flow)(draw, items)
        draw.text((640, 672), "Sample diagram from demo mode", INK, ImageFont.load_default(22), anchor="mm")
        buffer = io.BytesIO()
        image.save(buffer, "PNG", optimize=True)
        return GeneratedImage(buffer.getvalue(), "image/png")


def _draw_flow(draw: ImageDraw.ImageDraw, items: list[str]) -> None:
    gap, height, top = 60, 150, 220
    width = (1280 - 160 - gap * (len(items) - 1)) // len(items)
    font, small = ImageFont.load_default(34), ImageFont.load_default(24)
    middle = top + height // 2
    for index, label in enumerate(items):
        left = 80 + index * (width + gap)
        last = index == len(items) - 1
        draw.rounded_rectangle((left, top, left + width, top + height), 6, COOL if last else SHEET, INK, 3)
        colour = PAPER if last else INK
        draw.text(
            (left + width // 2, middle - 24), str(index + 1), colour if last else LEAD, small, anchor="mm"
        )
        draw.text((left + width // 2, middle + 16), label, colour, font, anchor="mm")
        if not last:
            _arrow(draw, [(left + width + 8, middle), (left + width + gap - 8, middle)], INK)
    first, final = 80 + width // 2, 80 + (len(items) - 1) * (width + gap) + width // 2
    base = top + height
    _arrow(draw, [(final, base + 10), (final, base + 110), (first, base + 110), (first, base + 14)], COOL)
    draw.text((640, base + 146), "change one thing, then repeat", COOL, small, anchor="mm")


def _draw_layers(draw: ImageDraw.ImageDraw, items: list[str]) -> None:
    font, small = ImageFont.load_default(36), ImageFont.load_default(24)
    height, gap = 130, 26
    top = (640 - len(items) * (height + gap)) // 2 + 20
    for index, label in enumerate(items):
        inset = 340 - index * 70
        y = top + index * (height + gap)
        first = index == 0
        draw.rounded_rectangle((inset, y, 1280 - inset, y + height), 6, COOL if first else SHEET, INK, 3)
        draw.text((640, y + height // 2), label, PAPER if first else INK, font, anchor="mm")
    bottom = top + len(items) * (height + gap) - gap
    _arrow(draw, [(110, bottom), (110, top)], LEAD)
    draw.text((110, bottom + 28), "build up", LEAD, small, anchor="mm")
    _arrow(draw, [(1170, top), (1170, bottom)], LEAD)
    draw.text((1170, bottom + 28), "judge down", LEAD, small, anchor="mm")


def _arrow(draw: ImageDraw.ImageDraw, points: list[tuple[int, int]], colour: str) -> None:
    draw.line(points, colour, 4, joint="curve")
    (x0, y0), (x1, y1) = points[-2:]
    dx, dy = (x1 > x0) - (x1 < x0), (y1 > y0) - (y1 < y0)
    draw.polygon(
        [
            (x1, y1),
            (x1 - 16 * dx - 9 * dy, y1 - 16 * dy - 9 * dx),
            (x1 - 16 * dx + 9 * dy, y1 - 16 * dy + 9 * dx),
        ],
        colour,
    )
