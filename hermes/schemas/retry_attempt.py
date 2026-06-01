from __future__ import annotations

import secrets
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field

from hermes.schemas.task_request import now_iso, sanitize_for_storage


RETRY_STATUSES = {"started", "done", "failed", "skipped"}
RETRY_POLICIES = {"retry_once"}


def generate_retry_id() -> str:
    return f"retry_{datetime.now().strftime('%Y%m%d_%H%M%S')}_{secrets.token_hex(3)}"


class RetryAttempt(BaseModel):
    retry_id: str = Field(default_factory=generate_retry_id)
    task_id: str
    trace_id: str
    plan_id: str | None = None
    step_id: str | None = None
    error_id: str | None = None
    attempt: int = 1
    policy: str = "retry_once"
    status: str = "started"
    started_at: str = Field(default_factory=now_iso)
    ended_at: str | None = None
    error_type: str | None = None
    result_summary: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        payload = self.dict()
        payload["attempt"] = 1
        if payload["policy"] not in RETRY_POLICIES:
            payload["policy"] = "retry_once"
        if payload["status"] not in RETRY_STATUSES:
            payload["status"] = "started"
        if payload.get("result_summary") is not None:
            summary = str(payload["result_summary"])
            payload["result_summary"] = summary if len(summary) <= 500 else summary[:500] + "...[truncated]"
        payload["metadata"] = sanitize_for_storage(payload.get("metadata") or {})
        return sanitize_for_storage(payload)
