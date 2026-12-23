from __future__ import annotations

import asyncio
import re
import threading
import time
import uuid
from datetime import UTC, datetime

import pytest

from app.db import repository as repo
from app.db.models import BlogRow, ImageRow
from app.db.session import Database
from app.schemas.blog import STAGES
from app.services.events import LiveRun, Subscription
from tests.conftest import BASE

SUMMARY = {
    "id", "title", "topic", "status", "stage", "favorite", "word_count", "reading_minutes", "seo_score",
    "blog_kind", "excerpt", "cover_url", "demo", "created_at", "updated_at",
}  # fmt: skip
FULL = SUMMARY | {
    "input", "mode", "mode_reason", "queries", "stages", "evidence", "plan", "sections", "images",
    "markdown", "seo", "error", "duration_ms", "text_version",
}  # fmt: skip


def error_code(response) -> str:
    body = response.json()
    assert set(body) == {"error"}
    assert set(body["error"]) == {"code", "message", "fields"}
    return body["error"]["code"]


def test_full_run_matches_the_contract(api):
    queued = api.create()
    assert set(queued) == FULL
    assert queued["status"] == "queued"
    assert queued["markdown"] == ""
    assert [item["stage"] for item in queued["stages"]] == list(STAGES)

    blog = api.finish(queued["id"])
    assert set(blog) == FULL
    assert blog["status"] == "completed"
    assert blog["stage"] is None
    assert blog["demo"] is True
    assert blog["mode"] == "hybrid"
    assert blog["error"] is None
    assert {item["state"] for item in blog["stages"]} == {"done"}
    assert all(item["finished_at"].endswith("Z") for item in blog["stages"])
    assert 5 <= len(blog["plan"]["tasks"]) <= 7
    assert [s["task_id"] for s in blog["sections"]] == [t["id"] for t in blog["plan"]["tasks"]]
    assert all(s["state"] == "done" and s["word_count"] > 50 for s in blog["sections"])
    assert all("example.com" in item["url"] for item in blog["evidence"])
    assert blog["markdown"].startswith("# Vector databases: a practical introduction\n")
    assert "Sample article" in blog["markdown"]
    assert "```python" in blog["markdown"] and "| --- |" in blog["markdown"]
    assert blog["input"]["length"] == "medium"
    assert blog["duration_ms"] >= 0
    assert 0 <= blog["seo"]["score"] <= 100 and blog["seo_score"] == blog["seo"]["score"]

    for image in blog["images"]:
        assert image["state"] == "done"
        assert image["url"] == f"/api/v1/images/{image['id']}"
        assert f"![{image['alt']}]({image['url']})" in blog["markdown"]
    assert len(blog["images"]) == 2
    assert blog["cover_url"] in [image["url"] for image in blog["images"]]


def test_images_follow_their_section_and_nothing_else_changes(api):
    blog = api.generate()
    text = blog["markdown"]
    for section in blog["sections"]:
        assert section["markdown"] in text
    layers = text.index(blog["images"][0]["url"])
    titles = [text.index(f"## {section['title']}") for section in blog["sections"]]
    assert titles[1] < layers < titles[2] or titles[2] < layers < titles[3]


def test_images_are_served_publicly_and_immutably(api):
    blog = api.generate()
    response = api.client.get(blog["images"][0]["url"])
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/png"
    assert response.content.startswith(b"\x89PNG")
    assert "immutable" in response.headers["cache-control"]
    assert "sandbox" in response.headers["content-security-policy"]
    assert error_code(api.client.get(f"{BASE}/images/{uuid.uuid4()}")) == "not_found"


def test_two_blogs_never_share_images(api):
    first, second = api.generate(), api.generate()
    assert not {i["id"] for i in first["images"]} & {i["id"] for i in second["images"]}


@pytest.mark.parametrize(("length", "low", "high"), [("short", 3, 4), ("medium", 5, 7), ("long", 7, 9)])
def test_length_sets_the_section_count(api, length, low, high):
    assert low <= len(api.generate(length=length)["sections"]) <= high


