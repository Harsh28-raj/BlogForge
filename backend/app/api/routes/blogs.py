from __future__ import annotations

import asyncio
import threading
from collections.abc import AsyncIterator
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.api.deps import IpHashDep, JobsDep, SessionDep, SettingsDep, WorkspaceDep
from app.core.errors import ApiError, not_found
from app.core.text import count_words, excerpt, headings, reading_minutes
from app.db import repository as repo
from app.db.models import BlogRow, utcnow
from app.schemas.blog import (
    Blog,
    BlogList,
    CreateBlog,
    ErrorResponse,
    Evidence,
    RefineRequest,
    RefineResponse,
    Seo,
    StatusFilter,
    UpdateBlog,
)
from app.services import export as exporter
from app.services.events import (
    MAX_SUBSCRIBERS_PER_BLOG,
    TERMINAL_EVENTS,
    Event,
    LiveRun,
    Subscription,
    to_json,
)
from app.services.jobs import JobManager
from app.services.progress import read_live
from app.services.quota import spend_generation, spend_refine
from app.services.refine import refine_section, require_section
from app.services.seo import reanalyse

PING_SECONDS = 15.0
REMOTE_POLL_SECONDS = 2.0
_refine_slots = threading.BoundedSemaphore(4)
# Rendering a large article is CPU-bound and would otherwise be able to starve running jobs.
_export_slots = threading.BoundedSemaphore(2)
# Exports waiting for a slot each occupy a request thread, so only a few may wait.
_export_queue = threading.BoundedSemaphore(8)

router = APIRouter(
    prefix="/blogs",
    tags=["blogs"],
    responses={code: {"model": ErrorResponse} for code in (400, 404, 409, 422, 429)},
)


def _load(session: Session, workspace: str, blog_id: str, *, lock: bool = False) -> BlogRow:
    row = repo.get_blog(session, workspace, blog_id, lock=lock)
    if row is None:
        raise not_found()
    return row


def _snapshot(jobs: JobManager, workspace: str, blog_id: str) -> Blog:
    run = jobs.hub.get(blog_id)
    if run is None:
        with jobs.db.session() as session:
            return repo.to_blog(_load(session, workspace, blog_id))
    with run.lock, jobs.db.session() as session:
        return read_live(session, run, _load(session, workspace, blog_id))


@router.post("", status_code=202)
def create_blog(
    payload: CreateBlog, session: SessionDep, jobs: JobsDep, settings: SettingsDep, workspace: WorkspaceDep,
    ip_hash: IpHashDep,
) -> Blog:  # fmt: skip
    with jobs.admission:
        spend_generation(session, settings, workspace, ip_hash)
        row = repo.create_blog(session, workspace, payload, demo=jobs.providers.demo)
        queued = repo.to_blog(row)
        jobs.launch(session, row)
    return queued


@router.get("")
def list_blogs(
    session: SessionDep,
    workspace: WorkspaceDep,
    q: Annotated[str, Query(max_length=200)] = "",
    status: Annotated[StatusFilter | None, Query()] = None,
    favorite: Annotated[bool | Literal[""] | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=1_000_000)] = 0,
) -> BlogList:
    # The contract shows `status=&favorite=`, so an empty value means "no filter".
    return repo.list_blogs(
        session, workspace, q=q.replace("\x00", "").strip(), status=status or None,
        favorite=None if favorite == "" else favorite, limit=limit, offset=offset,
    )  # fmt: skip


@router.get("/{blog_id}")
def get_blog(blog_id: str, jobs: JobsDep, workspace: WorkspaceDep) -> Blog:
    return _snapshot(jobs, workspace, blog_id)


@router.patch("/{blog_id}")
def update_blog(
    blog_id: str, payload: UpdateBlog, session: SessionDep, jobs: JobsDep, workspace: WorkspaceDep
) -> Blog:
    edits_text = payload.title is not None or payload.markdown is not None
    with jobs.admission:
        for _ in range(3):
            row = _load(session, workspace, blog_id, lock=True)
            if edits_text and row.status in repo.ACTIVE:
                raise ApiError(
                    "conflict", "This blog is still being written. Wait for it to finish, or stop it."
                )
            if payload.text_version is not None and payload.text_version != row.text_version:
                raise _text_changed()
            values = _text_values(row, payload) if edits_text else {}
            if payload.favorite is not None:
                values["favorite"] = payload.favorite
            if repo.save_edit(session, row, values, edits_text=edits_text):
                session.commit()
                break
            session.rollback()  # another instance changed it after we read it; look again
        else:
            raise _text_changed()
    return _snapshot(jobs, workspace, blog_id)


def _text_changed() -> ApiError:
    return ApiError(
        "conflict",
        "This blog was changed somewhere else. Reload it before saving.",
        fields={"text_version": "The saved text is a different version."},
    )


