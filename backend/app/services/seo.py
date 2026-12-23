"""Deterministic SEO analysis. The same article and metadata always get the same score."""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass
from itertools import pairwise
from typing import Literal

from app.core.text import (
    IMAGE_RE,
    LINK_RE,
    count_words,
    excerpt,
    headings,
    one_line,
    plain_text,
    prose_only,
    slugify,
    truncate,
    words,
)
from app.schemas.blog import Readability, Seo, SeoCheck

CheckStatus = Literal["pass", "warn", "fail"]

STOPWORDS = frozenset(
    "a about after all also an and any are as at be because been before but by can could do does each even "
    "every for from get had has have how if in into is it its just like may more most much need no not of on "
    "one only or other our out over should so some such than that the their them then there these they this "
    "those through to too two under up use used using very was we were what when where which while who why "
    "will with without would you your".split()
)
CREDIT: dict[CheckStatus, float] = {"pass": 1.0, "warn": 0.5, "fail": 0.0}


@dataclass(frozen=True, slots=True)
class SeoMetadata:
    meta_title: str
    meta_description: str
    slug: str
    keywords: list[str]


def _fold(text: str) -> str:
    return " ".join(words(text.casefold()))


def _contains(text: str, phrase: str) -> bool:
    folded = _fold(phrase)
    return bool(folded) and f" {folded} " in f" {_fold(text)} "


def metadata_from_proposal(
    title: str, meta_title: str, meta_description: str, keywords: list[str]
) -> SeoMetadata:
    unique: dict[str, str] = {}
    for item in keywords:
        if keyword := truncate(item, 60):
            unique.setdefault(keyword.casefold(), keyword)
    # A keyword the title already uses makes the better main keyword; sorting is stable.
    ranked = sorted(unique.values(), key=lambda item: not _contains(title, item))[:8]
    return SeoMetadata(truncate(meta_title, 65), truncate(meta_description, 160), slugify(title), ranked)


def fallback_metadata(title: str, topic: str, markdown: str) -> SeoMetadata:
    """Metadata computed from the text alone, for when the model cannot suggest any."""
    text = plain_text(markdown)
    counts = Counter(word for word in words(text.lower()) if len(word) > 3 and word not in STOPWORDS)
    short_topic = " ".join(words(topic)[:4]).lower()
    main = short_topic if _contains(title, short_topic) else ""
    if not main:
        in_title = [word for word in words(title.lower()) if len(word) > 3 and word not in STOPWORDS]
        main = max(in_title, key=lambda word: counts[word], default=short_topic or "article")
    others = [word for word, _ in counts.most_common(8) if word not in main]
    return SeoMetadata(
        truncate(title, 60),
        excerpt(markdown, 155) or truncate(title, 155),
        slugify(title),
        [main, *others[:5]],
    )


def syllables(word: str) -> int:
    word = re.sub(r"[^a-z]", "", word.lower())
    if not word:
        return 1
    count = len(re.findall(r"[aeiouy]+", word))
    if word.endswith("e") and not word.endswith(("le", "ee")) and count > 1:
        count -= 1
    return max(1, count)


def readability(markdown: str, language: str) -> Readability:
    if language.strip().lower() not in ("english", "en", "en-us", "en-gb"):
        return Readability(flesch=0, label="Not measured (English only)")
    text = plain_text(markdown)
    sentences = [part for part in re.split(r"[.!?]+(?:\s|$)|\n+", text) if words(part)]
    tokens = words(text)
    if not tokens:
        return Readability(flesch=0, label="No text")
    score = 206.835 - 1.015 * len(tokens) / len(sentences) - 84.6 * sum(map(syllables, tokens)) / len(tokens)
    score = round(min(100.0, max(0.0, score)), 1)
    bands = ((70, "Easy"), (60, "Plain English"), (50, "Fairly difficult"), (30, "Difficult"))
    return Readability(
        flesch=score, label=next((label for floor, label in bands if score >= floor), "Very difficult")
    )


def _range(value: int, good: tuple[int, int], fair: tuple[int, int]) -> CheckStatus:
    if good[0] <= value <= good[1]:
        return "pass"
    return "warn" if fair[0] <= value <= fair[1] else "fail"