def test_inputs_shape_the_run(api):
    blog = api.generate(
        research="never", include_images=False, tone="witty", audience="Chefs", blog_kind="tutorial"
    )
    states = {item["stage"]: item["state"] for item in blog["stages"]}
    assert states["research"] == states["images"] == "skipped"
    assert (blog["mode"], blog["evidence"], blog["images"], blog["queries"]) == ("closed_book", [], [], [])
    assert (blog["plan"]["tone"], blog["plan"]["audience"]) == ("witty", "Chefs")
    assert blog["blog_kind"] == "tutorial"
    assert "example.com/" not in blog["markdown"]

    news = api.generate(topic="Latest news about battery storage")
    assert (news["mode"], news["blog_kind"]) == ("open_book", "news_roundup")


@pytest.mark.parametrize(
    ("payload", "field"),
    [
        ({"topic": "  a "}, "topic"),
        ({"topic": "x" * 501}, "topic"),
        ({}, "topic"),
        ({"topic": "Fine", "as_of": "2025-02-30"}, "as_of"),
        ({"topic": "Fine", "as_of": "20250101"}, "as_of"),
        ({"topic": "Fine", "tone": "angry"}, "tone"),
        ({"topic": "Fine", "audience": "x" * 121}, "audience"),
        ({"topic": "Fine", "language": "x" * 41}, "language"),
        ({"topic": "Fine", "surprise": 1}, "surprise"),
    ],
)
def test_validation_errors_name_the_field(api, payload, field):
    response = api.request("POST", "/blogs", json=payload)
    assert response.status_code == 422
    assert error_code(response) == "validation_error"
    assert field in response.json()["error"]["fields"]


def test_control_characters_and_lone_surrogates_are_removed(api):
    response = api.client.post(
        BASE + "/blogs",
        content=b'{"topic": "Caf\\u00e9 \\u0000culture\\ud800 today"}',
        headers={"X-Workspace-Id": api.workspace, "Content-Type": "application/json"},
    )
    assert response.status_code == 202
    assert response.json()["topic"] == "Caf\u00e9 culture today"


@pytest.mark.parametrize("value", [None, "", "nope", str(uuid.uuid1()), uuid.uuid4().hex])
def test_workspace_header_is_required(api, value):
    headers = {"X-Workspace-Id": value} if value is not None else {}
    for path in ("/blogs", "/stats", f"/blogs/{uuid.uuid4()}/events"):
        response = api.client.get(BASE + path, headers=headers)
        assert response.status_code == 400
        assert error_code(response) == "invalid_workspace"


def test_workspaces_are_isolated_on_every_route(api):
    blog = api.generate()
    other = {"X-Workspace-Id": str(uuid.uuid4())}
    path = f"/blogs/{blog['id']}"
    requests = [
        ("GET", path, None),
        ("PATCH", path, {"favorite": True}),
        ("DELETE", path, None),
        ("GET", f"{path}/events", None),
        ("POST", f"{path}/cancel", None),
        ("POST", f"{path}/retry", None),
        ("POST", f"{path}/refine", {"heading": "Your first week", "instruction": "Shorter please"}),
        ("GET", f"{path}/export?format=md", None),
    ]
    for method, url, body in requests:
        response = api.request(method, url, json=body, headers=other)
        assert response.status_code == 404, url
        assert error_code(response) == "not_found"
    assert api.request("GET", "/blogs", headers=other).json()["total"] == 0
    assert api.request("GET", "/stats", headers=other).json()["total"] == 0
    assert api.request("GET", path).status_code == 200


