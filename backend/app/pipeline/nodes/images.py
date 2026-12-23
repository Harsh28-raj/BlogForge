from __future__ import annotations

import logging

from langgraph.runtime import Runtime
from langgraph.types import Send

from app.core.text import plain_text, truncate
from app.pipeline import prompts
from app.pipeline.editing import assemble, image_markdown
from app.pipeline.errors import ProviderError
from app.pipeline.providers.base import with_retry
from app.pipeline.state import ImageJob, ImagePlan, ImageSpec, PipelineContext, PipelineState

logger = logging.getLogger(__name__)


def plan_images(state: PipelineState, runtime: Runtime[PipelineContext]) -> PipelineState:
    """Ask only which sections need an image. The article itself is never sent back by the model."""
    ctx, plan = runtime.context, state["plan"]
    if not state["input"].include_images or ctx.providers.images is None or ctx.max_images == 0:
        ctx.progress.stage("images", "skipped")
        return {"image_specs": []}
    ctx.progress.stage("images", "active")
    sections = [(task_id, plain_text(text)) for task_id, text in sorted(state["sections"])]
    try:
        proposal = ctx.providers.llm.structured(
            prompts.images(state["input"], plan, sections, ctx.max_images),
            ImagePlan,
            cancelled=ctx.progress.cancelled,
        )
    except ProviderError as error:
        logger.warning("image planning failed, continuing without images", extra={"reason": error.message})
        return {"image_specs": []}

    known = {task.id for task in plan.tasks}
    specs: dict[int, ImageSpec] = {}
    for spec in proposal.images:
        if spec.task_id in known:
            specs.setdefault(spec.task_id, spec)
    return {"image_specs": list(specs.values())[: ctx.max_images]}


def fan_out_images(state: PipelineState) -> list[Send] | str:
    return [Send("illustrate", ImageJob(spec=spec)) for spec in state["image_specs"]] or "place_images"


def illustrate(job: ImageJob, runtime: Runtime[PipelineContext]) -> PipelineState:
    ctx, spec = runtime.context, job["spec"]
    provider = ctx.providers.images
    assert provider is not None
    alt, caption = truncate(spec.alt, 250), truncate(spec.caption, 250)
    image_id = ctx.progress.image_started(spec.task_id, alt, caption)
    try:
        result = with_retry(
            lambda: provider.generate(spec.prompt[:2000]),
            attempts=min(3, ctx.providers.attempts),
            cancelled=ctx.progress.cancelled,
            max_wait=30,
            base_delay=ctx.providers.base_delay,
        )
    except ProviderError as error:
        logger.warning("image failed", extra={"reason": error.message})
        ctx.progress.image_failed(image_id)
        return {"placed_images": []}
    image = ctx.progress.image_done(image_id, result.data, result.mime)
    return {"placed_images": [{"task_id": spec.task_id, "markdown": image_markdown(image.url, alt, caption)}]}


def place_images(state: PipelineState, runtime: Runtime[PipelineContext]) -> PipelineState:
    progress = runtime.context.progress
    placed = {item["task_id"]: item["markdown"] for item in state.get("placed_images", [])}
    markdown = state["markdown"]
    if placed:
        markdown = assemble(state["plan"].blog_title, state["sections"], state["evidence"], placed)
        progress.markdown(markdown)
    if progress.stage_state("images") == "active":
        progress.stage("images", "done")
    return {"markdown": markdown}
