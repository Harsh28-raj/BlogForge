from __future__ import annotations

import re

from langgraph.runtime import Runtime

from app.core.text import one_line, truncate
from app.pipeline import prompts
from app.pipeline.state import RECENCY_DAYS, PipelineContext, PipelineState, RouterDecision

NO_SEARCH = "Web search is not set up on this server, so this article is written without live sources."


def router(state: PipelineState, runtime: Runtime[PipelineContext]) -> PipelineState:
    data, ctx = state["input"], runtime.context
    ctx.progress.stage("routing", "active")
    if data.research == "never":
        mode, reason, queries = "closed_book", "Research was turned off for this blog.", []
    else:
        decision = ctx.providers.llm.structured(
            prompts.route(data), RouterDecision, cancelled=ctx.progress.cancelled
        )
        mode, reason = decision.mode, truncate(decision.reason, 400)
        queries = list(dict.fromkeys(query for item in decision.queries if (query := one_line(item)[:200])))[
            :6
        ]
        if data.research == "always" and mode == "closed_book":
            mode, reason = "hybrid", "You asked for research on this topic."
        if mode == "closed_book":
            queries = []
        elif not queries:
            queries = [truncate(re.sub(r"[\"<>]", "", data.topic), 200)]
        if mode != "closed_book" and ctx.providers.search is None:
            reason, queries = f"{reason} {NO_SEARCH}", []
    ctx.progress.route(mode, reason, queries)
    ctx.progress.stage("routing", "done")
    return {"mode": mode, "reason": reason, "queries": queries, "recency_days": RECENCY_DAYS[mode]}