def test_list_filters_and_pages(api):
    first = api.generate(topic="Alpha 100% guide")
    second = api.generate(topic="Beta guide")
    api.request("PATCH", f"/blogs/{second['id']}", json={"favorite": True})

    page = api.request("GET", "/blogs").json()
    assert set(page) == {"items", "total", "limit", "offset"}
    assert [item["id"] for item in page["items"]] == [second["id"], first["id"]]
    assert set(page["items"][0]) == SUMMARY
    assert (page["total"], page["limit"], page["offset"]) == (2, 20, 0)

    def ids(query: str) -> list[str]:
        return [item["id"] for item in api.request("GET", f"/blogs?{query}").json()["items"]]

    assert ids("q=ALPHA") == [first["id"]]
    assert ids("q=100%25") == [first["id"]]
    assert ids("q=_") == []
    assert ids("favorite=true") == [second["id"]]
    assert ids("status=failed") == []
    assert len(ids("q=&status=&favorite=")) == 2
    assert ids("limit=1&offset=1") == [first["id"]]
    assert api.request("GET", "/blogs?limit=0").status_code == 422


def test_patch_updates_text_metadata_and_score(api):
    blog = api.generate()
    renamed = api.request("PATCH", f"/blogs/{blog['id']}", json={"title": "New name"}).json()
    assert renamed["title"] == "New name"
    assert renamed["markdown"].startswith("# New name\n")
    assert renamed["seo"]["slug"] == "new-name"

    edited = api.request("PATCH", f"/blogs/{blog['id']}", json={"markdown": "# Tiny\n\nFour words of text."})
    body = edited.json()
    assert body["word_count"] == 5
    assert body["seo_score"] < blog["seo_score"]
    assert body["cover_url"] is None
    assert body["excerpt"] == "Four words of text."
    assert body["title"] == "New name"

    first, second = (image["url"] for image in blog["images"])
    swapped = api.request(
        "PATCH", f"/blogs/{blog['id']}", json={"markdown": f"![b]({second})\n\n![a]({first})"}
    )
    assert swapped.json()["cover_url"] == second


def test_stats(api):
    blog = api.generate()
    stats = api.request("GET", "/stats").json()
    assert (stats["total"], stats["completed"]) == (1, 1)
    assert stats["words"] == blog["word_count"]
    assert stats["sources"] == len(blog["evidence"])
    assert stats["avg_seo_score"] == blog["seo_score"]
    assert len(stats["by_day"]) == 30
    assert stats["by_day"][-1] == {
        "date": blog["created_at"][:10], "count": 1, "words": blog["word_count"]
    }  # fmt: skip


def test_config_and_health(api):
    assert api.client.get(f"{BASE}/health").json()["status"] == "ok"
    config = api.client.get(f"{BASE}/config").json()
    assert config == {
        "version": "1.0.0", "demo_mode": True, "research_available": True, "images_available": True,
        "model": "demo", "image_provider": "demo",
        "limits": {"max_active_per_workspace": 2, "blogs_per_day": 10},
    }  # fmt: skip


def test_health_reports_a_lost_database(api, monkeypatch):
    def broken(_self):
        raise OSError("connection to db.internal:5432 refused")

    monkeypatch.setattr(Database, "ping", broken)
    response = api.client.get(f"{BASE}/health")
    assert response.status_code == 503
    assert "db.internal" not in response.text


def test_event_order(api):
    events = api.events(api.create()["id"])
    names = [name for name, _ in events]
    assert names[0] == "snapshot" and names[-1] == "done"
    assert names.count("snapshot") == names.count("done") == 1
    assert set(events[-1][1]) == FULL


