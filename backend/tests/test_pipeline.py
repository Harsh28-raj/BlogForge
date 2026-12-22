from __future__ import annotations

import json
import threading
from datetime import date

import pytest
from pydantic import BaseModel

from app.core.text import model_text
from app.pipeline.editing import assemble, image_markdown, keep_known_links, normalise_section
from app.pipeline.errors import ProviderError, RunCancelled
from app.pipeline.nodes.planning import finalise_plan
from app.pipeline.nodes.research import prefer_recent, safe_url, usable_results
from app.pipeline.providers.base import (
    LanguageModel,
    Prompt,
    SearchResult,
    strict_schema,
    wait_advice,
    with_retry,
)
from app.pipeline.providers.demo import DemoImages, DemoModel, DemoSearch
from app.pipeline.state import PlanDraft
from app.schemas.blog import CreateBlog, Evidence
from tests.conftest import demo_providers

SECRET = "gsk_secret_from_provider_error"


class FailingModel:
    """Fails `failures` times for the given tasks, then behaves like the demo model."""

    def __init__(
        self, tasks: set[str], failures: int = 10**6, *, partial: bool = False, retryable: bool = True
    ):
        self.name = "failing"
        self.tasks, self.failures, self.partial, self.retryable = tasks, failures, partial, retryable
        self.demo = DemoModel(0)
        self.lock = threading.Lock()

    def _maybe_fail(self, prompt: Prompt) -> bool:
        with self.lock:
            if prompt.task in self.tasks and self.failures > 0:
                self.failures -= 1
                return True
            return False

    def _error(self) -> ProviderError:
        error = ProviderError("The language model is not responding. Please retry.", retryable=self.retryable)
        error.__cause__ = RuntimeError(SECRET)
        return error

    def structured(self, prompt, schema):
        if self._maybe_fail(prompt):
            raise self._error()
        return self.demo.structured(prompt, schema)

    def stream(self, prompt):
        if self._maybe_fail(prompt):
            if self.partial:
                yield "half a sentence that must disappear"
            raise self._error()
        yield from self.demo.stream(prompt)


def llm(*providers, attempts=2) -> LanguageModel:
    return LanguageModel(providers, attempts=attempts, base_delay=0)


def test_provider_failure_is_reported_without_leaking_details(make_api):
    api = make_api(demo_providers(llm=llm(FailingModel({"section"}))))
    blog = api.create()
    events = api.events(blog["id"])
    final = api.request("GET", f"/blogs/{blog['id']}")
    body = final.json()
    assert body["status"] == "failed" and body["stage"] == "writing"
    assert body["error"] == {
        "code": "provider_error", "message": "The language model is not responding. Please retry."
    }  # fmt: skip
    if events[-1][0] == "failed":
        assert events[-1][1] == {"error": body["error"]}
    assert SECRET not in final.text
    assert api.request("GET", "/blogs?status=failed").json()["total"] == 1


def test_unexpected_crash_fails_the_blog_politely(make_api):
    class Broken(DemoModel):
        def structured(self, prompt, schema):
            raise KeyError(SECRET)

    api = make_api(demo_providers(llm=llm(Broken(0))))
    response = api.generate()
    assert response["error"]["code"] == "internal_error"
    assert SECRET not in json.dumps(response)


def test_interrupted_section_restarts_cleanly(make_api):
    api = make_api(demo_providers(llm=llm(FailingModel({"section"}, 2, partial=True), attempts=4)))
    blog = api.generate()
    assert blog["status"] == "completed"
    assert "must disappear" not in blog["markdown"]


def test_second_model_takes_over(make_api):
    providers = demo_providers(llm=llm(FailingModel({"plan", "section"}, retryable=False), DemoModel(0)))
    assert make_api(providers).generate()["status"] == "completed"


@pytest.mark.parametrize("task", ["images", "seo", "sources"])
def test_optional_steps_degrade(make_api, task):
    blog = make_api(demo_providers(llm=llm(FailingModel({task})))).generate()
    assert blog["status"] == "completed"
    assert blog["seo"]["keywords"] and blog["seo"]["meta_description"]
    assert {stage["state"] for stage in blog["stages"]} == {"done"}
    assert bool(blog["images"]) == (task != "images")


