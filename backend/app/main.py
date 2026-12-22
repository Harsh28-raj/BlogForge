from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse

from app import __version__
from app.api.routes import blogs, system
from app.core.config import Settings, get_settings
from app.core.errors import install_error_handlers
from app.core.logging import configure_logging
from app.core.middleware import RequestContextMiddleware, RequestGuardMiddleware
from app.core.rate_limit import RequestLimiter
from app.db.session import Database
from app.pipeline.providers.base import Providers
from app.pipeline.providers.factory import build_providers
from app.services.jobs import JobManager

logger = logging.getLogger(__name__)


def create_app(settings: Settings | None = None, providers: Providers | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level, settings.secrets)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        db = Database(settings.database_url)
        db.create_tables()
        jobs = JobManager(db, settings, providers or build_providers(settings))
        jobs.start()
        app.state.db, app.state.jobs = db, jobs
        logger.info("started", extra={"version": __version__, "model": jobs.providers.llm.name})
        yield
        jobs.shutdown()
        db.dispose()

    app = FastAPI(
        title="BlogForge API",
        version=__version__,
        description="Turns a topic into a researched, illustrated article. Send `X-Workspace-Id` (UUID v4).",
        lifespan=lifespan,
    )
    app.state.settings = settings
    install_error_handlers(app)

    api = APIRouter(prefix="/api/v1")
    api.include_router(system.router)
    api.include_router(blogs.router)
    app.include_router(api)

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/docs")

    # The last one added runs first. CORS wraps the guard so browsers can read its 429 responses.
    app.add_middleware(
        RequestGuardMiddleware,
        limiter=RequestLimiter(settings.requests_per_minute_per_ip),
        max_bytes=settings.max_request_bytes,
        trusted_hops=settings.trusted_proxy_hops,
        ip_header=settings.client_ip_header,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_origin_regex=settings.cors_origin_regex,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["Content-Type", "X-Workspace-Id"],
        expose_headers=["Content-Disposition", "Retry-After", "X-Request-Id"],
        max_age=600,
    )
    app.add_middleware(RequestContextMiddleware)
    return app


app = create_app()
