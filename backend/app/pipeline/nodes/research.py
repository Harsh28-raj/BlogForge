from __future__ import annotations

import logging
import re
from datetime import date, timedelta
from urllib.parse import urlsplit, urlunsplit

from langgraph.runtime import Runtime

from app.core.text import one_line, truncate
from app.pipeline import prompts
from app.pipeline.errors import ProviderError
from app.pipeline.providers.base import SearchResult, with_retry
from app.pipeline.state import PipelineContext, PipelineState, SourceSelection
from app.schemas.blog import CreateBlog, Evidence

logger = logging.getLogger(__name__)

MAX_SOURCES = 12
MAX_OLD_SOURCES = 5
MAX_CANDIDATES = 24


def research(state: PipelineState, runtime: Runtime[PipelineContext]) -> PipelineState:
    ctx, data, mode = runtime.context, state["input"], state["mode"]
    if mode == "closed_book" or ctx.providers.search is None:
        ctx.progress.stage("research", "skipped")
        if mode == "closed_book":
            return {"evidence": []}
        # The topic called for research that this server cannot do; the router has said so.
        return _without_sources(state, ctx, "")

    ctx.progress.stage("research", "active")
    as_of = date.fromisoformat(data.as_of)
    cutoff = as_of - timedelta(days=state["recency_days"])
    results, failures = _search_all(state, ctx, cutoff)
    candidates = usable_results(results)
    if candidates:
        candidates = _select(ctx, data, candidates)

    note = ""
    if mode == "open_book":
        candidates, note = prefer_recent(candidates, cutoff, as_of)
    evidence = [to_evidence(item) for item in candidates[:MAX_SOURCES]]
    ctx.progress.evidence(evidence)

    if not evidence:
        why = (
            "Web search failed, so this article is written without live sources."
            if failures and not results
            else "Research found no usable sources, so this article avoids claims about recent events."
        )
        update = _without_sources(state, ctx, why)
    else:
        if failures:
            note = f"{note} Some searches failed, so coverage may be incomplete.".strip()
        reason = f"{state['reason']} {note}".strip()
        if note:
            ctx.progress.route(mode, reason, state["queries"])
        update = {"evidence": evidence, "reason": reason}
    ctx.progress.stage("research", "done")
    return update


def _without_sources(state: PipelineState, ctx: PipelineContext, why: str) -> PipelineState:
    reason = f"{state['reason']} {why}".strip()
    ctx.progress.route("closed_book", reason, state["queries"])
    return {"evidence": [], "mode": "closed_book", "reason": reason, "sources_missing": True}


def _search_all(state: PipelineState, ctx: PipelineContext, cutoff: date) -> tuple[list[SearchResult], int]:
    """Run each query. One failing query does not stop the others, but failures are counted."""
    search = ctx.providers.search
    assert search is not None
    news = state["mode"] == "open_book"
    results: list[SearchResult] = []
    failures = 0
    for query in state["queries"]:
        try:
            results += with_retry(
                lambda query=query: search.search(
                    query,
                    news=news,
                    since=cutoff.isoformat() if news else None,
                    until=state["input"].as_of if news else None,
                ),
                attempts=min(3, ctx.providers.attempts),
                cancelled=ctx.progress.cancelled,
                max_wait=20,
                base_delay=ctx.providers.base_delay,
            )
        except ProviderError as error:
            failures += 1
            logger.warning("search query failed", extra={"reason": error.message})
        ctx.progress.check()
    return results, failures


def usable_results(results: list[SearchResult]) -> list[SearchResult]:
    """Drop non-web URLs and duplicates, best score first."""
    unique: dict[str, SearchResult] = {}
    for item in sorted(results, key=lambda result: -result.score):
        url = safe_url(item.url)
        if url and url not in unique:
            unique[url] = SearchResult(item.title, url, item.snippet, item.published_at, item.score)
    return list(unique.values())[:MAX_CANDIDATES]


def safe_url(url: str) -> str | None:
    try:
        parts = urlsplit(one_line(url))
        host = parts.hostname
    except ValueError:
        return None
    if parts.scheme not in ("http", "https") or not host or " " in url or len(url) > 1000:
        return None
    if re.search(r"[^\w.:-]", parts.netloc):  # no user names, and nothing that could end a Markdown link
        return None
    # These characters would end a Markdown link or an HTML attribute early.
    escaped = {
        "(": "%28",
        ")": "%29",
        "<": "%3C",
        ">": "%3E",
        '"': "%22",
        "[": "%5B",
        "]": "%5D",
        "\\": "%5C",
    }
    path, query = (part.translate(str.maketrans(escaped)) for part in (parts.path, parts.query))
    return urlunsplit((parts.scheme, parts.netloc, path, query, ""))


def _select(ctx: PipelineContext, data: CreateBlog, candidates: list[SearchResult]) -> list[SearchResult]:
    """Let the model pick by id. It never retypes a URL, so it cannot introduce one."""
    try:
        choice = ctx.providers.llm.structured(
            prompts.choose_sources(data, candidates), SourceSelection, cancelled=ctx.progress.cancelled
        )
    except ProviderError as error:
        logger.warning("source selection failed, using search ranking", extra={"reason": error.message})
        return candidates
    return [candidates[index] for index in dict.fromkeys(choice.ids) if 0 <= index < len(candidates)]


def prefer_recent(items: list[SearchResult], cutoff: date, as_of: date) -> tuple[list[SearchResult], str]:
    """Order by freshness for a news piece: in the window, then undated, then a few older ones.

    Undated results are kept because many good pages carry no date; prompts label them "unknown".
    """

    def published(item: SearchResult) -> date | None:
        try:
            return date.fromisoformat(item.published_at) if item.published_at else None
        except ValueError:
            return None

    recent = [item for item in items if (day := published(item)) and cutoff <= day <= as_of]
    undated = [item for item in items if published(item) is None]
    if recent or undated:
        note = "" if recent else "The sources found carry no publication date, so recency is unconfirmed."
        return recent + undated, note
    older = sorted(
        (item for item in items if (day := published(item)) and day < cutoff),
        key=lambda item: item.published_at or "",
        reverse=True,
    )[:MAX_OLD_SOURCES]
    note = f"Nothing was found from {cutoff.isoformat()} on, so older sources are used." if older else ""
    return older, note


def to_evidence(item: SearchResult) -> Evidence:
    host = (urlsplit(item.url).hostname or "").removeprefix("www.")
    return Evidence(
        title=truncate(item.title, 200) or host,
        url=item.url,
        published_at=item.published_at,
        snippet=truncate(item.snippet, 400) or None,
        source=host or None,
    )
