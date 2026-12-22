from __future__ import annotations

import logging
from typing import Annotated

from fastapi import APIRouter, Query, Response
from fastapi.responses import JSONResponse

from app import __version__
from app.api.deps import DatabaseDep, JobsDep, SessionDep, SettingsDep, WorkspaceDep
from app.core.errors import error_body, not_found
from app.db import repository as repo
from app.schemas.blog import Config, Health, Limits, Stats

router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("/health", response_model=Health, tags=["system"])
def health(db: DatabaseDep):
    try:
        db.ping()
    except Exception:
        logger.exception("database check failed")
        return JSONResponse(error_body("internal_error", "The database is not reachable."), status_code=503)
    return Health(version=__version__)


@router.get("/config", tags=["system"])
def config(settings: SettingsDep, jobs: JobsDep) -> Config:
    providers = jobs.providers
    return Config(
        version=__version__,
        demo_mode=providers.demo,
        research_available=providers.search is not None,
        images_available=providers.images is not None and settings.max_images_per_blog > 0,
        model=providers.llm.name,
        image_provider=providers.images.name if providers.images else None,
        limits=Limits(
            max_active_per_workspace=settings.max_active_per_workspace, blogs_per_day=settings.blogs_per_day
        ),
    )


@router.get("/stats", tags=["blogs"])
def stats(
    session: SessionDep, workspace: WorkspaceDep,
    utc_offset: Annotated[int, Query(ge=-840, le=840, description="Minutes east of UTC.")] = 0,
) -> Stats:  # fmt: skip
    return repo.workspace_stats(session, workspace, utc_offset)


@router.get("/images/{image_id}", tags=["blogs"], response_class=Response)
def image(image_id: str, session: SessionDep) -> Response:
    row = repo.get_image(session, image_id)
    if row is None:
        raise not_found("We could not find that image.")
    return Response(
        row.data,
        media_type=row.mime,
        headers={
            "Cache-Control": "public, max-age=31536000, immutable",
            "Cross-Origin-Resource-Policy": "cross-origin",
            "Content-Security-Policy": "default-src 'none'; sandbox",
        },
    )
