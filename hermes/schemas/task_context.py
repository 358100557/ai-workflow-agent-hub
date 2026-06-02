from __future__ import annotations

import json
import secrets
from datetime import datetime
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field

from hermes.schemas.task_request import StandardTaskRequest, now_iso, sanitize_for_storage


CONTEXT_STATUSES = {"created", "running", "partial", "done", "failed", "cancelled", "waiting_approval", "waiting_review"}


def generate_trace_id() -> str:
    return f"trace_{datetime.now().strftime('%Y%m%d_%H%M%S')}_{secrets.token_hex(4)}"


def normalize_context_status(status: str) -> str:
    value = str(status or "").strip().lower()
    if value == "success":
        return "done"
    if value in CONTEXT_STATUSES:
        return value
    return "failed" if value == "error" else "created"


class TaskContext(BaseModel):
    task_id: str
    trace_id: str = Field(default_factory=generate_trace_id)
    source: str = "cli"
    user_id: str | None = None
    task_type: str = "unknown"
    status: str = "created"
    raw_input: str = ""
    preferred_provider: str | None = None
    created_at: str = Field(default_factory=now_iso)
    updated_at: str = Field(default_factory=now_iso)
    current_step: str | None = None
    previous_steps: list[dict[str, Any]] = Field(default_factory=list)
    execution_plan: dict[str, Any] | None = None
    execution_result: dict[str, Any] | None = None
    adapter_results: list[dict[str, Any]] = Field(default_factory=list)
    health_checks: list[dict[str, Any]] = Field(default_factory=list)
    control_events: list[dict[str, Any]] = Field(default_factory=list)
    error_events: list[dict[str, Any]] = Field(default_factory=list)
    retry_attempts: list[dict[str, Any]] = Field(default_factory=list)
    failure_reviews: list[dict[str, Any]] = Field(default_factory=list)
    human_decision_log: list[dict[str, Any]] = Field(default_factory=list)
    replan_candidates: list[dict[str, Any]] = Field(default_factory=list)
    candidate_apply_previews: list[dict[str, Any]] = Field(default_factory=list)
    error_reason: str | None = None
    error_detail: dict[str, Any] | None = None
    related_files: list[str] = Field(default_factory=list)
    output_files: list[str] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)

    @classmethod
    def from_task_request(
        cls,
        task_request: StandardTaskRequest | dict[str, Any],
        *,
        trace_id: str | None = None,
    ) -> "TaskContext":
        request = task_request if isinstance(task_request, StandardTaskRequest) else StandardTaskRequest(**task_request)
        timestamp = now_iso()
        return cls(
            task_id=request.task_id,
            trace_id=trace_id or generate_trace_id(),
            source=request.source or "cli",
            user_id=request.user_id,
            task_type=request.task_type or "unknown",
            status="created",
            raw_input=request.raw_input,
            preferred_provider=request.preferred_provider,
            created_at=request.created_at or timestamp,
            updated_at=timestamp,
            related_files=list(request.files),
            metadata=sanitize_for_storage(dict(request.metadata)),
        )

    @classmethod
    def load(cls, path: str | Path) -> "TaskContext":
        payload = json.loads(Path(path).read_text(encoding="utf-8"))
        if not isinstance(payload, dict):
            raise ValueError(f"context.json must be an object: {path}")
        return cls(**payload)

    def save(self, path: str | Path) -> str:
        resolved = Path(path)
        resolved.parent.mkdir(parents=True, exist_ok=True)
        resolved.write_text(json.dumps(self.to_dict(), ensure_ascii=False, indent=2), encoding="utf-8")
        return str(resolved)

    def to_dict(self) -> dict[str, Any]:
        payload = self.dict()
        payload["status"] = normalize_context_status(str(payload.get("status") or "created"))
        return sanitize_for_storage(payload)
