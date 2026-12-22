"""Live run state and its fan-out to event streams.

Everything that changes a run (persisting, publishing, taking a snapshot, cancelling) happens under
that run's lock. This is what makes "snapshot, then live events" free of gaps and duplicates.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import threading
from dataclasses import dataclass, field
from typing import Any

from pydantic import BaseModel

TERMINAL_EVENTS = frozenset({"done", "failed", "cancelled"})
MAX_PENDING_EVENTS = 2000
MAX_SUBSCRIBERS_PER_BLOG = 20


@dataclass(slots=True, frozen=True)
class Event:
    id: int
    type: str
    data: str

    def encode(self) -> bytes:
        # JSON escapes newlines, so the payload is always a single data line.
        return f"id: {self.id}\nevent: {self.type}\ndata: {self.data}\n\n".encode()


def to_json(data: Any) -> str:
    if isinstance(data, BaseModel):
        return data.model_dump_json()
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"))


class Subscription:
    """Hands events from worker threads to one asyncio consumer. None means "stream closed"."""

    def __init__(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop
        self._queue: asyncio.Queue[Event | None] = asyncio.Queue()
        self.overflowed = False

    def push(self, event: Event | None) -> None:
        """Called with the run lock held."""
        if self.overflowed:
            return
        if self._queue.qsize() > MAX_PENDING_EVENTS:
            # The reader has stalled. Close it; reconnecting starts from a correct snapshot.
            self.overflowed = True
            event = None
        try:
            self._loop.call_soon_threadsafe(self._queue.put_nowait, event)
        except RuntimeError:  # loop already closed during shutdown
            self.overflowed = True

    async def next(self, timeout: float) -> Event | None:
        return await asyncio.wait_for(self._queue.get(), timeout)


@dataclass(slots=True)
class LiveRun:
    blog_id: str
    run_id: str
    lock: threading.RLock = field(default_factory=threading.RLock)
    cancelled: threading.Event = field(default_factory=threading.Event)
    # Text streamed since a section was last persisted; overlaid on snapshots.
    partial: dict[int, str] = field(default_factory=dict)
    subscribers: list[Subscription] = field(default_factory=list)
    last_id: int = 0
    closed: bool = False

    def publish(self, event_type: str, data: Any) -> None:
        with self.lock:
            if self.closed:
                return
            self.last_id += 1
            event = Event(self.last_id, event_type, to_json(data))
            for subscriber in tuple(self.subscribers):
                subscriber.push(event)
            if event_type in TERMINAL_EVENTS:
                self.closed = True

    def close(self) -> None:
        with self.lock:
            if not self.closed:
                self.closed = True
                for subscriber in tuple(self.subscribers):
                    subscriber.push(None)

    def unsubscribe(self, subscription: Subscription) -> None:
        # Runs on the event loop, so it must not wait for the lock: a worker holds that while it writes
        # to the database. Removing from a list is atomic, and publishers iterate over a copy.
        with contextlib.suppress(ValueError):
            self.subscribers.remove(subscription)


class EventHub:
    def __init__(self) -> None:
        self._runs: dict[str, LiveRun] = {}
        self._lock = threading.Lock()

    def open(self, blog_id: str, run_id: str) -> LiveRun:
        run = LiveRun(blog_id, run_id)
        with self._lock:
            self._runs[blog_id] = run
        return run

    def get(self, blog_id: str) -> LiveRun | None:
        with self._lock:
            return self._runs.get(blog_id)

    def release(self, run: LiveRun) -> None:
        with self._lock:
            # A retry may already have replaced this run.
            if self._runs.get(run.blog_id) is run:
                del self._runs[run.blog_id]
        # Normally a final event has closed the run. If not, end the streams so clients reconnect.
        run.close()

    def runs(self) -> list[LiveRun]:
        with self._lock:
            return list(self._runs.values())
