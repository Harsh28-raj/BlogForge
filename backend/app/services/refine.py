from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

from app.core.errors import ApiError
from app.core.text import IMAGE_RE, LINK_RE, heading_label, heading_source, headings, one_line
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


def find_section(markdown: str, heading: str, index: int | None = None) -> FoundSection | None:
    """Find a level 2 section, which runs to the next heading of the same or a higher level.

    With `index`, its position among level 2 headings, the heading there must be `heading` exactly.
    Otherwise the first match wins, comparing Markdown source and then the text a reader sees.
    """
    found = headings(markdown)
    sections = [position for position, (_, level, _) in enumerate(found) if level == 2]
    wanted = heading_source(heading)

    def first(matches: Callable[[str], bool]) -> int | None:
        return next((item for item in sections if matches(found[item][2])), None)

    if index is not None:
        match = sections[index] if index < len(sections) else None
        if match is not None and one_line(found[match][2]) != wanted:
            match = None
    else:
        match = first(lambda source: one_line(source) == wanted)
        if match is None:
            # The caller may send what is shown, where a literal * must not be taken for markup.
            shown = one_line(heading.strip().lstrip("#"))
            labels = {shown.casefold(), heading_label(shown)} - {""}
            match = first(lambda source: heading_label(source) in labels)
    if match is None:
        return None
    start, level, text = found[match]
    lines = markdown.split("\n")
    end = next((line for line, other, _ in found[match + 1 :] if other <= level), len(lines))
    return FoundSection(level, text, "\n".join(lines[start:end]).strip())


def require_section(markdown: str, heading: str, index: int | None) -> FoundSection:
    section = find_section(markdown, heading, index)
    if section:
        return section
    if index is not None:
        raise ApiError("conflict", "The article has changed since you opened it. Reload it and try again.")
    raise ApiError(
        "validation_error",
        "That section is not in the article.",
        fields={"heading": "No section has this heading."},
    )


def refine_section(
    llm: LanguageModel, section: FoundSection, *, title: str, instruction: str, evidence: list[Evidence]
) -> str:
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