def test_one_failed_image_leaves_no_trace_in_the_article(make_api):
    class OneBadImage(DemoImages):
        def generate(self, prompt):
            if prompt.startswith("flow"):
                raise ProviderError(SECRET)
            return super().generate(prompt)

    blog = make_api(demo_providers(images=OneBadImage(0))).generate()
    assert blog["status"] == "completed"
    by_state = {image["state"]: image for image in blog["images"]}
    assert set(by_state) == {"done", "failed"}
    assert by_state["failed"]["url"] == ""
    assert blog["markdown"].count("![") == 1
    assert "[[" not in blog["markdown"]
    assert "undefined" not in blog["markdown"] and "](" + '""' not in blog["markdown"]
    assert SECRET not in blog["markdown"]


def test_all_images_failing_still_completes(make_api):
    class NoImages(DemoImages):
        def generate(self, prompt):
            raise ProviderError("no", retryable=True)

    blog = make_api(demo_providers(images=NoImages(0))).generate()
    assert blog["status"] == "completed" and "![" not in blog["markdown"] and blog["cover_url"] is None


class ScriptedSearch:
    def __init__(self, results=(), error: bool = False):
        self.results, self.error = list(results), error

    def search(self, query, *, news, since, until):
        if self.error:
            raise ProviderError("Web search is not responding.", retryable=True)
        return self.results


@pytest.mark.parametrize(
    ("search", "expected"),
    [
        (ScriptedSearch(), "no usable sources"),
        (ScriptedSearch(error=True), "Web search failed"),
        (None, "not set up"),
    ],
)
def test_missing_research_is_recorded_honestly(make_api, search, expected):
    blog = make_api(demo_providers(search=search)).generate(topic="Latest news about solar power")
    assert blog["status"] == "completed"
    assert blog["mode"] == "closed_book"
    assert expected in blog["mode_reason"]
    assert blog["evidence"] == []
    assert "](http" not in blog["markdown"]


def test_partial_search_failure_is_noted(make_api):
    class Flaky(DemoSearch):
        def search(self, query, **options):
            if "best practices" in query:
                raise ProviderError("down")
            return super().search(query, **options)

    blog = make_api(demo_providers(search=Flaky(0))).generate()
    assert blog["mode"] == "hybrid" and blog["evidence"]
    assert "Some searches failed" in blog["mode_reason"]


def test_run_timeout(make_api):
    blog = make_api(run_timeout_seconds=0.000001).generate()
    assert (blog["status"], blog["error"]["code"]) == ("failed", "timeout")


def result(url: str, published: str | None, score: float = 0.5) -> SearchResult:
    return SearchResult(url, url, "text", published, score)


def test_news_keeps_undated_sources_and_falls_back_to_older_ones():
    cutoff, as_of = date(2025, 3, 1), date(2025, 3, 8)
    old, undated, fresh = result("a", "2024-01-01"), result("b", None), result("c", "2025-03-05")
    assert prefer_recent([old, undated, fresh], cutoff, as_of) == ([fresh, undated], "")
    items, note = prefer_recent([old, undated], cutoff, as_of)
    assert items == [undated] and "unconfirmed" in note
    items, note = prefer_recent([old], cutoff, as_of)
    assert items == [old] and "older sources" in note
    assert prefer_recent([], cutoff, as_of) == ([], "")


def test_source_urls_are_checked():
    assert safe_url("javascript:alert(1)") is None
    assert safe_url("ftp://a.example/x") is None
    assert safe_url("https://") is None
    assert safe_url("https://a.example)[x](https://evil.example/") is None
    assert safe_url("https://a.example@evil.example/") is None
    assert safe_url("https://a.example/Foo_(bar)#part") == "https://a.example/Foo_%28bar%29"
    kept = usable_results(
        [result("https://a.example/", None, 0.1), result("https://a.example/#x", None, 0.9)]
    )
    assert len(kept) == 1 and kept[0].score == 0.9


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Fast【source: https://a.dev/x】.", "Fast ([Source](https://a.dev/x))."),
        ("Fast 【[Guide](https://a.dev/x)】.", "Fast ([Source](https://a.dev/x))."),
        (
            "Fast【https://a.dev/x; https://bad.dev, https://b.dev】",
            "Fast ([Source](https://a.dev/x), [Source](https://b.dev))",
        ),
        ("Fast【source:https://bad.dev/x】.", "Fast."),
        ("Fast【3†L10-L12】.", "Fast."),
        ("【重要】読む", "【重要】読む"),
        ("Use `【source:https://a.dev/x】`", "Use `【source:https://a.dev/x】`"),
    ],
)
def test_lenticular_citations_become_links(text, expected):
    assert keep_known_links(text, ["https://a.dev/x", "https://b.dev"]) == expected


