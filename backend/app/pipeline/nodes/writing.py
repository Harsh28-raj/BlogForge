from __future__ import annotations

import time

from langgraph.runtime import Runtime

from app.pipeline import prompts
from app.pipeline.editing import assemble, keep_known_links, normalise_section
from app.pipeline.state import PipelineContext, PipelineState, SectionJob
from app.services.progress import Progress

DELTA_INTERVAL = 0.1


class DeltaBatcher:
    """Groups tokens so that each section publishes about ten events a second."""

    def __init__(self, progress: Progress, task_id: int) -> None:
        self._progress = progress
        self._task_id = task_id
        self._parts: list[str] = []
        self._last = 0.0

    def add(self, text: str) -> None:
        self._parts.append(text)
        if time.monotonic() - self._last >= DELTA_INTERVAL:
            self.flush()

    def flush(self) -> None:
        if self._parts:
            self._progress.section_delta(self._task_id, "".join(self._parts))
            self._parts.clear()
        self._last = time.monotonic()

    def restart(self) -> None:
        self._parts.clear()
        self._progress.section_started(self._task_id)


def worker(job: SectionJob, runtime: Runtime[PipelineContext]) -> PipelineState:
    ctx, task_id = runtime.context, job["task_id"]
    task = next(item for item in job["plan"].tasks if item.id == task_id)
    ctx.progress.section_started(task_id)
    batcher = DeltaBatcher(ctx.progress, task_id)
    raw = ctx.providers.llm.stream(
        prompts.section(job, task),
        on_text=batcher.add,
        on_restart=batcher.restart,
        cancelled=ctx.progress.cancelled,
    )
    batcher.flush()
    markdown = keep_known_links(normalise_section(raw, task.title), [item.url for item in job["evidence"]])
    ctx.progress.section_done(task_id, markdown)
    return {"sections": [(task_id, markdown)]}


def merge(state: PipelineState, runtime: Runtime[PipelineContext]) -> PipelineState:
    progress = runtime.context.progress
    progress.stage("writing", "done")
    progress.stage("editing", "active")
    markdown = assemble(state["plan"].blog_title, state["sections"], state["evidence"])
    progress.markdown(markdown)
    progress.stage("editing", "done")
    return {"markdown": markdown}