def _text_values(row: BlogRow, payload: UpdateBlog) -> dict:
    """Column values for edited text, with everything that is computed from it."""
    old_title = row.title
    title = row.title if payload.title is None else payload.title
    markdown = row.markdown if payload.markdown is None else payload.markdown
    if payload.title is not None and payload.markdown is None:
        # Keep the article's own title line in step, since the caller sent no new text.
        found = headings(markdown)
        if found and found[0][1] == 1 and found[0][2] == old_title:
            lines = markdown.split("\n")
            lines[found[0][0]] = f"# {payload.title}"
            markdown = "\n".join(lines)
    ids = exporter.referenced_images(markdown)
    stored = {image["id"]: image["url"] for image in row.images if image["state"] == "done"}
    total = count_words(markdown)
    seo = None
    if markdown.strip():
        previous = Seo.model_validate(row.seo) if row.seo else None
        seo = reanalyse(
            previous, old_title=old_title, title=title, topic=row.topic, markdown=markdown,
            language=row.input["language"],
        )  # fmt: skip
    return {
        "title": title, "markdown": markdown, "word_count": total, "reading_minutes": reading_minutes(total),
        "excerpt": excerpt(markdown),
        "cover_url": next((stored[image_id] for image_id in ids if image_id in stored), None),
        "seo": seo.model_dump() if seo else None, "seo_score": seo.score if seo else None,
    }  # fmt: skip


@router.delete("/{blog_id}", status_code=204)
def delete_blog(blog_id: str, session: SessionDep, jobs: JobsDep, workspace: WorkspaceDep) -> Response:
    with jobs.admission:
        _load(session, workspace, blog_id)
        session.rollback()  # end the read transaction before cancel writes through another connection
        jobs.cancel(blog_id)
        repo.delete_blog(session, blog_id)
        session.commit()
    return Response(status_code=204)


@router.post("/{blog_id}/cancel", status_code=202)
def cancel_blog(blog_id: str, session: SessionDep, jobs: JobsDep, workspace: WorkspaceDep) -> Blog:
    _load(session, workspace, blog_id)
    session.rollback()
    if not jobs.cancel(blog_id):
        raise ApiError("conflict", "This blog is not being written, so there is nothing to stop.")
    return _snapshot(jobs, workspace, blog_id)


@router.post("/{blog_id}/retry", status_code=202)
def retry_blog(
    blog_id: str, session: SessionDep, jobs: JobsDep, settings: SettingsDep, workspace: WorkspaceDep,
    ip_hash: IpHashDep,
) -> Blog:  # fmt: skip
    with jobs.admission:
        row = _load(session, workspace, blog_id, lock=True)
        if row.status not in ("failed", "cancelled"):
            raise ApiError("conflict", "Only a failed or stopped blog can be retried.")
        spend_generation(session, settings, workspace, ip_hash)
        repo.delete_images(session, blog_id)
        for key, value in repo.initial_values(row.topic).items():
            setattr(row, key, value)
        row.text_version += 1
        row.demo = jobs.providers.demo
        row.updated_at = utcnow()
        queued = repo.to_blog(row)
        jobs.launch(session, row)
    return queued


@router.post("/{blog_id}/refine", responses={502: {"model": ErrorResponse}})
def refine_blog(
    blog_id: str, payload: RefineRequest, session: SessionDep, jobs: JobsDep, settings: SettingsDep,
    workspace: WorkspaceDep, ip_hash: IpHashDep,
) -> RefineResponse:  # fmt: skip
    row = _load(session, workspace, blog_id)
    if row.status in repo.ACTIVE:
        raise ApiError("conflict", "This blog is still being written. Wait for it to finish, or stop it.")
    if not row.markdown.strip():
        raise ApiError("conflict", "This blog has no text to rewrite.")
    # Read everything first: the model call is slow and must not hold a database connection.
    title = row.title
    section = require_section(row.markdown, payload.heading, payload.section_index)
    evidence = [Evidence.model_validate(item) for item in row.evidence]
    session.rollback()
    if not _refine_slots.acquire(blocking=False):
        raise ApiError("rate_limited", "Too many rewrites are running. Try again shortly.", retry_after=10)
    try:
        with jobs.admission:
            spend_refine(session, settings, workspace, ip_hash)
            session.commit()
        text = refine_section(
            jobs.providers.llm, section, title=title, instruction=payload.instruction, evidence=evidence,
        )  # fmt: skip
    finally:
        _refine_slots.release()
    return RefineResponse(markdown=text)