def test_unknown_links_are_unlinked_outside_code():
    text = (
        "See [good](https://a.example/x) and [bad](https://b.example/y), https://b.example/z. "
        "<https://b.example/q> `https://b.example/code` ![x](https://b.example/i.png) "
        '<a href="https://b.example">raw</a>\n\n'
        "```sh\ncurl https://b.example/keep\n```"
    )
    clean = keep_known_links(text, ["https://a.example/x/"])
    assert "[good](https://a.example/x)" in clean
    assert "and bad, ." in clean
    assert "`https://b.example/code`" in clean and "curl https://b.example/keep" in clean
    assert clean.count("b.example") == 2


def test_normalise_section():
    text = normalise_section("# Article\n## My  title\nIntro\n# Big\n```py\n# comment\n## x\n", "Real title")
    assert text == "## Real title\n\nIntro\n### Big\n```py\n# comment\n## x\n\n```" or text.endswith("```")
    assert text.startswith("## Real title\n\nIntro\n### Big\n```py\n# comment\n## x")
    assert normalise_section("```markdown\n## A\n\ntext\n```", "A") == "## A\n\ntext"


def test_assemble_places_images_and_lists_cited_sources():
    evidence = [
        Evidence(title="One [1]", url="https://a.example/1"),
        Evidence(title="Two", url="https://a.example/2"),
    ]
    image = image_markdown("/api/v1/images/x", "A [box]", "Cap*tion")
    text = assemble("T", [(2, "## B\n\nb"), (1, "## A\n\n[s](https://a.example/1)")], evidence, {1: image})
    assert text == (
        "# T\n\n## A\n\n[s](https://a.example/1)\n\n![A box](/api/v1/images/x)\n*Caption*\n\n## B\n\nb\n\n"
        "## Sources\n\n- [One 1](https://a.example/1)\n"
    )


class Answer(BaseModel):
    title: str
    count: int = 0


class Replies:
    name = "replies"

    def __init__(self, *replies: str):
        self.replies = list(replies)
        self.prompts: list[Prompt] = []

    def structured(self, prompt, schema):
        self.prompts.append(prompt)
        return self.replies.pop(0)


def test_invalid_output_is_explained_and_retried():
    provider = Replies("not json", '{"count": 1}', '```json\n{"title": "ok"}\n```')
    answer = llm(provider).structured(Prompt("plan", "s", "u"), Answer)
    assert answer.title == "ok"
    assert "title: Field required" in provider.prompts[2].user


def test_invalid_output_gives_up():
    with pytest.raises(ProviderError):
        llm(Replies("x", "x", "x")).structured(Prompt("plan", "s", "u"), Answer)


def test_retry_honours_retry_after_and_cancellation():
    calls = []

    def limited():
        calls.append(1)
        raise ProviderError("limited", retryable=True, retry_after=3600)

    with pytest.raises(ProviderError):  # longer than max_wait, so no point in waiting
        with_retry(limited, attempts=5)
    assert len(calls) == 1

    cancelled = threading.Event()
    threading.Timer(0.1, cancelled.set).start()

    def soon():
        raise ProviderError("limited", retryable=True, retry_after=30)

    with pytest.raises(RunCancelled):
        with_retry(soon, attempts=5, cancelled=cancelled)


def test_strict_schema_requires_everything_and_keeps_field_names():
    schema = strict_schema(PlanDraft)
    task = schema["$defs"]["TaskDraft"]
    assert "title" in task["properties"] and set(task["required"]) == set(task["properties"])
    assert task["additionalProperties"] is False and schema["additionalProperties"] is False
    assert "minItems" not in json.dumps(schema) and "default" not in json.dumps(schema)


@pytest.mark.parametrize(
    "text",
    [
        "[[1]](https://evil.example/a)",
        "[x](<https://evil.example/a b>)",
        "[x](https://evil.example 'title')",
        "[x](https://evil.example (title))",
        "[x](https://evil.example/\\(a)",
        "[x][1]\n\n[1]: <https://evil.example/a b>",
        "[x][1]\n\n[1]: //evil.example",
        "See (https://evil.example) or HTTPS://evil.example",
        'See "https://evil.example" now',
        "<https://evil.example/a b>",
    ],
)
def test_unusual_link_syntax_cannot_smuggle_a_link(text):
    assert "evil.example" not in keep_known_links(text, ["https://a.example"]).lower()


