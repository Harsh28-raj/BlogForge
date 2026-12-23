from __future__ import annotations


class RunCancelled(Exception):
    """The run was cancelled, deleted or replaced. Not an error."""


class RunTimedOut(Exception):
    """The run exceeded RUN_TIMEOUT_SECONDS."""


class ProviderError(Exception):
    """A provider call failed. `message` is safe to show; the original error is only ever logged."""

    def __init__(
        self,
        message: str,
        *,
        retryable: bool = False,
        retry_after: float | None = None,
        rate_limited: bool = False,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.retryable = retryable
        self.retry_after = retry_after
        self.rate_limited = rate_limited
