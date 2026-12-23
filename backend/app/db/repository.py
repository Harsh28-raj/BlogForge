"""Queries. Every blog lookup takes a workspace id, so isolation cannot be forgotten by a caller."""

from __future__ import annotations

from collections.abc import Iterable
from datetime import UTC, datetime, timedelta

from sqlalchemy import ColumnElement, delete, func, or_, select, update
from sqlalchemy.orm import Session, load_only

from app.db.models import BlogRow, ImageRow, UsageRow, utcnow
from app.schemas.blog import (
    STAGES,
    Blog,
    BlogList,
    BlogSummary,
    CreateBlog,
    DayStats,
    StageInfo,
    Stats,
)

ACTIVE = ("queued", "running")
_SUMMARY_COLUMNS = [getattr(BlogRow, name) for name in BlogSummary.model_fields]


def image_url(image_id: str) -> str:
    return f"/api/v1/images/{image_id}"


def fresh_stages() -> list[dict]:
    return [StageInfo(stage=stage).model_dump() for stage in STAGES]


def initial_values(topic: str) -> dict:
    """Column values for a blog that is about to run, used by both create and retry."""
    return {
        "title": topic, "status": "queued", "stage": None, "word_count": 0, "reading_minutes": 0,
        "seo_score": None, "blog_kind": None, "excerpt": "", "cover_url": None, "evidence_count": 0,
        "started_at": None, "duration_ms": None, "mode": None, "mode_reason": None, "queries": [],
        "stages": fresh_stages(), "evidence": [], "plan": None, "sections": [], "images": [],
        "markdown": "", "seo": None, "error": None,
    }  # fmt: skip


def create_blog(session: Session, workspace_id: str, payload: CreateBlog, demo: bool) -> BlogRow:
    row = BlogRow(
        workspace_id=workspace_id, input=payload.model_dump(), topic=payload.topic, demo=demo,
        **initial_values(payload.topic),
    )  # fmt: skip
    session.add(row)
    session.flush()
    return row


def get_blog(session: Session, workspace_id: str, blog_id: str, *, lock: bool = False) -> BlogRow | None:
    """`lock` holds the row until commit on Postgres, so another instance cannot change it meanwhile."""
    if "\x00" in blog_id:  # Postgres rejects the query outright
        return None
    query = select(BlogRow).where(BlogRow.id == blog_id, BlogRow.workspace_id == workspace_id)
    return session.scalar(query.with_for_update() if lock else query)


def to_blog(row: BlogRow) -> Blog:
    return Blog.model_validate(row, from_attributes=True)


def list_blogs(
    session: Session, workspace_id: str, *, q: str, status: str | None, favorite: bool | None,
    limit: int, offset: int,
) -> BlogList:  # fmt: skip
    where = [BlogRow.workspace_id == workspace_id]
    if q:
        escaped = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = f"%{escaped}%"
        where.append(
            or_(BlogRow.title.ilike(pattern, escape="\\"), BlogRow.topic.ilike(pattern, escape="\\"))
        )
    if status == "active":
        where.append(BlogRow.status.in_(ACTIVE))
    elif status:
        where.append(BlogRow.status == status)
    if favorite is not None:
        where.append(BlogRow.favorite == favorite)
    total = session.scalar(select(func.count()).select_from(BlogRow).where(*where)) or 0
    rows = session.scalars(
        select(BlogRow)
        .where(*where)
        .options(load_only(*_SUMMARY_COLUMNS))
        .order_by(BlogRow.created_at.desc(), BlogRow.id)
        .limit(limit)
        .offset(offset)
    )
    items = [BlogSummary.model_validate(row) for row in rows]
    return BlogList(items=items, total=total, limit=limit, offset=offset)


def count_active(session: Session, workspace_id: str | None = None) -> int:
    query = select(func.count()).select_from(BlogRow).where(BlogRow.status.in_(ACTIVE))
    if workspace_id:
        query = query.where(BlogRow.workspace_id == workspace_id)
    return session.scalar(query) or 0


def update_active_run(
    session: Session, blog_id: str, run_id: str, values: dict, *extra: ColumnElement[bool]
) -> bool:
    """Write to a run only while it is still the current, unfinished one.

    The check is part of the UPDATE, so a runner that lost its run (cancelled, retried, or failed by
    another process) can never overwrite the row.
    """
    if "title" in values or "markdown" in values:
        values = {**values, "text_version": BlogRow.text_version + 1}
    result = session.execute(
        update(BlogRow)
        .where(BlogRow.id == blog_id, BlogRow.run_id == run_id, BlogRow.status.in_(ACTIVE), *extra)
        .values(**values, updated_at=utcnow())
        .execution_options(synchronize_session=False)
    )
    return result.rowcount == 1


def save_edit(session: Session, row: BlogRow, values: dict, *, edits_text: bool) -> bool:
    """Write a user's edit only if the text is still the version in `row`, in one UPDATE."""
    query = update(BlogRow).where(BlogRow.id == row.id, BlogRow.text_version == row.text_version)
    if edits_text:
        query = query.where(BlogRow.status.not_in(ACTIVE))
    if values.get("title", row.title) != row.title or values.get("markdown", row.markdown) != row.markdown:
        values = {**values, "text_version": BlogRow.text_version + 1}
    result = session.execute(
        query.values(**values, updated_at=utcnow()).execution_options(synchronize_session=False)
    )
    return result.rowcount == 1


