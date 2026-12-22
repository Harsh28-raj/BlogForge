from __future__ import annotations

import logging

from langgraph.runtime import Runtime

from app.core.text import plain_text
from app.pipeline import prompts
from app.pipeline.errors import ProviderError
from app.pipeline.state import PipelineContext, PipelineState, SeoProposal
from app.services.seo import analyse, fallback_metadata, metadata_from_proposal

logger = logging.getLogger(__name__)


def seo(state: PipelineState, runtime: Runtime[PipelineContext]) -> PipelineState:
    ctx, data, plan, markdown = runtime.context, state["input"], state["plan"], state["markdown"]
    ctx.progress.stage("seo", "active")
    opening = plain_text(min(state["sections"])[1])
    try:
        proposal = ctx.providers.llm.structured(
            prompts.seo(data, plan.blog_title, opening, [task.title for task in plan.tasks]),
            SeoProposal,
            cancelled=ctx.progress.cancelled,
        )
        metadata = metadata_from_proposal(
            plan.blog_title, proposal.meta_title, proposal.meta_description, proposal.keywords
        )
    except ProviderError as error:
        logger.warning("SEO suggestions failed, using computed metadata", extra={"reason": error.message})
        metadata = fallback_metadata(plan.blog_title, data.topic, markdown)
    result = analyse(plan.blog_title, markdown, metadata, language=data.language)
    ctx.progress.stage("seo", "done")
    return {"seo": result}
