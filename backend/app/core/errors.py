"""Error types and the handlers that give every failure the same JSON shape."""

from __future__ import annotations

import logging
import re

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
    "too_many_active": 429,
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
    """A plain sentence for a Pydantic error, whose own wording is meant for developers."""
    kind, context = str(error.get("type")), error.get("ctx") or {}
    if kind == "value_error":  # raised by our own validators
        return str(error.get("msg", "")).removeprefix("Value error, ")
    if kind in ("string_too_short", "too_short"):
        least = context.get("min_length", 1)
        return "This cannot be empty." if least == 1 else f"Use at least {least} characters."
    if kind in ("string_too_long", "too_long"):
        return f"Use at most {context.get('max_length')} characters."
    if kind == "literal_error":
        return f"Choose one of: {', '.join(re.findall(r"'([^']+)'", str(context.get('expected'))))}."
    if kind == "greater_than_equal":
        return f"Use a number of at least {context.get('ge')}."
    if kind == "less_than_equal":
        return f"Use a number of at most {context.get('le')}."
    if kind.startswith("int_"):
        return "Use a whole number."
    if kind.startswith("bool_"):
        return "Use true or false."
    return {
        "missing": "This is required.",
        "extra_forbidden": "This field is not recognised.",
        "string_type": "Use text here.",
        "json_invalid": "The request is not valid JSON.",
    }.get(kind, "This value is not valid.")


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def handle_api_error(_: Request, exc: ApiError) -> JSONResponse:
        return error_response(exc)

    @app.exception_handler(RequestValidationError)
    async def handle_validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        fields: dict[str, str] = {}
        for error in exc.errors():
            # Later parts name a branch of a union or a position in broken JSON, not a field.
            name = next((part for part in error["loc"][1:2] if isinstance(part, str)), "body")
            fields.setdefault(name, _readable(error))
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
