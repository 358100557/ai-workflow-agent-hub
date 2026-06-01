from __future__ import annotations

import secrets
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field

from hermes.schemas.task_request import now_iso, sanitize_for_storage


FAILURE_REVIEW_STATUSES = {
    "created",
    "pending",
    "waiting_review",
    "in_review",
    "resolved",
    "ignored",
    "retry_requested",
    "replan_requested",
    "stopped",
    "rejected",
    "cancelled",
}
FAILURE_REVIEW_DECISIONS = {
    "pending",
    "need_human_review",
    "retryable",
    "ignored",
    "resolved",
    "retry_requested",
    "replan_requested",
    "stopped",
    "manual_review",
    "ask_user_for_input",
    "retry_later",
    "mark_failed",
    "mark_resolved",
}


def generate_failure_review_id() -> str:
    return f"review_{datetime.now().strftime('%Y%m%d_%H%M%S')}_{secrets.token_hex(3)}"


def _short_text(value: Any, limit: int = 1000) -> str:
    text = str(value or "")
    if len(text) > limit:
        text = text[:limit] + "...[truncated]"
    return str(sanitize_for_storage(text))


class FailureReview(BaseModel):
    review_id: str = Field(default_factory=generate_failure_review_id)
    task_id: str
    trace_id: str
    plan_id: str | None = None
    step_id: str | None = None
    step_type: str | None = None
    error_id: str | None = None
    error: str = ""
    error_type: str | None = None
    status: str = "pending"
    decision: str = "pending"
    reason: str = ""
    summary: str = ""
    reviewer_id: str | None = None
    created_at: str = Field(default_factory=now_iso)
    updated_at: str = Field(default_factory=now_iso)
    metadata: dict[str, Any] = Field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        payload = self.dict()
        if payload["status"] not in FAILURE_REVIEW_STATUSES:
            payload["status"] = "pending"
        if payload["decision"] not in FAILURE_REVIEW_DECISIONS:
            payload["decision"] = "pending"
        payload["error"] = _short_text(payload.get("error"), 1000)
        payload["reason"] = _short_text(payload.get("reason"), 500)
        payload["summary"] = _short_text(payload.get("summary"), 1000)
        payload["metadata"] = sanitize_for_storage(payload.get("metadata") or {})
        return sanitize_for_storage(payload)
