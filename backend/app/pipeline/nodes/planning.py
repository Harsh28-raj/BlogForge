from __future__ import annotations

from langgraph.runtime import Runtime
from langgraph.types import Send

from app.core.text import one_line, truncate
from app.pipeline import prompts
from app.pipeline.editing import keep_known_links
from app.pipeline.state import SECTION_RANGE, PipelineContext, PipelineState, PlanDraft, SectionJob
from app.schemas.blog import CreateBlog, Evidence, Mode, Plan, Task


def orchestrator(state: PipelineState, runtime: Runtime[PipelineContext]) -> PipelineState:
    ctx, data = runtime.context, state["input"]
    ctx.progress.stage("planning", "active")
    low, _ = SECTION_RANGE[data.length]

    def enough_sections(draft: PlanDraft) -> None:
        if len(draft.tasks) < low:
            raise ValueError(f"tasks: give at least {low} tasks, not {len(draft.tasks)}")

    prompt = prompts.plan(
        data, state["mode"], state["evidence"], sources_missing=state.get("sources_missing", False)
    )
    draft = ctx.providers.llm.structured(
        prompt, PlanDraft, check=enough_sections, cancelled=ctx.progress.cancelled
    )
    plan = finalise_plan(draft, data, state["mode"], state["evidence"])
    ctx.progress.plan(plan)
    ctx.progress.stage("planning", "done")
    ctx.progress.stage("writing", "active")
    return {"plan": plan}


def finalise_plan(draft: PlanDraft, data: CreateBlog, mode: Mode, evidence: list[Evidence]) -> Plan:
    """Number the tasks and enforce the user's choices, whatever the model returned."""
    _, high = SECTION_RANGE[data.length]

    def heading(value: str, limit: int) -> str:
        # The outline is written from search results, so its titles must not carry links either.
        return truncate(keep_known_links(value.lstrip("# "), []), limit)

    tasks: list[Task] = []
    used: set[str] = set()
    for number, item in enumerate(draft.tasks[:high], start=1):
        base = heading(item.title, 120) or f"Part {number}"
        title, suffix = base, 2
        while title.casefold() in used:  # refine finds sections by heading, so headings must differ
            title, suffix = f"{base} ({suffix})", suffix + 1
        used.add(title.casefold())
        tasks.append(
            Task(
                id=number,
                title=title,
                goal=one_line(item.goal),
                bullets=[bullet for raw in item.bullets[:6] if (bullet := one_line(raw))] or [title],
                target_words=min(550, max(120, item.target_words)),
                tags=[tag for raw in item.tags[:6] if (tag := one_line(raw)[:40])],
                requires_research=item.requires_research and bool(evidence),
                requires_citations=(item.requires_citations or mode == "open_book") and bool(evidence),
                requires_code=item.requires_code,
            )
        )
    kind = draft.blog_kind
    if data.blog_kind != "auto":
        kind = data.blog_kind
    elif mode == "open_book":
        kind = "news_roundup"
    return Plan(
        blog_title=heading(draft.blog_title, 160) or truncate(data.topic, 160),
        audience=data.audience or one_line(draft.audience),
        tone=data.tone if data.tone != "auto" else one_line(draft.tone),
        blog_kind=kind,
        constraints=[item for raw in draft.constraints[:6] if (item := one_line(raw))],
        tasks=tasks,
    )


def fan_out_sections(state: PipelineState) -> list[Send]:
    plan = state["plan"]
    return [
        Send(
            "worker",
            SectionJob(
                task_id=task.id, plan=plan, input=state["input"], mode=state["mode"],
                evidence=state["evidence"],
            ),
        )
        for task in plan.tasks
    ]  # fmt: skip
