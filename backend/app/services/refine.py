from __future__ import annotations

from dataclasses import dataclass

from app.core.errors import ApiError
from app.core.text import IMAGE_RE, LINK_RE, headings, one_line
from app.pipeline import prompts
from app.pipeline.editing import keep_known_links, normalise_section
from app.pipeline.errors import ProviderError
from app.pipeline.providers.base import LanguageModel
from app.schemas.blog import Evidence


@dataclass(frozen=True, slots=True)
class FoundSection:
    level: int
    title: str
    markdown: str


def find_section(markdown: str, heading: str) -> FoundSection | None:
    """Find a section by heading text. It runs to the next heading of the same or a higher level.

    The article title (level 1) is not a section, since that would select the whole article.
    """
    found = headings(markdown)
    wanted = one_line(heading.strip().lstrip("#")).casefold()
    lines = markdown.split("\n")
    for position, (start, level, text) in enumerate(found):
        if level == 1 or one_line(text).casefold() != wanted:
            continue
        end = next((line for line, other, _ in found[position + 1 :] if other <= level), len(lines))
        return FoundSection(level, text, "\n".join(lines[start:end]).strip())
    return None


def refine_section(
    llm: LanguageModel, *, title: str, markdown: str, heading: str, instruction: str, evidence: list[Evidence]
) -> str:
    section = find_section(markdown, heading)
    if section is None:
        raise ApiError(
            "validation_error",
            "That section is not in the article.",
            fields={"heading": "No section has this heading."},
        )
    try:
        raw = llm.impatient().stream(
            prompts.refine(title, section.title, section.markdown, instruction, evidence),
            on_text=lambda _: None,
        )
    except ProviderError as error:
        raise ApiError("provider_error", error.message) from error
    return restore(raw, section, evidence)


def restore(raw: str, section: FoundSection, evidence: list[Evidence]) -> str:
    """Keep the original heading and images, and allow only links the section or research had."""
    images = [match[0] for match in IMAGE_RE.finditer(section.markdown)]
    tokens = {f"\ue000{index}\ue001": image for index, image in enumerate(images)}
    text = raw
    for token, image in tokens.items():
        text = text.replace(image, token)
    allowed = [match[2] for match in LINK_RE.finditer(section.markdown)] + [item.url for item in evidence]
    text = normalise_section(keep_known_links(text, allowed), section.title, section.level)
    lost = [token for token in tokens if token not in text]
    if lost:
        text = f"{text}\n\n" + "\n\n".join(lost)
    for token, image in tokens.items():
        text = text.replace(token, image)
    return text
