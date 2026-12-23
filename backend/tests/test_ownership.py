"""Two app instances on one database, as happens for about a minute during a deploy."""

from __future__ import annotations

import sqlite3
import threading
import time
import uuid
from datetime import timedelta

import pytest

from app.api.routes import blogs as blog_routes
from app.core.config import Settings
from app.db import repository as repo
from app.db.models import BlogRow, new_id, utcnow
from app.db.session import Database
from app.pipeline.errors import RunCancelled
from app.pipeline.providers.base import LanguageModel
from app.schemas.blog import CreateBlog, ErrorInfo
from app.services.events import LiveRun
from app.services.progress import Progress
from app.services.seo import SeoMetadata, analyse
from tests.conftest import Gate, GatedModel, demo_providers


def gated(gate: Gate):
    return demo_providers(llm=LanguageModel([GatedModel(gate)], attempts=1))


def add_run(db: Database, *, heartbeat_age: float | None, workspace: str | None = None) -> tuple[str, str]:
    """Insert a run that looks as if another process had started it."""
    blog_id, run_id = new_id(), new_id()
    with db.session.begin() as session:
        values = repo.initial_values("Orphan") | {"status": "running", "stage": "writing"}
        values["stages"][3]["state"] = "active"
        stamp = utcnow() - timedelta(seconds=heartbeat_age or 0)
        values["started_at"] = stamp
        session.add(
            BlogRow(
                id=blog_id, run_id=run_id, workspace_id=workspace or str(uuid.uuid4()), topic="Orphan",
                input=CreateBlog(topic="Orphan").model_dump(), updated_at=stamp,
                heartbeat_at=None if heartbeat_age is None else stamp, **values,
            )
        )  # fmt: skip
    return blog_id, run_id


def status_of(db: Database, blog_id: str) -> str:
    with db.session() as session:
        return session.get(BlogRow, blog_id).status


def wait_for(condition, timeout: float = 10) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if condition():
            return True
        time.sleep(0.02)
    return False


@pytest.fixture
def database(settings):
    db = Database(settings.database_url)
    db.create_tables()
    yield db
    db.dispose()


def test_old_instance_exits_while_new_one_is_running(make_api, gate):
    old_gate = Gate()
    old, new = make_api(gated(old_gate)), make_api(gated(gate))
    old_blog, new_blog = old.create(), new.create()
    assert old_gate.reached.wait(10) and gate.reached.wait(10)

    old.app.state.jobs.shutdown()
    db = new.app.state.db
    assert status_of(db, old_blog["id"]) == "failed"
    assert status_of(db, new_blog["id"]) == "running"

    # The old worker thread wakes up late. It must not revive or change its failed run.
    old_gate.open.set()
    gate.open.set()
    assert new.finish(new_blog["id"])["status"] == "completed"
    assert wait_for(lambda: not old.app.state.jobs.hub.runs())
    new.workspace = old.workspace
    failed = new.request("GET", f"/blogs/{old_blog['id']}").json()
    assert (failed["status"], failed["error"]["code"]) == ("failed", "interrupted")
    assert new.request("POST", f"/blogs/{old_blog['id']}/retry").status_code == 202
    assert new.finish(old_blog["id"])["status"] == "completed"


def test_new_instance_starts_while_old_one_is_running(make_api, gate):
    old = make_api(gated(gate))
    blog = old.create()
    assert gate.reached.wait(10)

    new = make_api()
    new.app.state.jobs.recover()
    assert status_of(new.app.state.db, blog["id"]) == "running"
    gate.open.set()
    assert old.finish(blog["id"])["status"] == "completed"


def test_shutdown_tells_open_streams(make_api, gate):
    api = make_api(gated(gate))
    blog = api.create()
    assert gate.reached.wait(10)
    threading.Timer(0.4, api.app.state.jobs.shutdown).start()
    name, data = api.events(blog["id"])[-1]
    assert (name, data["error"]["code"]) == ("failed", "interrupted")


def test_heartbeats_keep_a_long_run_alive(make_api, gate):
    timing = {"heartbeat_seconds": 0.1, "orphan_after_seconds": 1.0}
    api = make_api(gated(gate), **timing)
    other = make_api(**timing)
    blog = api.create()
    assert gate.reached.wait(10)
    before = api.request("GET", f"/blogs/{blog['id']}").json()["updated_at"]
    time.sleep(2)  # twice the limit, with no progress being saved
    snapshot = api.request("GET", f"/blogs/{blog['id']}").json()
    assert snapshot["status"] == "running"
    assert snapshot["updated_at"] == before, "a heartbeat is not an edit"
    gate.open.set()
    assert api.finish(blog["id"])["status"] == "completed"
    assert other.app.state.jobs._heart.is_alive()


