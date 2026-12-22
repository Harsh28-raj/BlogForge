"""Durable limits on actions that spend the owner's API credits.

Workspace ids are free to mint, so the per-IP and global limits are the ones that protect the
owner; the per-workspace limit is mostly there to give honest users a clear message.
"""

from __future__ import annotations

from datetime import timedelta

from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import ApiError
from app.db import repository as repo
from app.db.models import UsageRow, utcnow

DAY = timedelta(days=1)
MINUTE = timedelta(minutes=1)


def _check(session: Session, kind: str, limit: int, window: timedelta, message: str, **match: str) -> None:
    now = utcnow()
    used = repo.recent_usage(session, kind, now - window, **match)
    if len(used) >= limit:
        # A slot frees up when the oldest use that still counts leaves the window.
        frees_at = used[len(used) - limit] + window
        raise ApiError("rate_limited", message, retry_after=max(1, int((frees_at - now).total_seconds()) + 1))


def _record(session: Session, kind: str, workspace_id: str, ip_hash: str) -> None:
    repo.purge_usage(session, utcnow() - 2 * DAY)
    session.add(UsageRow(kind=kind, workspace_id=workspace_id, ip_hash=ip_hash))


def spend_generation(session: Session, settings: Settings, workspace_id: str, ip_hash: str) -> None:
    if repo.count_active(session, workspace_id) >= settings.max_active_per_workspace:
        raise ApiError(
            "too_many_active",
            "You already have the maximum number of blogs in progress. Wait for one to finish.",
            retry_after=30,
        )
    if repo.count_active(session) >= settings.max_queued_jobs + settings.max_concurrent_jobs:
        raise ApiError(
            "rate_limited", "The queue is full right now. Please try again shortly.", retry_after=60
        )
    _check(session, "generate", settings.blogs_per_day, DAY,
           f"You have reached the limit of {settings.blogs_per_day} blogs in 24 hours.",
           workspace_id=workspace_id)  # fmt: skip
    _check(session, "generate", settings.blogs_per_day_per_ip, DAY,
           "Your network has reached its limit of blogs for 24 hours.", ip_hash=ip_hash)  # fmt: skip
    _check(session, "generate", settings.blogs_per_day_global, DAY,
           "This BlogForge has reached its limit of blogs for 24 hours. Please come back later.")  # fmt: skip
    _record(session, "generate", workspace_id, ip_hash)


def spend_refine(session: Session, settings: Settings, workspace_id: str, ip_hash: str) -> None:
    _check(session, "refine", settings.refines_per_minute_per_ip, MINUTE,
           "You are rewriting too quickly. Wait a minute.", ip_hash=ip_hash)  # fmt: skip
    _check(session, "refine", settings.refines_per_day_per_ip, DAY,
           "Your network has reached its limit of rewrites for 24 hours.", ip_hash=ip_hash)  # fmt: skip
    _check(session, "refine", settings.refines_per_day_global, DAY,
           "This BlogForge has reached its limit of rewrites for 24 hours.")  # fmt: skip
    _record(session, "refine", workspace_id, ip_hash)
