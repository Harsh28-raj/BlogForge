"""Error types and the handlers that give every failure the same JSON shape."""

from __future__ import annotations

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

logger = logging.getLogger(__name__)

STATUS_BY_CODE = {
    "invalid_workspace": 400,
    "validation_error": 422,
    "not_found": 404,
    "conflict": 409,
    "rate_limited": 429,
    "provider_error": 502,
    "internal_error": 500,
}


class ApiError(Exception):
    def __init__(
        self,
        code: str,
        message: str,
        *,
        fields: dict[str, str] | None = None,
        retry_after: int | None = None,
        status: int | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.fields = fields
        self.retry_after = retry_after
        self.status = status or STATUS_BY_CODE[code]


def not_found(message: str = "We could not find that blog.") -> ApiError:
    return ApiError("not_found", message)


def error_body(code: str, message: str, fields: dict[str, str] | None = None) -> dict:
    return {"error": {"code": code, "message": message, "fields": fields}}


def error_response(error: ApiError) -> JSONResponse:
    headers = {"Retry-After": str(error.retry_after)} if error.retry_after is not None else None
    return JSONResponse(
        error_body(error.code, error.message, error.fields), status_code=error.status, headers=headers
    )


def _readable(error: dict) -> str:
    message = str(error.get("msg", "Invalid value"))
    return message.removeprefix("Value error, ")


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def handle_api_error(_: Request, exc: ApiError) -> JSONResponse:
        return error_response(exc)

    @app.exception_handler(RequestValidationError)
    async def handle_validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        fields: dict[str, str] = {}
        for error in exc.errors():
            parts = [str(part) for part in error["loc"] if part not in ("body", "query", "path", "header")]
            fields.setdefault(".".join(parts) or "body", _readable(error))
        return JSONResponse(
            error_body("validation_error", "Some fields need attention.", fields), status_code=422
        )

    @app.exception_handler(HTTPException)
    async def handle_http(_: Request, exc: HTTPException) -> JSONResponse:
        if exc.status_code == 404:
            body = error_body("not_found", "There is nothing at this address.")
        elif exc.status_code < 500:
            body = error_body("validation_error", str(exc.detail))
        else:
            body = error_body("internal_error", "Something went wrong on our side. Please try again.")
        return JSONResponse(body, status_code=exc.status_code, headers=exc.headers)