def test_events_after_the_snapshot_rebuild_the_article(gated_api, gate):
    """Join mid-run: snapshot text plus later deltas must equal each authoritative section."""
    api = gated_api
    blog = api.create()
    assert gate.reached.wait(10)

    snapshot = api.request("GET", f"/blogs/{blog['id']}").json()
    assert snapshot["status"] == "running" and snapshot["stage"] == "writing"
    assert snapshot["plan"]["tasks"]
    assert any(s["state"] == "writing" for s in snapshot["sections"])

    # TestClient buffers a response, so open the gate shortly after the stream has begun.
    import threading

    threading.Timer(0.5, gate.open.set).start()
    events = api.events(blog["id"])
    assert events[0][0] == "snapshot"
    text = {s["task_id"]: s["markdown"] for s in events[0][1]["sections"]}
    assert any(text.values()), "the snapshot should include text streamed before it"
    done, checked = set(), 0
    for name, data in events[1:]:
        if name == "section_delta":
            assert data["task_id"] not in done
            text[data["task_id"]] += data["text"]
        elif name == "section" and data["state"] == "writing":
            text[data["task_id"]] = ""
        elif name == "section":
            assert text[data["task_id"]].split() == data["markdown"].split()
            done.add(data["task_id"])
            checked += 1
    assert checked >= 5

    order = [f"{d['stage']}:{d['state']}" for n, d in events if n == "stage"]
    assert order == [
        "writing:done", "editing:active", "editing:done", "images:active", "images:done", "seo:active",
        "seo:done",
    ]  # fmt: skip
    images = [d for n, d in events if n == "image"]
    assert {d["state"] for d in images} == {"generating", "done"}
    assert all(d["url"] == "" for d in images if d["state"] == "generating")


def test_finished_blog_stream_is_one_snapshot(api):
    blog = api.generate()
    assert [name for name, _ in api.events(blog["id"])] == ["snapshot"]


def test_cancel_retry_and_conflicts(gated_api, gate):
    api = gated_api
    blog = api.create()
    path = f"/blogs/{blog['id']}"
    assert gate.reached.wait(10)

    assert error_code(api.request("PATCH", path, json={"markdown": "x"})) == "conflict"
    assert error_code(api.request("PATCH", path, json={"title": "x"})) == "conflict"
    assert api.request("PATCH", path, json={"favorite": True}).json()["favorite"] is True
    assert error_code(api.request("GET", f"{path}/export?format=md")) == "conflict"
    assert error_code(api.request("POST", f"{path}/retry")) == "conflict"
    refine = {"heading": "Where to start", "instruction": "Shorter"}
    assert error_code(api.request("POST", f"{path}/refine", json=refine)) == "conflict"

    cancelled = api.request("POST", f"{path}/cancel")
    assert cancelled.status_code == 202
    body = cancelled.json()
    assert (body["status"], body["stage"], body["error"]) == ("cancelled", "writing", None)
    assert "active" not in {item["state"] for item in body["stages"]}
    assert "writing" not in {item["state"] for item in body["sections"]}
    assert [name for name, _ in api.events(blog["id"])] == ["snapshot"]
    assert error_code(api.request("POST", f"{path}/cancel")) == "conflict"

    # Retry while the old worker is still blocked: its late output must not reach the new run.
    retried = api.request("POST", f"{path}/retry")
    assert retried.status_code == 202
    assert (retried.json()["status"], retried.json()["sections"]) == ("queued", [])
    gate.open.set()
    final = api.finish(blog["id"])
    assert final["status"] == "completed"
    assert final["favorite"] is True
    assert len(final["images"]) == 2
    with api.app.state.db.session() as session:
        assert session.query(ImageRow).count() == 2


def test_cancel_reaches_open_streams(gated_api, gate):
    import threading

    api = gated_api
    blog = api.create()
    assert gate.reached.wait(10)
    threading.Timer(0.4, lambda: api.app.state.jobs.cancel(blog["id"])).start()
    events = api.events(blog["id"])
    assert events[-1] == ("cancelled", {})


def test_delete_while_running(gated_api, gate):
    api = gated_api
    blog = api.create()
    assert gate.reached.wait(10)
    assert api.request("DELETE", f"/blogs/{blog['id']}").status_code == 204
    assert api.request("GET", f"/blogs/{blog['id']}").status_code == 404
    gate.open.set()
    second = api.generate()
    assert second["status"] == "completed"
    with api.app.state.db.session() as session:
        assert session.query(BlogRow).count() == 1
        assert {row.blog_id for row in session.query(ImageRow)} == {second["id"]}


