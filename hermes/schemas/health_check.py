from __future__ import annotations

import secrets
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field

from hermes.schemas.task_request import now_iso, sanitize_for_storage


HEALTH_CHECK_STATUSES = {"healthy", "warning", "failed", "skipped"}
HEALTH_CHECK_LEVELS = {"adapter", "provider", "step"}
HEALTH_CHECK_MODES = {"dry_run", "real_run"}


def generate_check_id() -> str:
    return f"health_{datetime.now().strftime('%Y%m%d_%H%M%S')}_{secrets.token_hex(3)}"


class HealthCheckResult(BaseModel):
    check_id: str = Field(default_factory=generate_check_id)
    task_id: str
    trace_id: str
    plan_id: str | None = None
    step_id: str | None = None
    step_type: str | None = None
    adapter: str | None = None
    provider: str | None = None
    mode: str = "dry_run"
    level: str = "step"
    status: str = "healthy"
    can_execute: bool = True
    checked_at: str = Field(default_factory=now_iso)
    warnings: list[str] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        payload = self.dict()
        if payload["mode"] not in HEALTH_CHECK_MODES:
            payload["mode"] = "dry_run"
        if payload["level"] not in HEALTH_CHECK_LEVELS:
            payload["level"] = "step"
        if payload["status"] not in HEALTH_CHECK_STATUSES:
            payload["status"] = "failed"
        return sanitize_for_storage(payload)
