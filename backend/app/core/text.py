"""Small text helpers shared by the API, the pipeline and the exporters."""

from __future__ import annotations

import re
import unicodedata

# Characters that are illegal in XML, rejected by Postgres text columns, or not encodable as UTF-8.
_UNSAFE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ud800-\udfff\ufffe\uffff]")
_CJK = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]")
_WORD = re.compile(r"[^\W_]+(?:['\u2019\-][^\W_]+)*")
_FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})(.*)$")
# Every pattern here runs on user-supplied Markdown, so each must stay linear on hostile input:
# a class before a delimiter always excludes the character that could restart the match.
_HEADING = re.compile(r"^ {0,3}(#{1,6})[ \t]+(\S.*)$")
_TARGET = r"\(\s*<?((?:[^()\s<>]|\([^()\s<>]*\))+)>?(?:\s+\"[^\"]*\")?\s*\)"
IMAGE_RE = re.compile(r"!\[((?:[^\[\]\\]|\\.)*)\]" + _TARGET)
LINK_RE = re.compile(r"(?<!!)\[((?:[^\[\]\\]|\\.)+)\]" + _TARGET)


def clean_text(value: str) -> str:
    return _UNSAFE.sub("", value.replace("\r\n", "\n").replace("\r", "\n"))


def model_text(value: str) -> str:
    """Clean model output. Some models write non-breaking hyphens, which overflow narrow screens and
    stop "real-time" matching in search and SEO checks."""
    return clean_text(value).replace("\u2011", "-")


def one_line(value: str) -> str:
    return " ".join(clean_text(value).split())


def truncate(value: str, limit: int) -> str:
    """Shorten to `limit` characters at a word boundary."""
    value = one_line(value)
    if len(value) <= limit:
        return value
    cut = value[: limit - 1]
    head, _, _ = cut.rpartition(" ")
    return (head if len(head) > limit // 2 else cut).rstrip(" ,;:-") + "\u2026"


def slugify(value: str, fallback: str = "article", limit: int = 70) -> str:
    ascii_text = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode()
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_text.lower()).strip("-")
    if len(slug) > limit:
        slug = slug[:limit].rpartition("-")[0] or slug[:limit]
    return slug or fallback


def fence_mask(lines: list[str]) -> list[bool]:
    """Mark each line that belongs to a fenced code block, fence markers included."""
    mask: list[bool] = []
    fence: str | None = None
    for line in lines:
        match = _FENCE.match(line)
        if fence is None:
            if match and not (match[1][0] == "`" and "`" in match[2]):
                fence = match[1]
                mask.append(True)
            else:
                mask.append(False)
        else:
            mask.append(True)
            if match and match[1][0] == fence[0] and len(match[1]) >= len(fence) and not match[2].strip():
                fence = None
    return mask


def open_fence(markdown: str) -> str | None:
    """Return the marker needed to close an unterminated code fence, if there is one."""
    fence: str | None = None
    for line in markdown.split("\n"):
        match = _FENCE.match(line)
        if not match:
            continue
        if fence is None:
            if not (match[1][0] == "`" and "`" in match[2]):
                fence = match[1]
        elif match[1][0] == fence[0] and len(match[1]) >= len(fence) and not match[2].strip():
            fence = None
    return fence


def _heading(line: str) -> tuple[int, str] | None:
    match = _HEADING.match(line)
    if not match:
        return None
    text = match[2].rstrip()
    bare = text.rstrip("#")  # optional closing hashes count only after a space
    if bare != text and bare.endswith((" ", "\t")):
        text = bare.rstrip()
    return len(match[1]), text


def heading_source(value: str) -> str:
    """Normalise a heading's Markdown source the way `headings` reads it from the article."""
    found = _heading(f"## {one_line(value)}")
    return one_line(found[1]) if found else ""


def heading_label(source: str) -> str:
    """A heading as a reader sees it, for comparing: inline markup removed, case ignored."""
    text = LINK_RE.sub(r"\1", IMAGE_RE.sub(r"\1", source))
    text = re.sub(r"(?<!\\)(?:[*`~]|(?<!\w)_|_(?!\w))", "", text)
    return one_line(re.sub(r"\\([^\w\s])", r"\1", text)).casefold()


def _drop_comments(text: str) -> str:
    out = []
    position = 0
    while (start := text.find("<!--", position)) >= 0 and (end := text.find("-->", start)) >= 0:
        out.append(text[position:start])
        position = end + 3
    return "".join(out) + text[position:]


def headings(markdown: str) -> list[tuple[int, int, str]]:
    """Return (line index, level, text) for each ATX heading outside code fences."""
    lines = markdown.split("\n")
    found = []
    for index, (line, fenced) in enumerate(zip(lines, fence_mask(lines), strict=True)):
        if not fenced and (heading := _heading(line)):
            found.append((index, *heading))
    return found


def outside_fences(markdown: str, transform) -> str:
    """Apply `transform` to each run of lines outside code fences."""
    lines = markdown.split("\n")
    out: list[str] = []
    prose: list[str] = []
    for line, fenced in zip(lines, fence_mask(lines), strict=True):
        if fenced:
            if prose:
                out.append(transform("\n".join(prose)))
                prose = []
            out.append(line)
        else:
            prose.append(line)
    if prose:
        out.append(transform("\n".join(prose)))
    return "\n".join(out)


def prose_only(markdown: str) -> str:
    lines = markdown.split("\n")
    return "\n".join(line for line, fenced in zip(lines, fence_mask(lines), strict=True) if not fenced)


def plain_text(markdown: str) -> str:
    """Readable prose with code, headings, tables, images and markup removed."""
    text = _drop_comments(prose_only(markdown))
    text = IMAGE_RE.sub("", text)
    text = LINK_RE.sub(r"\1", text)
    kept = []
    for line in text.split("\n"):
        stripped = line.strip()
        if _HEADING.match(line) or stripped.startswith("|") or re.fullmatch(r"[-*_ ]{3,}", stripped):
            kept.append("")
            continue
        if re.fullmatch(r"\*[^*]+\*", stripped):  # image caption
            continue
        line = re.sub(r"^\s*(?:>+\s?|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)", "", line)
        kept.append(line)
    text = re.sub(r"[*`~]|(?<!\w)_|_(?!\w)", "", "\n".join(kept))
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def words(text: str) -> list[str]:
    return _WORD.findall(text)


def count_words(markdown: str) -> int:
    text = IMAGE_RE.sub("", LINK_RE.sub(r"\1", prose_only(markdown)))
    # Chinese and Japanese have no spaces; two characters read roughly as one word.
    cjk = len(_CJK.findall(text))
    # Split on spaces rather than \w: combining vowel signs are not \w, which would cut Hindi words up.
    spaced = _CJK.sub(" ", text).split()
    return sum(any(char.isalnum() for char in token) for token in spaced) + (cjk + 1) // 2


def reading_minutes(word_count: int) -> int:
    return max(1, round(word_count / 220)) if word_count else 0


def excerpt(markdown: str, limit: int = 180) -> str:
    for block in re.split(r"\n\s*\n", prose_only(markdown)):
        # Block quotes at the top are notices rather than the opening of the article.
        if block.lstrip().startswith((">", "#", "|", "!", "-", "*")):
            block = "\n".join(line for line in block.split("\n") if not re.match(r"\s*[>#|!*-]", line))
        text = plain_text(block)
        if text:
            return truncate(text, limit)
    return ""