def test_crashed_run_is_failed_at_startup_once_stale(make_api, database):
    workspace = str(uuid.uuid4())
    stale, _ = add_run(database, heartbeat_age=3600, workspace=workspace)
    from_before_the_column, _ = add_run(database, heartbeat_age=None)
    with database.session.begin() as session:
        session.query(BlogRow).filter_by(id=from_before_the_column).update(
            {"updated_at": utcnow() - timedelta(hours=1)}
        )
    fresh, _ = add_run(database, heartbeat_age=5)

    api = make_api()
    api.workspace = workspace
    assert status_of(database, from_before_the_column) == "failed"
    assert status_of(database, fresh) == "running"
    blog = api.request("GET", f"/blogs/{stale}").json()
    assert (blog["status"], blog["stage"], blog["error"]["code"]) == ("failed", "writing", "interrupted")
    assert "Retry" in blog["error"]["message"]
    assert "active" not in {item["state"] for item in blog["stages"]}
    assert api.request("POST", f"/blogs/{stale}/retry").status_code == 202
    assert api.finish(stale)["status"] == "completed"


def test_crashed_run_is_failed_without_another_restart(make_api, database):
    blog_id, _ = add_run(database, heartbeat_age=0)
    make_api(heartbeat_seconds=0.1, orphan_after_seconds=1.0)
    assert status_of(database, blog_id) == "running"
    assert wait_for(lambda: status_of(database, blog_id) == "failed")


@pytest.mark.parametrize("change", ["superseded", "failed", "deleted"])
def test_a_runner_that_lost_its_run_cannot_write(database, change):
    blog_id, run_id = add_run(database, heartbeat_age=0)
    progress = Progress(database, LiveRun(blog_id, run_id), timeout=60)
    progress.stage("writing", "active")
    with database.session.begin() as session:
        row = session.get(BlogRow, blog_id)
        if change == "superseded":
            row.run_id = new_id()
        elif change == "failed":
            row.status = "failed"
        else:
            session.delete(row)

    seo = analyse("T", "# T", SeoMetadata("T", "", "t", ["t"]))
    for write in (
        lambda: progress.stage("writing", "done"),
        lambda: progress.markdown("# Late"),
        lambda: progress.complete(seo),
    ):
        with pytest.raises(RunCancelled):
            write()
    progress.fail(ErrorInfo(code="late", message="late"))

    with database.session() as session:
        row = session.get(BlogRow, blog_id)
        if change == "deleted":
            assert row is None
        else:
            assert row.markdown == "" and row.error is None
            assert row.status == ("running" if change == "superseded" else "failed")


def test_a_lost_run_is_stopped_by_the_next_heartbeat(make_api, gate, database):
    api = make_api(gated(gate))
    blog = api.create()
    assert gate.reached.wait(10)
    run = api.app.state.jobs.hub.get(blog["id"])
    with database.session.begin() as session:
        session.get(BlogRow, blog["id"]).status = "failed"
    api.app.state.jobs.beat()
    assert run.cancelled.is_set() and run.closed


def test_another_instance_can_cancel_and_follow_a_run(make_api, gate, monkeypatch):
    monkeypatch.setattr(blog_routes, "REMOTE_POLL_SECONDS", 0.05)
    owner, other = make_api(gated(gate)), make_api()
    other.workspace = owner.workspace
    blog = owner.create()
    assert gate.reached.wait(10)

    threading.Timer(0.3, lambda: other.request("POST", f"/blogs/{blog['id']}/cancel")).start()
    events = other.events(blog["id"])
    assert [name for name, _ in events] == ["snapshot", "cancelled"]
    gate.open.set()
    assert wait_for(lambda: not owner.app.state.jobs.hub.runs())
    assert status_of(owner.app.state.db, blog["id"]) == "cancelled"

    second = owner.create()
    names = [name for name, _ in other.events(second["id"])]
    assert names in (["snapshot", "done"], ["snapshot"])


def test_existing_databases_gain_new_columns(tmp_path):
    path = tmp_path / "old.db"
    db = Database(f"sqlite:///{path.as_posix()}")
    db.create_tables()
    old_id, _ = add_run(db, heartbeat_age=1)
    with sqlite3.connect(path) as connection:
        connection.execute("ALTER TABLE blogs DROP COLUMN heartbeat_at")
        connection.execute("ALTER TABLE blogs DROP COLUMN text_version")
    connection.close()
    db.create_tables()
    db.create_tables()
    blog_id, _ = add_run(db, heartbeat_age=1)
    assert status_of(db, blog_id) == "running"
    with db.session() as session:
        assert session.get(BlogRow, old_id).text_version == 1
    db.dispose()


def test_cover_is_the_first_finished_image_in_the_article(database):
    blog_id, run_id = add_run(database, heartbeat_age=1)
    progress = Progress(database, LiveRun(blog_id, run_id), timeout=60)

    def cover() -> str | None:
        with database.session() as session:
            return session.get(BlogRow, blog_id).cover_url

    late, early, broken = (progress.image_started(task_id, "a", "c") for task_id in (5, 2, 1))
    assert cover() is None
    progress.image_done(late, b"x", "image/png")
    assert cover().endswith(late)
    progress.image_done(early, b"x", "image/png")
    progress.image_failed(broken)
    assert cover().endswith(early)


def test_orphan_limit_must_exceed_the_heartbeat():
    with pytest.raises(ValueError, match="three times"):
        Settings(_env_file=None, heartbeat_seconds=10, orphan_after_seconds=20)
