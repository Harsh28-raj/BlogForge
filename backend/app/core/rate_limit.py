"""Client identification and the in-memory request limiter.

Limits on paid work (generations, refinements) are stored in the database instead, so that a
restart does not reset them. See services/quota.py.
"""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import threading
import time
from collections import deque

from starlette.datastructures import Headers
from starlette.types import Scope


def _parse(value: str | None) -> str | None:
    if not value:
        return None
    try:
        address = ipaddress.ip_address(value.strip())
    except ValueError:
        return None
    if isinstance(address, ipaddress.IPv6Address):
        if address.ipv4_mapped:
            return str(address.ipv4_mapped)
        # One subscriber usually controls a whole /64, so limit the network rather than the address.
        return str(ipaddress.ip_network((address, 64), strict=False))
    return str(address)


def client_ip(scope: Scope, trusted_hops: int, ip_header: str | None = None) -> str:
    """Return the caller's address, believing forwarding headers only when configured to.

    X-Forwarded-For is appended to by each proxy, so with N trusted proxies the Nth entry from
    the right is the last one a client could not forge.
    """
    headers = Headers(scope=scope)
    if ip_header and (address := _parse(headers.get(ip_header))):
        return address
    if trusted_hops:
        chain = [part for value in headers.getlist("x-forwarded-for") for part in value.split(",")]
        if len(chain) >= trusted_hops and (address := _parse(chain[-trusted_hops])):
            return address
    client = scope.get("client")
    return _parse(client[0] if client else None) or "unknown"


def hash_ip(ip: str, salt: str) -> str:
    return hmac.new(salt.encode(), ip.encode(), hashlib.sha256).hexdigest()


class RequestLimiter:
    """Sliding one-minute window per key."""

    def __init__(self, per_minute: int, *, window: float = 60.0, max_keys: int = 20_000) -> None:
        self.per_minute = per_minute
        self.window = window
        self.max_keys = max_keys
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def hit(self, key: str) -> int | None:
        """Record a request. Returns seconds to wait when the caller is over the limit."""
        now = time.monotonic()
        with self._lock:
            if key not in self._hits and len(self._hits) >= self.max_keys:
                self._drop_idle(now)
            hits = self._hits.setdefault(key, deque())
            while hits and hits[0] <= now - self.window:
                hits.popleft()
            if len(hits) >= self.per_minute:
                return max(1, int(hits[0] + self.window - now) + 1)
            hits.append(now)
            return None

    def _drop_idle(self, now: float) -> None:
        self._hits = {key: hits for key, hits in self._hits.items() if hits and hits[-1] > now - self.window}
        while len(self._hits) >= self.max_keys:
            self._hits.pop(next(iter(self._hits)))
