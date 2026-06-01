from __future__ import annotations

import json
import secrets
from datetime import datetime
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field

from hermes.schemas.task_request import now_iso, sanitize_for_storage


PLAN_STATUSES = {"planned", "executing", "done", "failed", "waiting_approval", "waiting_review", "partial"}
STEP_STATUSES = {"planned", "running", "done", "failed", "skipped", "waiting_approval"}
PLANNER_VERSION = "hermes_v1.7_planner"


def generate_plan_id() -> str:
    return f"plan_{datetime.now().strftime('%Y%m%d_%H%M%S')}_{secrets.token_hex(3)}"


def generate_step_id(prefix: str = "step") -> str:
    return f"{prefix}_{secrets.token_hex(4)}"


def _resolve_plan_path(task_dir_or_path: str | Path) -> Path:
    path = Path(task_dir_or_path)
    if path.name == "execution_plan.json":
        return path
    return path / "execution_plan.json"


class ExecutionStep(BaseModel):
    step_id: str = Field(default_factory=generate_step_id)
    step_name: str
    step_type: str = "unknown"
    adapter: str | None = None
    provider: str | None = None
    input: dict[str, Any] = Field(default_factory=dict)
    expected_output: dict[str, Any] = Field(default_factory=dict)
    depends_on: list[str] = Field(default_factory=list)
    status: str = "planned"
    retry_policy: dict[str, Any] = Field(default_factory=dict)
    metadata: dict[str, Any] = Field(default_factory=dict)
    enabled: bool = True
    requires_approval: bool = False
    approval_status: str = "not_required"
    skip_reason: str | None = None
    control_reason: str | None = None
    is_critical: bool = False

    def to_dict(self) -> dict[str, Any]:
        return sanitize_for_storage(self.dict())


class ExecutionPlan(BaseModel):
    plan_id: str = Field(default_factory=generate_plan_id)
    task_id: str
    trace_id: str
    source: str = "cli"
    task_type: str = "unknown"
    planner_version: str = PLANNER_VERSION
    created_at: str = Field(default_factory=now_iso)
    dry_run: bool = True
    preferred_provider: str | None = None
    status: str = "planned"
    steps: list[ExecutionStep] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)
    execution_scope: str = "task_default"
    allowed_steps: list[str] = Field(default_factory=list)
    blocked_steps: list[str] = Field(default_factory=list)
    auto_continue: bool = False
    requires_approval: bool = False
    approval_status: str = "not_required"

    def to_dict(self) -> dict[str, Any]:
        return sanitize_for_storage(self.dict())


def save_execution_plan(plan: ExecutionPlan | dict[str, Any], task_dir: str | Path) -> str:
    payload = plan.to_dict() if isinstance(plan, ExecutionPlan) else sanitize_for_storage(dict(plan))
    path = _resolve_plan_path(task_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return str(path)


def load_execution_plan(task_dir_or_path: str | Path) -> ExecutionPlan:
    path = _resolve_plan_path(task_dir_or_path)
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError(f"execution_plan.json must be an object: {path}")
    if payload.get("plan_id") and isinstance(payload.get("steps"), list):
        return ExecutionPlan(**payload)
    return _legacy_plan_to_execution_plan(payload)


def _legacy_plan_to_execution_plan(payload: dict[str, Any]) -> ExecutionPlan:
    task_id = str(payload.get("task_id") or "unknown")
    raw_steps = payload.get("steps") if isinstance(payload.get("steps"), list) else []
    steps: list[ExecutionStep] = []
    for index, raw_step in enumerate(raw_steps, start=1):
        item = raw_step if isinstance(raw_step, dict) else {"name": str(raw_step)}
        name = str(item.get("step_name") or item.get("name") or f"legacy_step_{index}")
        status = str(item.get("status") or "planned")
        if status == "success":
            status = "done"
        if status not in STEP_STATUSES:
            status = "planned"
        steps.append(
            ExecutionStep(
                step_id=str(item.get("step_id") or f"legacy_{index:03d}"),
                step_name=name,
                step_type=str(item.get("step_type") or payload.get("task_type") or "unknown"),
                adapter=str(item.get("adapter") or payload.get("executor") or "") or None,
                provider=str(item.get("provider") or payload.get("provider") or "") or None,
                input=sanitize_for_storage({"legacy_step": item, "legacy_plan": payload}),
                expected_output={"type": "legacy_output"},
                status=status,
                metadata={"legacy": True},
                enabled=bool(item.get("enabled", True)),
                requires_approval=bool(item.get("requires_approval", False)),
                approval_status=str(item.get("approval_status") or "not_required"),
                skip_reason=item.get("skip_reason"),
                control_reason=item.get("control_reason"),
                is_critical=bool(item.get("is_critical", False)),
            )
        )
    if not steps:
        steps.append(
            ExecutionStep(
                step_id="legacy_001",
                step_name="legacy_execution",
                step_type=str(payload.get("task_type") or "unknown"),
                adapter=str(payload.get("executor") or "") or None,
                provider=str(payload.get("provider") or "") or None,
                input=sanitize_for_storage(payload),
                expected_output={"type": "legacy_output"},
                metadata={"legacy": True},
            )
        )
    return ExecutionPlan(
        plan_id=str(payload.get("plan_id") or generate_plan_id()),
        task_id=task_id,
        trace_id=str(payload.get("trace_id") or f"legacy_{task_id}"),
        source=str(payload.get("source") or "legacy"),
        task_type=str(payload.get("task_type") or "unknown"),
        planner_version=str(payload.get("planner_version") or payload.get("plan_version") or "legacy"),
        created_at=str(payload.get("created_at") or now_iso()),
        dry_run=str(payload.get("run_mode") or payload.get("mode") or "dry_run") != "real_run",
        preferred_provider=str(payload.get("preferred_provider") or payload.get("provider") or "") or None,
        status=str(payload.get("status") or "planned") if str(payload.get("status") or "planned") in PLAN_STATUSES else "planned",
        steps=steps,
        metadata={"legacy_plan": sanitize_for_storage(payload)},
        execution_scope=str(payload.get("execution_scope") or "task_default"),
        allowed_steps=[str(item).strip() for item in payload.get("allowed_steps", []) if str(item or "").strip()]
        if isinstance(payload.get("allowed_steps"), list)
        else [],
        blocked_steps=[str(item).strip() for item in payload.get("blocked_steps", []) if str(item or "").strip()]
        if isinstance(payload.get("blocked_steps"), list)
        else [],
        auto_continue=bool(payload.get("auto_continue", False)),
        requires_approval=bool(payload.get("requires_approval", False)),
        approval_status=str(payload.get("approval_status") or "not_required"),
    )
