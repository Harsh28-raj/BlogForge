"""Deterministic editing: normalise what writers return, check links, assemble the article."""

from __future__ import annotations

import re
from collections.abc import Iterable

from app.core.text import IMAGE_RE, LINK_RE, fence_mask, one_line, open_fence, outside_fences
from app.schemas.blog import Evidence

# Links that LINK_RE does not match but Markdown renderers do: brackets inside the text, spaces inside
# <>, and titles in single quotes or parentheses.
_OTHER_LINK = re.compile(
    r"\]\(\s*(<[^<>\n]*>|(?:\\.|[^\s()<>\\]|\([^\s()<>]*\))+)"
    r"(?:\s+(?:\"[^\"]*\"|'[^']*'|\([^()]*\)))?\s*\)"
)
_DEFINITION = re.compile(r"^ {0,3}\[[^\]\n]+\]:\s*<?((?:\w+:)?//[^\s>]+).*$", re.M)
_AUTOLINK = re.compile(r"<(https?://[^<>\n]+)>", re.I)
# Not the target of a link that was kept, which directly follows "](".
_BARE_URL = re.compile(r"(?<!\]\()(?<![<\[=\w/])https?://[^\s<>)\]\"]+", re.I)
_BARE_WWW = re.compile(r"(?<![\w./-])www\.(?=[\w-]+\.)", re.I)
# The citation style some models are trained on, such as "【source: https://…】" or "【3†L10-L12】".
_LENTICULAR = re.compile(r"[ \t]*【([^【】\n]*)】")
_CITATION_MARK = re.compile(r"\s*(?:\d+(?:\s*†.*)?|sources?\b.*)\s*", re.I)
_URL_IN_CITATION = re.compile(r"https?://[^\s<>()\[\]\"'【】]+", re.I)
_LEVEL = re.compile(r"^( {0,3})(#{1,6})([ \t]+.*)$")
_HTML_LINK = re.compile(r"</?(?:a|img)\b[^>]*>", re.I)
_INLINE_CODE = re.compile(r"(`+[^`]*`+)")


def normalise_section(raw: str, title: str, level: int = 2) -> str:
    """Return a section that starts with exactly this heading, with every other heading below it."""
    text = raw.strip()
    # Some models wrap the whole reply in a fence. Unwrap only when that fence spans all of it.
    if wrapped := re.fullmatch(r"(`{3,})(?:markdown|md)[ \t]*\n(.*)\n\1", text, re.S):
        text = wrapped[2].strip()
    if fence := open_fence(text):  # the reply was cut off inside a code block
        text = f"{text}\n{fence}"
    lines = text.split("\n")
    mask = fence_mask(lines)
    body: list[str] = []
    seen_text = False
    for line, fenced in zip(lines, mask, strict=True):
        if not fenced and (match := _LEVEL.match(line)):
            if not seen_text and len(match[2]) <= level:
                continue  # the section's own heading, or a stray article title above it
            if len(match[2]) <= level:
                line = f"{'#' * min(6, level + 1)}{match[3]}"
        seen_text = seen_text or bool(line.strip())
        body.append(line)
    content = "\n".join(body).strip()
    return f"{'#' * level} {one_line(title)}\n\n{content}".strip()


def keep_known_links(markdown: str, allowed: Iterable[str]) -> str:
    """Unlink every URL that is not in `allowed`, keeping its text, and drop images.

    Models invent plausible URLs, and text planted in search results can ask for links to be added.
    Only links that came from research survive.
    """
    known = {_canonical(url) for url in allowed}

    def link(match: re.Match[str]) -> str:
        return match[0] if _canonical(match[2]) in known else match[1]

    def other_link(match: re.Match[str]) -> str:
        return match[0] if _canonical(match[1].strip("<>")) in known else "]"

    def autolink(match: re.Match[str]) -> str:
        return match[0] if _canonical(match[1]) in known else ""

    def bare(match: re.Match[str]) -> str:
        url = match[0].rstrip(".,;:!?'*_")
        return match[0] if _canonical(url) in known else match[0][len(url) :]

    def lenticular(match: re.Match[str]) -> str:
        found = [url.rstrip(".,;:!?*_") for url in _URL_IN_CITATION.findall(match[1])]
        if not found and not _CITATION_MARK.fullmatch(match[1]):
            return match[0]  # ordinary text: these brackets are common in Chinese and Japanese
        links = [f"[Source]({url})" for url in dict.fromkeys(found) if _canonical(url) in known]
        return f" ({', '.join(links)})" if links else ""

    def transform(text: str) -> str:
        code = _INLINE_CODE.split(text)
        code[::2] = [_LENTICULAR.sub(lenticular, part) for part in code[::2]]
        text = "".join(code)
        text = LINK_RE.sub(link, IMAGE_RE.sub("", text))
        text = _OTHER_LINK.sub(other_link, text)
        text = _DEFINITION.sub(autolink, text)
        parts = _INLINE_CODE.split(text)  # odd items are inline code, which may show URLs
        for index in range(0, len(parts), 2):
            part = _HTML_LINK.sub("", _AUTOLINK.sub(autolink, parts[index]))
            # Many renderers link a bare "www." address, so leave only the plain domain name.
            parts[index] = _BARE_WWW.sub("", _BARE_URL.sub(bare, part))
        return "".join(parts)

    return outside_fences(markdown, transform)


def _canonical(url: str) -> str:
    return url.strip().rstrip("/").split("#", 1)[0].rstrip("/").lower()


def cited_sources(markdown: str, evidence: list[Evidence]) -> list[Evidence]:
    linked = {_canonical(match[2]) for match in LINK_RE.finditer(markdown)}
    return [item for item in evidence if _canonical(item.url) in linked]


def image_markdown(url: str, alt: str, caption: str) -> str:
    text = f"![{_label(alt)}]({url})"
    return f"{text}\n*{_label(caption)}*" if caption.strip() else text


def _label(value: str) -> str:
    return re.sub(r"[\[\]*_`<>\\]", "", one_line(value))


def assemble(
    title: str,
    sections: list[tuple[int, str]],
    evidence: list[Evidence],
    images: dict[int, str] | None = None,
) -> str:
    """Join sections in order, each followed by its image, and end with the sources that were cited."""
    parts = [f"# {title}"]
    for task_id, text in sorted(sections):
        parts.append(text)
        if images and task_id in images:
            parts.append(images[task_id])
    if cited := cited_sources("\n".join(text for _, text in sections), evidence):
        parts.append("## Sources\n\n" + "\n".join(f"- [{_label(item.title)}]({item.url})" for item in cited))
    return "\n\n".join(parts) + "\n"