def test_delete_removes_images(api):
    blog = api.generate()
    assert api.request("DELETE", f"/blogs/{blog['id']}").status_code == 204
    assert api.client.get(blog["images"][0]["url"]).status_code == 404


def test_refine(api):
    blog = api.generate()
    path = f"/blogs/{blog['id']}/refine"
    response = api.request(
        "POST", path, json={"heading": "How the pieces work together", "instruction": "Make it shorter"}
    )
    assert response.status_code == 200
    text = response.json()["markdown"]
    assert text.startswith("## How the pieces work together\n")
    assert "/api/v1/images/" in text, "the section's image must survive a rewrite"
    assert api.request("GET", f"/blogs/{blog['id']}").json()["markdown"] == blog["markdown"]

    missing = api.request("POST", path, json={"heading": "No such part", "instruction": "Shorter"})
    assert missing.status_code == 422 and "heading" in missing.json()["error"]["fields"]


def test_refine_by_index(api):
    blog = api.generate()
    text = "# T\n\n## Use `pip`\n\nOne.\n\n## Same\n\nTwo.\n\n## Same\n\nThree.\n"
    api.request("PATCH", f"/blogs/{blog['id']}", json={"markdown": text})

    def refine(heading: str, **extra):
        body = {"heading": heading, "instruction": "Make it shorter", **extra}
        return api.request("POST", f"/blogs/{blog['id']}/refine", json=body)

    third = refine("Same", section_index=2)
    assert third.status_code == 200 and "Two." not in third.json()["markdown"]
    assert refine("Use pip").json()["markdown"].startswith("## Use `pip`\n")
    for heading, index in (("Same", 0), ("Same", 7)):
        moved = refine(heading, section_index=index)
        assert (moved.status_code, error_code(moved)) == (409, "conflict")
    assert refine("Same", section_index=-1).status_code == 422


def test_text_version_guards_edits(api):
    blog = api.generate()
    path, version = f"/blogs/{blog['id']}", blog["text_version"]

    def patch(**body):
        return api.request("PATCH", path, json=body)

    assert patch(favorite=True).json()["text_version"] == version
    first = patch(markdown="# T\n\nFirst tab.", text_version=version)
    assert first.json()["text_version"] == version + 1
    second = patch(markdown="# T\n\nSecond tab.", favorite=False, text_version=version)
    assert (second.status_code, error_code(second)) == (409, "conflict")
    assert "text_version" in second.json()["error"]["fields"]
    stored = api.request("GET", path).json()
    assert "First tab." in stored["markdown"] and stored["favorite"] is True
    assert patch(title="No check").json()["text_version"] == version + 2


def test_text_version_check_is_part_of_the_write(api):
    blog = api.generate()
    with api.app.state.db.session() as session:
        row = repo.get_blog(session, api.workspace, blog["id"])
        session.commit()
        api.request("PATCH", f"/blogs/{blog['id']}", json={"title": "Other tab"})
        assert not repo.save_edit(session, row, {"title": "Late"}, edits_text=True)
        session.rollback()
    assert api.request("GET", f"/blogs/{blog['id']}").json()["title"] == "Other tab"


def test_active_filter(gated_api, gate):
    api = gated_api
    first, second = api.create(), api.create()
    assert gate.reached.wait(10)
    listed = api.request("GET", "/blogs?status=active").json()
    assert {item["id"] for item in listed["items"]} == {first["id"], second["id"]}
    api.request("POST", f"/blogs/{first['id']}/cancel")
    assert api.request("GET", "/blogs?status=active").json()["total"] == 1


