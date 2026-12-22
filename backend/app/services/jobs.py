"""Runs generations in this process, on a small thread pool.

Deploy one instance: live events are only published by the process that owns a run. Two instances do
overlap for a while during a deploy, though, so ownership is recorded in the database. Each process
renews a heartbeat on its own runs, and any process may fail a run whose heartbeat has gone stale.
That way neither instance touches the other's live runs, and a crash still leaves nothing stuck.
"""

from __future__ import annotations

import logging
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db import repository as repo
from app.db.models import BlogRow, new_id, utcnow
from app.db.session import Database
from app.pipeline.errors import ProviderError, RunCancelled, RunTimedOut
from app.pipeline.graph import run_pipeline
from app.pipeline.providers.base import Providers
from app.pipeline.state import PipelineContext
from app.schemas.blog import CreateBlog, ErrorInfo
from app.services.events import EventHub, LiveRun
from app.services.progress import Progress, stop_run

logger = logging.getLogger(__name__)


class JobManager:
    def __init__(self, db: Database, settings: Settings, providers: Providers) -> None:
        self.db = db
        self.settings = settings
        self.providers = providers
        self.hub = EventHub()
        # Held while checking limits and changing what a blog is, so those checks cannot race.
        self.admission = threading.Lock()
        self._pool = ThreadPoolExecutor(settings.max_concurrent_jobs, thread_name_prefix="blog")
        self._stopping = threading.Event()
        self._heart = threading.Thread(target=self._beat_forever, name="heartbeat", daemon=True)

    def start(self) -> None:
        self.recover()
        self._heart.start()

    def recover(self) -> None:
        """Fail runs that no living process is renewing, whichever process started them."""
        stale_before = utcnow() - timedelta(seconds=self.settings.orphan_after_seconds)
        with self.db.session.begin() as session:
            count = repo.fail_orphans(session, stale_before)
        if count:
            logger.warning("marked interrupted runs as failed", extra={"count": count})

    def beat(self) -> None:
        """Renew this process's runs, and stop any that it no longer owns."""
        # launch() opens a run before committing its row. The lock keeps that gap out of sight here.
        with self.admission:
            runs = self.hub.runs()
            with self.db.session.begin() as session:
                lost = [run for run in runs if not repo.beat(session, run.blog_id, run.run_id)]
        for run in lost:
            # A run that has just finished also lands here; it is closed already, so this is harmless.
            run.cancelled.set()
            run.close()

    def _beat_forever(self) -> None:
        while not self._stopping.wait(self.settings.heartbeat_seconds):
            try:
                self.beat()
                self.recover()
            except Exception:
                logger.exception("heartbeat failed")

    def shutdown(self) -> None:
        """Fail the runs this process holds, and only those: another instance may be running too."""
        self._stopping.set()
        if self._heart.is_alive():
            self._heart.join(timeout=5)
        error = ErrorInfo(**repo.INTERRUPTED)
        for run in self.hub.runs():
            with run.lock:
                try:
                    if stop_run(self.db, run, "failed", error):
                        run.publish("failed", {"error": error.model_dump()})
                except Exception:
                    logger.exception("could not record an interrupted run")
                run.cancelled.set()
                run.close()
        self._pool.shutdown(wait=False, cancel_futures=True)

    def launch(self, session: Session, row: BlogRow) -> None:
        """Commit `row` as a queued run and start it.

        The live run is opened before the commit, so nobody can see a queued blog without one.
        """
        row.run_id = new_id()
        row.heartbeat_at = utcnow()
        run = self.hub.open(row.id, row.run_id)
        try:
            session.commit()
            self._pool.submit(self._execute, run, CreateBlog.model_validate(row.input))
        except BaseException:
            self.hub.release(run)
            raise

    def cancel(self, blog_id: str) -> bool:
        """Stop a run. Takes effect at once for readers; the worker thread stops at its next check.

        Returns False if the run had already ended.
        """
        with self.db.session() as session:
            row = session.get(BlogRow, blog_id)
            if row is None or row.status not in repo.ACTIVE:
                return False
            run_id = row.run_id
        run = self.hub.get(blog_id)
        if run is None or run.run_id != run_id:
            # Another instance owns it. Ending the row is enough: that owner's next write is refused.
            run = LiveRun(blog_id, run_id)
        with run.lock:
            if not stop_run(self.db, run, "cancelled", None):
                return False
            run.cancelled.set()
            run.publish("cancelled", {})
        return True

    def _execute(self, run: LiveRun, data: CreateBlog) -> None:
        log = {"blog_id": run.blog_id, "run_id": run.run_id}
        progress = Progress(self.db, run, timeout=self.settings.run_timeout_seconds)
        context = PipelineContext(self.providers, progress, self.settings.max_images_per_blog)
        try:
            progress.start()
            logger.info("run started", extra=log)
            seo = run_pipeline(data, context, concurrency=self.settings.worker_concurrency)
            progress.complete(seo)
            logger.info("run completed", extra=log)
        except RunCancelled:
            logger.info("run stopped", extra=log)
        except RunTimedOut:
            self._fail(progress, "timeout", "Writing took too long and was stopped. Retry to run it again.")
        except ProviderError as error:
            logger.warning("run failed", extra={**log, "reason": error.message})
            self._fail(progress, "rate_limited" if error.rate_limited else "provider_error", error.message)
        except Exception:
            logger.exception("run crashed", extra=log)
            self._fail(progress, "internal_error", "Something went wrong on our side. Retry to run it again.")
        finally:
            self.hub.release(run)

    @staticmethod
    def _fail(progress: Progress, code: str, message: str) -> None:
        try:
            progress.fail(ErrorInfo(code=code, message=message))
        except Exception:
            # Usually a lost database. With no more heartbeats, the orphan check will fail the run.
            logger.exception("could not record a failed run")
