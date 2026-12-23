from __future__ import annotations

import uuid
from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends, Header, Request
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import ApiError
from app.core.rate_limit import client_ip, hash_ip
from app.db.session import Database
from app.services.jobs import JobManager


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_db(request: Request) -> Database:
    return request.app.state.db


def get_jobs(request: Request) -> JobManager:
    return request.app.state.jobs


def get_session(db: Annotated[Database, Depends(get_db)]) -> Iterator[Session]:
    with db.session() as session:
        yield session


def get_workspace(
    x_workspace_id: Annotated[str | None, Header(description="A UUID v4 created by the browser.")] = None,
) -> str:
    try:
        workspace = uuid.UUID(x_workspace_id or "")
    except ValueError:
        workspace = None
    if workspace is None or workspace.version != 4 or len(x_workspace_id or "") != 36:
        raise ApiError("invalid_workspace", "The X-Workspace-Id header must be a UUID v4.")
    return str(workspace)


def get_ip_hash(request: Request, settings: Annotated[Settings, Depends(get_settings)]) -> str:
    ip = client_ip(request.scope, settings.trusted_proxy_hops, settings.client_ip_header)
    return hash_ip(ip, settings.ip_hash_salt.get_secret_value())


SettingsDep = Annotated[Settings, Depends(get_settings)]
DatabaseDep = Annotated[Database, Depends(get_db)]
JobsDep = Annotated[JobManager, Depends(get_jobs)]
SessionDep = Annotated[Session, Depends(get_session)]
WorkspaceDep = Annotated[str, Depends(get_workspace)]
IpHashDep = Annotated[str, Depends(get_ip_hash)]