def test_known_links_survive_in_unusual_syntax():
    known = ["https://a.example/x_(y)", "https://www.a.example"]
    text = (
        "[[1]](https://a.example/x_(y)) [t](https://www.a.example 'title') (https://www.a.example) "
        '"https://www.a.example" **https://www.a.example**\n\n'
        '[r]: https://www.a.example "Title"\n[^1]: A note'
    )
    assert keep_known_links(text, known) == text
    assert keep_known_links("Try www.evil.example today", known) == "Try evil.example today"


def test_planned_titles_carry_no_links():
    task = {"title": "[Part](https://evil.example)", "goal": "g", "bullets": ["b"], "target_words": 200}
    draft = PlanDraft.model_validate(
        {
            "blog_title": "# [Deal](https://evil.example)", "audience": "a", "tone": "t",
            "blog_kind": "explainer", "tasks": [task] * 3,
        }
    )  # fmt: skip
    plan = finalise_plan(draft, CreateBlog(topic="A topic"), "hybrid", [])
    assert plan.blog_title == "Deal"
    assert [item.title for item in plan.tasks] == ["Part", "Part (2)", "Part (3)"]
    draft.blog_title = "https://evil.example"
    assert finalise_plan(draft, CreateBlog(topic="A topic"), "hybrid", []).blog_title == "A topic"


class Clock:
    """Stands in for the cancel event, recording waits instead of sleeping."""

    def __init__(self) -> None:
        self.waits: list[float] = []

    def is_set(self) -> bool:
        return False

    def wait(self, delay: float) -> bool:
        self.waits.append(delay)
        return False


class LimitedModel(DemoModel):
    """Refuses the first `refusals` calls the way Groq's per-minute token limit does."""

    def __init__(self, refusals: int) -> None:
        super().__init__(0)
        self.refusals = refusals

    def stream(self, prompt):
        if self.refusals:
            self.refusals -= 1
            raise ProviderError("limited", retryable=True, retry_after=20, rate_limited=True)
        yield "text"


def test_rate_limit_waits_do_not_use_up_attempts():
    prompt, clock = Prompt("section", "s", "u"), Clock()
    model = LanguageModel([LimitedModel(12)], attempts=4)
    assert model.stream(prompt, on_text=lambda _: None, cancelled=clock) == "text"
    assert len(clock.waits) == 12 and min(clock.waits) >= 20

    clock = Clock()
    with pytest.raises(ProviderError):  # but patience ends
        LanguageModel([LimitedModel(1000)], attempts=4).stream(
            prompt, on_text=lambda _: None, cancelled=clock
        )
    assert 500 < sum(clock.waits) < 700

    # An interactive request, and a model with a fallback behind it, still give up quickly.
    clock = Clock()
    with pytest.raises(ProviderError):
        LanguageModel([LimitedModel(1)]).impatient().stream(prompt, on_text=lambda _: None, cancelled=clock)
    assert clock.waits == []
    limited = LimitedModel(5)
    LanguageModel([limited, LimitedModel(0)]).stream(prompt, on_text=lambda _: None, cancelled=clock)
    assert limited.refusals == 4 and clock.waits == []


def test_model_text_uses_plain_hyphens():
    assert model_text("Retrieval\u2011Augmented 10\u201350 ms\x00") == "Retrieval-Augmented 10\u201350 ms"


def test_a_model_with_a_spent_quota_is_skipped_until_it_resets():
    calls = []

    class Model:
        def __init__(self, name, wait=None):
            self.name, self.wait = name, wait

        def stream(self, prompt):
            calls.append(self.name)
            if self.wait:
                raise ProviderError("limit", retryable=True, retry_after=self.wait, rate_limited=True)
            yield "text"

    model = LanguageModel([Model("large", 864), Model("small")])
    prompt = Prompt(task="section", system="", user="")
    for each in (model, model, model.impatient()):
        assert each.stream(prompt, on_text=lambda _: None) == "text"
    assert calls == ["large", "small", "small", "small"]


@pytest.mark.parametrize(
    ("seconds", "expected"),
    [(None, "a minute"), (20, "a minute"), (864, "about 15 minutes"), (7200, "about 2 hours")],
)
def test_wait_advice(seconds, expected):
    assert expected in wait_advice(seconds)
