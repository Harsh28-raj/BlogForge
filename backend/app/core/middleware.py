"""Plain ASGI middleware.

Starlette's BaseHTTPMiddleware is avoided because it interferes with disconnect detection on
streaming responses, which the event endpoint relies on.
"""

from __future__ import annotations

import logging
import time
import uuid

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.errors import ApiError, error_response
from app.core.logging import request_id_var
from app.core.rate_limit import RequestLimiter, client_ip

logger = logging.getLogger("app.access")

API_CSP = "default-src 'none'; frame-ancestors 'none'"
DOCS_PATHS = ("/docs", "/redoc")


class RequestContextMiddleware:
    """Request id, access log, security headers and a last-resort JSON 500."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        request_id = uuid.uuid4().hex[:16]
        token = request_id_var.set(request_id)
        started = time.perf_counter()
        status = 0

        async def send_with_headers(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                headers = MutableHeaders(scope=message)
                headers["X-Request-Id"] = request_id
                headers.setdefault("X-Content-Type-Options", "nosniff")
                headers.setdefault("X-Frame-Options", "DENY")
                headers.setdefault("Referrer-Policy", "no-referrer")
                headers.setdefault("Strict-Transport-Security", "max-age=31536000")
                if not scope["path"].startswith(DOCS_PATHS):
                    headers.setdefault("Content-Security-Policy", API_CSP)
            await send(message)

        try:
            await self.app(scope, receive, send_with_headers)
        except Exception:
            logger.exception("unhandled error")
            if status:
                raise
            error = ApiError("internal_error", "Something went wrong on our side. Please try again.")
            await error_response(error)(scope, receive, send_with_headers)
        finally:
            logger.info(
                "request",
                extra={
                    "method": scope["method"],
                    "path": scope["path"],
                    "status": status,
                    "duration_ms": round((time.perf_counter() - started) * 1000),
                },
            )
            request_id_var.reset(token)


class RequestGuardMiddleware:
    """Per-IP request rate and body size limits, applied before anything is parsed."""

    def __init__(
        self,
        app: ASGIApp,
        *,
        limiter: RequestLimiter,
        max_bytes: int,
        trusted_hops: int,
        ip_header: str | None,
    ) -> None:
        self.app = app
        self.limiter = limiter
        self.max_bytes = max_bytes
        self.trusted_hops = trusted_hops
        self.ip_header = ip_header

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        path: str = scope["path"]
        if path != "/api/v1/health" and not path.startswith("/api/v1/images/"):
            retry_after = self.limiter.hit(client_ip(scope, self.trusted_hops, self.ip_header))
            if retry_after:
                error = ApiError(
                    "rate_limited", "Too many requests. Please slow down.", retry_after=retry_after
                )
                await error_response(error)(scope, receive, send)
                return

        if scope["method"] in ("GET", "HEAD", "OPTIONS"):
            await self.app(scope, receive, send)
            return

        too_large = ApiError("validation_error", "The request is too large.")
        declared = Headers(scope=scope).get("content-length", "")
        if declared.isdigit() and int(declared) > self.max_bytes:
            await error_response(too_large)(scope, receive, send)
            return

        # Bodies are small by design, so buffer up to the limit: chunked uploads carry no length.
        chunks: list[bytes] = []
        size = 0
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            size += len(chunk)
            if size > self.max_bytes:
                await error_response(too_large)(scope, receive, send)
                return
            chunks.append(chunk)
            if not message.get("more_body", False):
                break
        body: bytes | None = b"".join(chunks)

        async def replay() -> Message:
            nonlocal body
            if body is not None:
                message: Message = {"type": "http.request", "body": body, "more_body": False}
                body = None
                return message
            return await receive()

        await self.app(scope, replay, send)
