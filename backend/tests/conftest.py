from __future__ import annotations

import json
import threading
import uuid
from collections.abc import Callable, Iterator
from dataclasses import dataclass, replace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from app.pipeline.providers.base import LanguageModel, Prompt, Providers
from app.pipeline.providers.demo import DemoImages, DemoModel, DemoSearch

BASE = "/api/v1"


class Gate:
    """Lets a test hold section writing at a known point."""

    def __init__(self) -> None:
        self.reached = threading.Event()
        self.open = threading.Event()


class GatedModel(DemoModel):
    def __init__(self, gate: Gate) -> None:
        super().__init__(0)
        self.gate = gate

    def stream(self, prompt: Prompt) -> Iterator[str]:
        for index, piece in enumerate(super().stream(prompt)):
            if index == 5:
                self.gate.reached.set()
                assert self.gate.open.wait(20)
            yield piece


@dataclass
class Api:
    client: TestClient
    workspace: str

    @property
    def app(self) -> Any:
        return self.client.app

    def request(self, method: str, path: str, **kwargs: Any):
        headers = {"X-Workspace-Id": self.workspace, **kwargs.pop("headers", {})}
        return self.client.request(method, BASE + path, headers=headers, **kwargs)

    def create(self, **overrides: Any) -> dict:
        response = self.request("POST", "/blogs", json={"topic": "How vector databases work", **overrides})
        assert response.status_code == 202, response.text
        return response.json()

    def events(self, blog_id: str) -> list[tuple[str, dict]]:
        """Read the stream to its end."""
        response = self.request("GET", f"/blogs/{blog_id}/events")
        assert response.status_code == 200, response.text
        return parse_sse(response.text)

    def finish(self, blog_id: str) -> dict:
        self.events(blog_id)
        return self.request("GET", f"/blogs/{blog_id}").json()

    def generate(self, **overrides: Any) -> dict:
        return self.finish(self.create(**overrides)["id"])


def parse_sse(text: str) -> list[tuple[str, dict]]:
    events = []
    for frame in text.split("\n\n"):
        fields = dict(line.split(": ", 1) for line in frame.split("\n") if ": " in line and line[0] != ":")
        if "event" in fields:
            events.append((fields["event"], json.loads(fields["data"])))
    return events


def demo_providers(**changes: Any) -> Providers:
    base = Providers(
        llm=LanguageModel([DemoModel(0)], attempts=1, base_delay=0),
        search=DemoSearch(0),
        images=DemoImages(0),
        demo=True,
        attempts=2,
        base_delay=0,
    )
    return replace(base, **changes)


@pytest.fixture
def settings(tmp_path) -> Settings:
    return Settings(
        _env_file=None,
        demo_mode="true",
        demo_delay=0,
        database_url=f"sqlite:///{(tmp_path / 'test.db').as_posix()}",
        cors_origins="https://app.example",
        requests_per_minute_per_ip=100_000,
        log_level="ERROR",
    )


@pytest.fixture
def make_api(settings) -> Iterator[Callable[..., Api]]:
    clients: list[TestClient] = []

    def make(providers: Providers | None = None, **changes: Any) -> Api:
        app = create_app(settings.model_copy(update=changes), providers or demo_providers())
        client = TestClient(app, raise_server_exceptions=False)
        client.__enter__()
        clients.append(client)
        return Api(client, str(uuid.uuid4()))

    yield make
    for client in clients:
        client.__exit__(None, None, None)


@pytest.fixture
def api(make_api) -> Api:
    return make_api()


@pytest.fixture
def gate() -> Iterator[Gate]:
    gate = Gate()
    yield gate
    gate.open.set()


@pytest.fixture
def gated_api(make_api, gate) -> Api:
    return make_api(demo_providers(llm=LanguageModel([GatedModel(gate)], attempts=1)))