@router.get("/{blog_id}/export", response_class=Response)
def export_blog(
    blog_id: str,
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    workspace: WorkspaceDep,
    file_format: Annotated[Literal["md", "html", "docx", "zip"], Query(alias="format")] = "md",
) -> Response:
    row = _load(session, workspace, blog_id)
    if row.status in repo.ACTIVE or not row.markdown.strip():
        raise ApiError("conflict", "This blog has no finished text to export yet.")
    title, text, language = row.title, row.markdown, row.input["language"]
    description = (row.seo or {}).get("meta_description") or row.excerpt
    base = settings.public_base_url or _request_base(request, settings.trusted_proxy_hops)
    images = {}
    if file_format != "md":
        ids = exporter.referenced_images(text)
        stored = repo.get_images(session, blog_id, ids)
        images = {image_id: stored[image_id] for image_id in ids if image_id in stored}
    # Rendering can wait and is slow, so give the connection back first. The images stay readable.
    session.close()
    busy = ApiError("rate_limited", "The server is busy exporting. Try again shortly.", retry_after=10)
    if not _export_queue.acquire(blocking=False):
        raise busy
    try:
        if not _export_slots.acquire(timeout=20):
            raise busy
        try:
            result = _render(file_format, title, text, description, language, images, base)
        finally:
            _export_slots.release()
    finally:
        _export_queue.release()
    return Response(
        result.content,
        media_type=result.media_type,
        headers={
            "Content-Disposition": exporter.content_disposition(title, result.extension),
            "Cache-Control": "no-store",
        },
    )


def _render(
    file_format: str, title: str, text: str, description: str, language: str, images: exporter.Images,
    base: str,
) -> exporter.ExportFile:  # fmt: skip
    if file_format == "md":
        return exporter.to_markdown(title, text, base)
    if file_format == "html":
        return exporter.to_html(title, text, description, language, images)
    if file_format == "docx":
        return exporter.to_docx(title, text, description, images)
    return exporter.to_zip(title, text, description, language, images)


def _request_base(request: Request, trusted_hops: int) -> str:
    scheme = request.url.scheme
    if trusted_hops and request.headers.get("x-forwarded-proto", "").split(",")[-1].strip() == "https":
        scheme = "https"
    return f"{scheme}://{request.url.netloc}"


@router.get(
    "/{blog_id}/events",
    response_class=StreamingResponse,
    responses={200: {"content": {"text/event-stream": {}}}},
)
async def blog_events(blog_id: str, jobs: JobsDep, workspace: WorkspaceDep) -> StreamingResponse:
    subscription = Subscription(asyncio.get_running_loop())
    run, first, ended = await run_in_threadpool(_subscribe, jobs, workspace, blog_id, subscription)

    async def stream() -> AsyncIterator[bytes]:
        # Starlette cancels this generator when the client goes away, which runs the finally block.
        try:
            yield first.encode()
            if not ended and run is None:
                async for frame in _follow_remote(jobs, workspace, blog_id):
                    yield frame
                return
            while not ended:
                try:
                    event = await subscription.next(PING_SECONDS)
                except TimeoutError:
                    yield b": ping\n\n"
                    continue
                if event is None:
                    return
                yield event.encode()
                if event.type in TERMINAL_EVENTS:
                    return
        finally:
            if run:
                run.unsubscribe(subscription)

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        # X-Accel-Buffering stops nginx-style proxies from holding events back.
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


def _subscribe(
    jobs: JobManager, workspace: str, blog_id: str, subscription: Subscription
) -> tuple[LiveRun | None, Event, bool]:
    """Register for events and read the snapshot as one step, so nothing falls between the two.

    Returns the run to follow, the first event, and whether the blog has already ended. An unfinished
    blog without a run belongs to another instance, or to one that has just crashed.
    """
    run = jobs.hub.get(blog_id)
    if run is not None:
        with run.lock, jobs.db.session() as session:
            row = _load(session, workspace, blog_id)
            if row.run_id == run.run_id and not run.closed:
                snapshot = Event(run.last_id, "snapshot", to_json(read_live(session, run, row)))
                if len(run.subscribers) >= MAX_SUBSCRIBERS_PER_BLOG:
                    raise ApiError("rate_limited", "This blog is open in too many places.", retry_after=15)
                run.subscribers.append(subscription)
                return run, snapshot, False
    blog = _snapshot(jobs, workspace, blog_id)
    return None, Event(0, "snapshot", to_json(blog)), blog.status not in repo.ACTIVE


async def _follow_remote(jobs: JobManager, workspace: str, blog_id: str) -> AsyncIterator[bytes]:
    """Wait for a run owned by another instance to end, then report how. Happens during a deploy.

    Its live events cannot be seen from here, but keeping the stream open saves the client from
    reconnecting in a loop, and it still learns the outcome.
    """
    waited = 0.0
    while True:
        await asyncio.sleep(REMOTE_POLL_SECONDS)
        waited += REMOTE_POLL_SECONDS
        try:
            blog = await run_in_threadpool(_snapshot, jobs, workspace, blog_id)
        except ApiError:
            yield Event(1, "cancelled", "{}").encode()  # deleted, which cancels first
            return
        if blog.status == "completed":
            yield Event(1, "done", to_json(blog)).encode()
        elif blog.status == "failed":
            error = blog.error.model_dump() if blog.error else None
            yield Event(1, "failed", to_json({"error": error})).encode()
        elif blog.status == "cancelled":
            yield Event(1, "cancelled", "{}").encode()
        elif jobs.hub.get(blog_id) is None:
            if waited >= PING_SECONDS:
                waited = 0.0
                yield b": ping\n\n"
            continue
        return
