from __future__ import annotations

import logging
from datetime import UTC, date
from email.utils import parsedate_to_datetime

from tavily import TavilyClient
from tavily.errors import BadRequestError, ForbiddenError, InvalidAPIKeyError, UsageLimitExceededError

from app.pipeline.errors import ProviderError
from app.pipeline.providers.base import SearchResult

logger = logging.getLogger(__name__)


class TavilyProvider:
    def __init__(self, api_key: str, timeout: float) -> None:
        self._client = TavilyClient(api_key=api_key)
        self._timeout = timeout

    def search(self, query: str, *, news: bool, since: str | None, until: str | None) -> list[SearchResult]:
        options: dict[str, object] = {}
        if since:
            options["start_date"] = since
        if until:
            options["end_date"] = until
        try:
            reply = self._client.search(
                query[:400], topic="news" if news else "general", max_results=6, search_depth="basic",
                timeout=self._timeout, **options,
            )  # fmt: skip
        except Exception as error:
            raise translate(error) from error
        return [
            SearchResult(
                title=str(item.get("title") or ""),
                url=str(item.get("url") or ""),
                snippet=str(item.get("content") or ""),
                published_at=iso_date(item.get("published_date")),
                score=float(item.get("score") or 0),
            )
            for item in reply.get("results") or []
        ]


def iso_date(value: object) -> str | None:
    """Tavily returns RFC 2822 dates for news and sometimes ISO dates; anything else is unknown."""
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        return date.fromisoformat(value[:10]).isoformat()
    except ValueError:
        pass
    try:
        parsed = parsedate_to_datetime(value)
    except (TypeError, ValueError):
        return None
    return (parsed.astimezone(UTC) if parsed.tzinfo else parsed).date().isoformat()


def translate(error: Exception) -> ProviderError:
    logger.warning("tavily error", extra={"error_type": type(error).__name__, "detail": str(error)[:500]})
    if isinstance(error, UsageLimitExceededError):
        return ProviderError("Web search is over its rate limit.", retryable=True, rate_limited=True)
    if isinstance(error, InvalidAPIKeyError | ForbiddenError):
        return ProviderError("Web search rejected this server's credentials or plan.")
    if isinstance(error, BadRequestError):
        return ProviderError("Web search could not process a query.")
    return ProviderError("Web search is not responding.", retryable=True)