def stopped_values(row: BlogRow, status: str, error: dict | None) -> dict:
    """Final column values for a run that ends early. `stage` is kept to show where it stopped."""
    stages = [{**s, "state": "pending"} if s["state"] == "active" else s for s in row.stages]
    sections = [{**s, "state": "pending"} if s["state"] == "writing" else s for s in row.sections]
    images = [{**i, "state": "failed"} if i["state"] == "generating" else i for i in row.images]
    values = {"status": status, "error": error, "stages": stages, "sections": sections, "images": images}
    if row.started_at:
        values["duration_ms"] = int((utcnow() - row.started_at).total_seconds() * 1000)
    return values


INTERRUPTED = {
    "code": "interrupted",
    "message": "The server restarted while this blog was being written. Retry to run it again.",
}


def beat(session: Session, blog_id: str, run_id: str) -> bool:
    """Renew this process's claim on a run. False if the run has ended or belongs to a newer run."""
    result = session.execute(
        update(BlogRow)
        .where(BlogRow.id == blog_id, BlogRow.run_id == run_id, BlogRow.status.in_(ACTIVE))
        # Set updated_at to itself, because its onupdate default would count this as an edit.
        .values(heartbeat_at=utcnow(), updated_at=BlogRow.updated_at)
        .execution_options(synchronize_session=False)
    )
    return result.rowcount == 1


def fail_orphans(session: Session, stale_before: datetime) -> int:
    """Fail active runs whose owner has stopped renewing them. Runs owned elsewhere are left alone."""
    # Rows written before the heartbeat column existed fall back to their last update.
    stale = func.coalesce(BlogRow.heartbeat_at, BlogRow.updated_at) < stale_before
    rows = session.scalars(select(BlogRow).where(BlogRow.status.in_(ACTIVE), stale)).all()
    failed = 0
    for row in rows:
        # `stale` is checked again in the UPDATE in case the owner renewed the run meanwhile.
        failed += update_active_run(
            session, row.id, row.run_id, stopped_values(row, "failed", INTERRUPTED), stale
        )
    return failed


def delete_blog(session: Session, blog_id: str) -> None:
    session.execute(delete(ImageRow).where(ImageRow.blog_id == blog_id))
    session.execute(delete(BlogRow).where(BlogRow.id == blog_id))


def delete_images(session: Session, blog_id: str) -> None:
    session.execute(delete(ImageRow).where(ImageRow.blog_id == blog_id))


def get_image(session: Session, image_id: str) -> ImageRow | None:
    return None if "\x00" in image_id else session.get(ImageRow, image_id)


def get_images(session: Session, blog_id: str, image_ids: Iterable[str]) -> dict[str, ImageRow]:
    rows = session.scalars(
        select(ImageRow).where(ImageRow.blog_id == blog_id, ImageRow.id.in_(list(image_ids)))
    )
    return {row.id: row for row in rows}


def recent_usage(session: Session, kind: str, since: datetime, **match: str) -> list[datetime]:
    query = select(UsageRow.created_at).where(UsageRow.kind == kind, UsageRow.created_at > since)
    for column, value in match.items():
        query = query.where(getattr(UsageRow, column) == value)
    return list(session.scalars(query.order_by(UsageRow.created_at)))


def purge_usage(session: Session, before: datetime) -> None:
    session.execute(delete(UsageRow).where(UsageRow.created_at < before))


def workspace_stats(session: Session, workspace_id: str, utc_offset: int = 0) -> Stats:
    """Totals, plus the last 30 days as seen by someone `utc_offset` minutes east of UTC."""
    mine = BlogRow.workspace_id == workspace_id
    done = BlogRow.status == "completed"
    total = session.scalar(select(func.count()).select_from(BlogRow).where(mine)) or 0
    completed, words, sources, seo, duration = session.execute(
        select(
            func.count(),
            func.coalesce(func.sum(BlogRow.word_count), 0),
            func.coalesce(func.sum(BlogRow.evidence_count), 0),
            func.avg(BlogRow.seo_score),
            func.avg(BlogRow.duration_ms),
        ).where(mine, done)
    ).one()

    offset = timedelta(minutes=utc_offset)
    today = (utcnow() + offset).date()
    first = today - timedelta(days=29)
    days = {(first + timedelta(days=i)).isoformat(): [0, 0] for i in range(30)}
    since = datetime.combine(first, datetime.min.time(), tzinfo=UTC) - offset
    # Grouped here rather than in SQL because date functions differ between SQLite and Postgres.
    for created_at, status, word_count in session.execute(
        select(BlogRow.created_at, BlogRow.status, BlogRow.word_count).where(
            mine, BlogRow.created_at >= since
        )
    ):
        if day := days.get((created_at + offset).date().isoformat()):
            day[0] += 1
            day[1] += word_count if status == "completed" else 0
    return Stats(
        total=total,
        completed=completed,
        words=int(words),
        sources=int(sources),
        avg_seo_score=round(float(seo), 1) if seo is not None else None,
        avg_duration_ms=round(float(duration)) if duration is not None else None,
        by_day=[DayStats(date=day, count=count, words=n) for day, (count, n) in days.items()],
    )
