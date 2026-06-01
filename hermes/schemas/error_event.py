from __future__ import annotations

import secrets
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field

from hermes.schemas.task_request import now_iso, sanitize_for_storage


ERROR_STAGES = {
    "planning",
    "preflight",
    "health_check",
    "executor",
    "adapter_execution",
    "provider_call",
    "output_validation",
    "notification",
    "file_io",
    "unknown",
}
ERROR_SEVERITIES = {"info", "warning", "error", "critical"}
SUGGESTED_ACTIONS = {
    "no_retry",
    "retry_once",
    "fail_fast",
    "ask_user_for_input",
    "check_config",
    "check_files",
    "retry_notification_later",
    "manual_review",
    "future_replan",
    "future_switch_provider",
}


def generate_error_id() -> str:
    return f"error_{datetime.now().strftime('%Y%m%d_%H%M%S')}_{secrets.token_hex(3)}"


def _short_summary(value: Any, limit: int = 1000) -> str:
    text = str(value or "")
    if len(text) > limit:
        text = text[:limit] + "...[truncated]"
    return str(sanitize_for_storage(text))


class ErrorEvent(BaseModel):
    error_id: str = Field(default_factory=generate_error_id)
    task_id: str
    trace_id: str
    plan_id: str | None = None
    step_id: str | None = None
    step_type: str | None = None
    adapter: str | None = None
    provider: str | None = None
    stage: str = "unknown"
    error_type: str = "unknown_error"
    severity: str = "error"
    retryable: bool = False
    affects_task_status: bool = True
    suggested_action: str = "manual_review"
    message: str = ""
    raw_error_summary: str | None = None
    created_at: str = Field(default_factory=now_iso)
    metadata: dict[str, Any] = Field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        payload = self.dict()
        if payload["stage"] not in ERROR_STAGES:
            payload["stage"] = "unknown"
        if payload["severity"] not in ERROR_SEVERITIES:
            payload["severity"] = "error"
        if payload["suggested_action"] not in SUGGESTED_ACTIONS:
            payload["suggested_action"] = "manual_review"
        payload["message"] = _short_summary(payload.get("message"), 500)
        if payload.get("raw_error_summary") is not None:
            payload["raw_error_summary"] = _short_summary(payload.get("raw_error_summary"), 1000)
        payload["metadata"] = sanitize_for_storage(payload.get("metadata") or {})
        return sanitize_for_storage(payload)
