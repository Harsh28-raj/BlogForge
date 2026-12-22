"""Records a run: every step is persisted, then published, as one atomic change."""

from __future__ import annotations

import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy.orm import Session

from app.core.text import count_words, excerpt, reading_minutes
from app.db import repository as repo
from app.db.models import BlogRow, ImageRow, new_id, utcnow
from app.db.session import Database
from app.pipeline.errors import RunCancelled, RunTimedOut
from app.schemas.blog import (
    Blog,
    BlogImage,
    ErrorInfo,
    Evidence,
    Mode,
    Plan,
    Section,
    Seo,
    Stage,
    StageInfo,
    StageState,
)
from app.services.events import LiveRun


def read_live(session: Session, run: LiveRun | None, row: BlogRow) -> Blog:
    """Build a snapshot, adding text that has been streamed but not yet persisted.

    The caller must hold `run.lock` and must have loaded `row` while holding it.
    """
    blog = repo.to_blog(row)
    if run and run.run_id == row.run_id and row.status in repo.ACTIVE:
        for section in blog.sections:
            if section.state == "writing" and (text := run.partial.get(section.task_id)):
                section.markdown = text
                section.word_count = count_words(text)
    return blog


class Progress:
    def __init__(self, db: Database, run: LiveRun, *, timeout: float) -> None:
        self._db = db
        self._run = run
        self._deadline = time.monotonic() + timeout
        self._stages = {stage["stage"]: StageInfo(**stage) for stage in repo.fresh_stages()}
        self._sections: dict[int, Section] = {}
        self._images: dict[str, BlogImage] = {}
        self._image_order: dict[str, int] = {}

    @property
    def cancelled(self) -> threading.Event:
        return self._run.cancelled

    def check(self) -> None:
        """Raise if the run should stop. Called between units of work and between tokens."""
        if self._run.cancelled.is_set():
            raise RunCancelled
        if time.monotonic() > self._deadline:
            raise RunTimedOut

    @contextmanager
    def _step(self) -> Iterator[None]:
        with self._run.lock:
            self.check()
            yield

    def _save(self, image_row: ImageRow | None = None, /, **values: object) -> None:
        with self._db.session.begin() as session:
            if not repo.update_active_run(session, self._run.blog_id, self._run.run_id, values):
                raise RunCancelled  # deleted, cancelled or superseded
            if image_row:
                session.add(image_row)

    def start(self) -> None:
        with self._step():
            self._save(status="running", started_at=utcnow())

    def stage(self, stage: Stage, state: StageState) -> None:
        with self._step():
            info = self._stages[stage]
            info.state = state
            now = utcnow()
            if state == "active":
                info.started_at = now
            elif state == "done":
                info.finished_at = now
            values: dict[str, object] = {"stages": [s.model_dump() for s in self._stages.values()]}
            if state == "active":
                values["stage"] = stage
            self._save(**values)
            self._run.publish("stage", {"stage": stage, "state": state})

    def stage_state(self, stage: Stage) -> StageState:
        return self._stages[stage].state

    def route(self, mode: Mode, reason: str, queries: list[str]) -> None:
        with self._step():
            self._save(mode=mode, mode_reason=reason, queries=queries)
            self._run.publish("route", {"mode": mode, "reason": reason, "queries": queries})

    def evidence(self, items: list[Evidence]) -> None:
        with self._step():
            data = [item.model_dump() for item in items]
            self._save(evidence=data, evidence_count=len(data))
            self._run.publish("evidence", {"items": data})

    def plan(self, plan: Plan) -> None:
        with self._step():
            self._sections = {task.id: Section(task_id=task.id, title=task.title) for task in plan.tasks}
            sections = self._dump_sections()
            self._save(
                plan=plan.model_dump(), sections=sections, title=plan.blog_title, blog_kind=plan.blog_kind
            )
            self._run.publish("plan", {"plan": plan.model_dump(), "sections": sections})

    def _dump_sections(self) -> list[dict]:
        return [section.model_dump() for section in self._sections.values()]

    def section_started(self, task_id: int) -> None:
        """Also used to restart a section after a failed attempt, which clears streamed text."""
        self._set_section(task_id, "writing", "")

    def section_done(self, task_id: int, markdown: str) -> None:
        self._set_section(task_id, "done", markdown)

    def _set_section(self, task_id: int, state: str, markdown: str) -> None:
        with self._step():
            section = self._sections[task_id].model_copy(
                update={"state": state, "markdown": markdown, "word_count": count_words(markdown)}
            )
            self._sections[task_id] = section
            self._run.partial.pop(task_id, None)
            total = sum(item.word_count for item in self._sections.values())
            self._save(
                sections=self._dump_sections(), word_count=total, reading_minutes=reading_minutes(total)
            )
            self._run.publish("section", section)

    def section_delta(self, task_id: int, text: str) -> None:
        with self._step():
            self._run.partial[task_id] = self._run.partial.get(task_id, "") + text
            self._run.publish("section_delta", {"task_id": task_id, "text": text})

    def markdown(self, markdown: str) -> None:
        with self._step():
            total = count_words(markdown)
            self._save(
                markdown=markdown, word_count=total, reading_minutes=reading_minutes(total),
                excerpt=excerpt(markdown),
            )  # fmt: skip

    def image_started(self, task_id: int, alt: str, caption: str) -> str:
        image = BlogImage(id=new_id(), alt=alt, caption=caption)
        with self._run.lock:
            self._image_order[image.id] = task_id
        self._set_image(image)
        return image.id

    def image_done(self, image_id: str, data: bytes, mime: str) -> BlogImage:
        image = self._images[image_id].model_copy(update={"state": "done", "url": repo.image_url(image_id)})
        self._set_image(image, ImageRow(id=image_id, blog_id=self._run.blog_id, mime=mime, data=data))
        return image

    def image_failed(self, image_id: str) -> None:
        self._set_image(self._images[image_id].model_copy(update={"state": "failed"}))

    def _set_image(self, image: BlogImage, row: ImageRow | None = None) -> None:
        with self._step():
            self._images[image.id] = image
            values: dict[str, object] = {"images": [item.model_dump() for item in self._images.values()]}
            if finished := [item for item in self._images.values() if item.state == "done"]:
                # Images finish in any order; the cover is the one that comes first in the article.
                values["cover_url"] = min(finished, key=lambda item: self._image_order[item.id]).url
            self._save(row, **values)
            self._run.publish("image", image)

    def complete(self, seo: Seo) -> None:
        with self._step():
            with self._db.session.begin() as session:
                row = session.get(BlogRow, self._run.blog_id)
                if row is None:
                    raise RunCancelled
                elapsed = utcnow() - (row.started_at or row.created_at)
                values = {
                    "status": "completed",
                    "stage": None,
                    "seo": seo.model_dump(),
                    "seo_score": seo.score,
                    "duration_ms": int(elapsed.total_seconds() * 1000),
                }
                if not repo.update_active_run(session, row.id, self._run.run_id, values):
                    raise RunCancelled
                session.refresh(row)
                blog = repo.to_blog(row)
            self._run.publish("done", blog)

    def fail(self, error: ErrorInfo) -> None:
        with self._run.lock:
            if stop_run(self._db, self._run, "failed", error):
                self._run.publish("failed", {"error": error.model_dump()})


def stop_run(db: Database, run: LiveRun, status: str, error: ErrorInfo | None) -> bool:
    """End a run early in the database. The caller holds the run lock. False if it already ended."""
    with db.session.begin() as session:
        row = session.get(BlogRow, run.blog_id)
        if row is None or row.run_id != run.run_id or row.status not in repo.ACTIVE:
            return False
        for section in row.sections:
            if section["state"] == "writing" and (text := run.partial.get(section["task_id"])):
                section["markdown"] = text
                section["word_count"] = count_words(text)
        values = repo.stopped_values(row, status, error.model_dump() if error else None)
        # Plain UPDATE: the JSON lists were edited in place, which attribute tracking cannot see.
        return repo.update_active_run(session, run.blog_id, run.run_id, values)