def test_stats_days_follow_the_callers_clock(api, monkeypatch):
    blog = api.generate()
    with api.app.state.db.session.begin() as session:
        session.get(BlogRow, blog["id"]).created_at = datetime(2026, 3, 10, 19, 30, tzinfo=UTC)
    monkeypatch.setattr(repo, "utcnow", lambda: datetime(2026, 3, 10, 20, 0, tzinfo=UTC))

    def day(offset: str) -> list[str]:
        days = api.request("GET", f"/stats{offset}").json()["by_day"]
        assert len(days) == 30
        return [days[-1]["date"], *(item["date"] for item in days if item["count"])]

    assert day("") == ["2026-03-10", "2026-03-10"]
    assert day("?utc_offset=330") == ["2026-03-11", "2026-03-11"]
    assert day("?utc_offset=250") == ["2026-03-11", "2026-03-10"]
    for bad in ("841", "-841", "x"):
        response = api.request("GET", f"/stats?utc_offset={bad}")
        assert response.status_code == 422 and "utc_offset" in response.json()["error"]["fields"]


@pytest.mark.parametrize(
    ("path", "body", "field", "message"),
    [
        ("/blogs", {"topic": "ab"}, "topic", "Use at least 3 characters."),
        ("/blogs", {"topic": "x" * 501}, "topic", "Use at most 500 characters."),
        ("/blogs", {"topic": 5}, "topic", "Use text here."),
        ("/blogs", {}, "topic", "This is required."),
        ("/blogs", {"topic": "Fine", "length": "huge"}, "length", "Choose one of: short, medium, long."),
        ("/blogs", {"topic": "Fine", "surprise": 1}, "surprise", "This field is not recognised."),
        ("/blogs", {"topic": "Fine", "include_images": "maybe"}, "include_images", "Use true or false."),
        ("/blogs?limit=0", None, "limit", "Use a number of at least 1."),
        ("/blogs?limit=x", None, "limit", "Use a whole number."),
        ("/blogs?favorite=maybe", None, "favorite", "Use true or false."),
        (
            "/blogs?status=odd", None, "status",
            "Choose one of: queued, running, completed, failed, cancelled, active.",
        ),
    ],
)  # fmt: skip
def test_validation_messages_are_plain_sentences(api, path, body, field, message):
    response = api.request("GET" if body is None else "POST", path, json=body)
    assert response.status_code == 422
    assert response.json()["error"]["fields"] == {field: message}


def test_broken_json_is_reported_plainly(api):
    response = api.request(
        "POST", "/blogs", content=b'{"topic": ', headers={"Content-Type": "application/json"}
    )
    assert response.json()["error"]["fields"] == {"body": "The request is not valid JSON."}


def test_live_run_is_released(api):
    api.generate()

    async def settle():
        for _ in range(50):
            if not api.app.state.jobs.hub._runs:
                return True
            await asyncio.sleep(0.02)
        return False

    assert asyncio.run(settle())


def test_unknown_routes_use_the_error_shape(api):
    response = api.client.get("/nope")
    assert response.status_code == 404 and error_code(response) == "not_found"
    assert error_code(api.client.put(f"{BASE}/blogs")) == "validation_error"
    assert re.fullmatch(r"[0-9a-f]{16}", response.headers["x-request-id"])


def test_leaving_a_stream_does_not_wait_for_a_database_write():
    async def scenario() -> LiveRun:
        run = LiveRun("blog", "run")
        subscription = Subscription(asyncio.get_running_loop())
        run.subscribers.append(subscription)
        locked, release = threading.Event(), threading.Event()

        def write() -> None:
            with run.lock:
                locked.set()
                release.wait(5)

        writer = threading.Thread(target=write)
        writer.start()
        assert locked.wait(5)
        started = time.monotonic()
        run.unsubscribe(subscription)
        run.unsubscribe(subscription)
        elapsed = time.monotonic() - started
        release.set()
        writer.join()
        assert elapsed < 1
        return run

    assert asyncio.run(scenario()).subscribers == []


def test_ids_with_a_null_byte_never_reach_the_database():
    assert repo.get_blog(None, "workspace", "a\x00b") is None
    assert repo.get_image(None, "a\x00b") is None