def analyse(title: str, markdown: str, metadata: SeoMetadata, *, language: str = "English") -> Seo:
    checks: list[tuple[int, SeoCheck]] = []

    def add(weight: int, check_id: str, label: str, status: CheckStatus, detail: str) -> None:
        checks.append((weight, SeoCheck(id=check_id, label=label, status=status, detail=detail)))

    size = len(metadata.meta_title)
    add(10, "title_length", "Search title length", _range(size, (30, 65), (15, 75)),
        f"{size} characters. Search results show about 30 to 65.")  # fmt: skip

    size = len(metadata.meta_description)
    add(10, "meta_description", "Meta description", _range(size, (110, 160), (60, 180)),
        f"{size} characters. Aim for 110 to 160." if size else "There is no description.")  # fmt: skip

    found = headings(markdown)
    levels = [level for _, level, _ in found]
    h1, h2 = levels.count(1), levels.count(2)
    skips = any(after > before + 1 for before, after in pairwise(levels))
    problems = []
    if h1 != 1:
        problems.append(f"{h1} main headings, expected 1")
    if h2 < 2:
        problems.append(f"{h2} section headings, expected 2 or more")
    if skips:
        problems.append("a heading level is skipped")
    status: CheckStatus = "pass" if not problems else ("warn" if len(problems) == 1 else "fail")
    detail = "; ".join(problems).capitalize() + "." if problems else f"1 main heading and {h2} sections."
    add(14, "headings", "Heading structure", status, detail)

    keyword = metadata.keywords[0] if metadata.keywords else ""
    parts = [part for part in words(keyword.casefold()) if part not in STOPWORDS]
    title_words = set(words(title.casefold()))
    if _contains(title, keyword):
        status, detail = "pass", f"The title contains \u201c{keyword}\u201d."
    elif parts and any(part in title_words for part in parts):
        status, detail = "warn", f"The title has only part of \u201c{keyword}\u201d."
    else:
        status, detail = "fail", f"The title does not mention \u201c{keyword}\u201d."
    add(14, "keyword_title", "Keyword in title", status, detail)

    text = plain_text(markdown)
    intro = " ".join(text.split()[:150])
    intro_words = set(words(intro.casefold()))
    if _contains(intro, keyword) or (parts and all(part in intro_words for part in parts)):
        status, detail = "pass", f"The opening mentions \u201c{keyword}\u201d."
    else:
        status, detail = "warn", f"Mention \u201c{keyword}\u201d in the first 150 words."
    add(8, "keyword_intro", "Keyword in opening", status, detail)

    total = count_words(markdown)
    status = "pass" if total >= 700 else ("warn" if total >= 350 else "fail")
    add(12, "length", "Article length", status, f"{total} words. 700 or more gives room to be useful.")

    prose = prose_only(markdown)
    linked = {match[2] for match in LINK_RE.finditer(prose) if match[2].startswith(("http://", "https://"))}
    status = "pass" if len(linked) >= 2 else ("warn" if linked else "fail")
    noun = "source" if len(linked) == 1 else "sources"
    add(10, "links", "Links to sources", status,
        f"{len(linked)} {noun} linked." if linked else "No outside sources are linked.")  # fmt: skip

    alts = [one_line(match[1]) for match in IMAGE_RE.finditer(prose)]
    missing = sum(not alt for alt in alts)
    if not alts:
        status, detail = "warn", "The article has no images."
    elif missing:
        status, detail = "fail", f"{missing} of {len(alts)} images have no description."
    else:
        status, detail = "pass", "Every image has a description."
    add(10, "image_alt", "Image descriptions", status, detail)

    reading = readability(markdown, language)
    if not reading.label.startswith("Not measured"):
        status = "pass" if reading.flesch >= 50 else ("warn" if reading.flesch >= 25 else "fail")
        add(
            12,
            "readability",
            "Readability",
            status,
            f"Flesch score {reading.flesch:g}: {reading.label.lower()}.",
        )

    available = sum(weight for weight, _ in checks)
    earned = sum(weight * CREDIT[check.status] for weight, check in checks)
    return Seo(
        score=round(100 * earned / available),
        meta_title=metadata.meta_title,
        meta_description=metadata.meta_description,
        slug=metadata.slug,
        keywords=metadata.keywords,
        checks=[check for _, check in checks],
        readability=reading,
    )


def reanalyse(
    previous: Seo | None, *, old_title: str, title: str, topic: str, markdown: str, language: str
) -> Seo:
    """Score an edited article. Suggested metadata is kept unless it described the old title."""
    if previous is None:
        metadata = fallback_metadata(title, topic, markdown)
    else:
        renamed = title != old_title
        metadata = SeoMetadata(
            truncate(title, 65) if renamed else previous.meta_title,
            previous.meta_description,
            slugify(title) if renamed else previous.slug,
            previous.keywords,
        )
    return analyse(title, markdown, metadata, language=language)
