"""The writing graph.

    router -> research -> orchestrator -> worker (one per section, in parallel) -> merge
           -> plan_images -> illustrate (one per image, in parallel) -> place_images -> seo

The graph is compiled once; everything specific to a run arrives in its state and context.
"""

from __future__ import annotations

from langgraph.graph import END, START, StateGraph

from app.pipeline.nodes.images import fan_out_images, illustrate, place_images, plan_images
from app.pipeline.nodes.planning import fan_out_sections, orchestrator
from app.pipeline.nodes.research import research
from app.pipeline.nodes.routing import router
from app.pipeline.nodes.seo import seo
from app.pipeline.nodes.writing import merge, worker
from app.pipeline.state import PipelineContext, PipelineState
from app.schemas.blog import CreateBlog, Seo


def _build():
    graph = StateGraph(PipelineState, context_schema=PipelineContext)
    graph.add_node("router", router)
    graph.add_node("research", research)
    graph.add_node("orchestrator", orchestrator)
    graph.add_node("worker", worker)
    graph.add_node("merge", merge)
    graph.add_node("plan_images", plan_images)
    graph.add_node("illustrate", illustrate)
    graph.add_node("place_images", place_images)
    graph.add_node("seo", seo)

    graph.add_edge(START, "router")
    # Research always runs so that it can record itself as skipped; it decides whether to search.
    graph.add_edge("router", "research")
    graph.add_edge("research", "orchestrator")
    graph.add_conditional_edges("orchestrator", fan_out_sections, ["worker"])
    graph.add_edge("worker", "merge")
    graph.add_edge("merge", "plan_images")
    graph.add_conditional_edges("plan_images", fan_out_images, ["illustrate", "place_images"])
    graph.add_edge("illustrate", "place_images")
    graph.add_edge("place_images", "seo")
    graph.add_edge("seo", END)
    return graph.compile()


_GRAPH = _build()


def run_pipeline(data: CreateBlog, context: PipelineContext, *, concurrency: int) -> Seo:
    """Run the graph once. Results are recorded through `context.progress` as they happen."""
    state = _GRAPH.invoke({"input": data}, {"max_concurrency": concurrency}, context=context)
    return state["seo"]
