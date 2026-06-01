from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from hermes.control.execution_scope import (
    apply_execution_scope_to_plan,
    mark_critical_steps,
)
from hermes.context.task_context_store import TaskContextStore, safe_context_call
from hermes.observability.trace_writer import safe_write_trace_event
from hermes.schemas.execution_plan import (
    ExecutionPlan,
    ExecutionStep,
    PLANNER_VERSION,
    save_execution_plan,
)
from hermes.schemas.task_context import TaskContext
from hermes.schemas.task_request import StandardTaskRequest, sanitize_for_storage


PROJECT_ROOT = Path(__file__).resolve().parents[2]


class HermesPlanner:
    def __init__(self, store: TaskContextStore | None = None) -> None:
        self.store = store or TaskContextStore(PROJECT_ROOT)

    def create_plan(
        self,
        task_request: StandardTaskRequest | dict[str, Any],
        context: TaskContext | dict[str, Any],
        task_dir: str | Path | None = None,
    ) -> ExecutionPlan:
        request = task_request if isinstance(task_request, StandardTaskRequest) else StandardTaskRequest(**task_request)
        task_context = context if isinstance(context, TaskContext) else TaskContext(**context)
        resolved_task_dir = self._resolve_task_dir(task_dir, request, task_context)

        try:
            safe_write_trace_event(
                trace_id=task_context.trace_id,
                task_id=request.task_id,
                stage="planner",
                step_name="planner_started",
                status="running",
                input_summary=request.raw_input,
                metadata={"task_type": request.task_type, "dry_run": request.dry_run},
            )
            plan = ExecutionPlan(
                task_id=request.task_id,
                trace_id=task_context.trace_id,
                source=request.source,
                task_type=request.task_type or "unknown",
                planner_version=PLANNER_VERSION,
                dry_run=request.dry_run,
                preferred_provider=request.preferred_provider,
                steps=self._create_steps(request),
                metadata={
                    "context_task_id": task_context.task_id,
                    "planner_boundary": "planner_only_creates_execution_plan",
                },
            )
            mark_critical_steps(plan)
            apply_execution_scope_to_plan(plan, request)
            self._write_control_events(plan, resolved_task_dir)
            plan_path = save_execution_plan(plan, resolved_task_dir)
            self.store.write_execution_plan(resolved_task_dir, plan.to_dict())
            safe_write_trace_event(
                trace_id=task_context.trace_id,
                task_id=request.task_id,
                stage="planner",
                step_name="planner_created_execution_plan",
                status="done",
                input_summary=request.raw_input,
                output_summary=plan_path,
                metadata={"plan_id": plan.plan_id, "steps": len(plan.steps)},
            )
            return plan
        except Exception as exc:
            safe_context_call(
                "write planner error",
                self.store.write_error,
                resolved_task_dir,
                str(exc),
                {"stage": "planner", "error_type": exc.__class__.__name__},
            )
            safe_write_trace_event(
                trace_id=task_context.trace_id,
                task_id=request.task_id,
                stage="planner",
                step_name="planner_failed",
                status="failed",
                input_summary=request.raw_input,
                error_reason=str(exc),
                metadata={"error_type": exc.__class__.__name__},
            )
            raise

    def _create_steps(self, request: StandardTaskRequest) -> list[ExecutionStep]:
        scope = str(request.execution_scope or "task_default").strip()
        task_type = str(request.task_type or "unknown").strip() or "unknown"
        if scope == "manual_only":
            return [self._manual_review_step(request)]
        if scope == "video_only":
            return [self._video_generation_step(request)]
        if scope == "full_pipeline" and task_type != "workflow_task":
            return [
                self._image_generation_step(request),
                self._video_generation_step(request),
                self._publish_step(request),
            ]
        return [self._create_step(request)]

    def _create_step(self, request: StandardTaskRequest) -> ExecutionStep:
        task_type = str(request.task_type or "unknown").strip() or "unknown"
        if task_type in {"auto", "image_edit", "image_expand", "image_variation"}:
            task_type = "image_generation"
        if task_type == "batch_image_generation":
            task_type = "batch_image"
        base_input = {
            "raw_input": request.raw_input,
            "metadata": sanitize_for_storage(request.metadata),
            "files": list(request.files),
            "dry_run": request.dry_run,
        }
        provider = request.preferred_provider
        if task_type == "image_generation":
            return self._image_generation_step(request, base_input=base_input)
        if task_type in {"batch_image", "batch_image_generation"}:
            return ExecutionStep(
                step_id="step_batch_image_001",
                step_name="batch_image_generation",
                step_type="batch_image",
                adapter="batch_image_tool",
                provider=provider,
                input=base_input,
                expected_output={"type": "batch_outputs"},
                retry_policy={"max_attempts": 0},
            )
        if task_type == "workflow_task":
            return ExecutionStep(
                step_id="step_workflow_task_001",
                step_name="workflow_task",
                step_type="workflow_task",
                adapter="workflow_runner",
                provider=provider,
                input=base_input,
                expected_output={"type": "workflow_result"},
                retry_policy={"max_attempts": 0},
            )
        if task_type == "self_media":
            return ExecutionStep(
                step_id="step_self_media_001",
                step_name="self_media_placeholder",
                step_type="self_media",
                adapter="self_media_placeholder",
                provider=provider,
                input=base_input,
                expected_output={"type": "self_media_package"},
                retry_policy={"max_attempts": 0},
                metadata={"placeholder": True},
            )
        return self._manual_review_step(request, base_input=base_input)

    def _base_input(self, request: StandardTaskRequest) -> dict[str, Any]:
        return {
            "raw_input": request.raw_input,
            "metadata": sanitize_for_storage(request.metadata),
            "files": list(request.files),
            "dry_run": request.dry_run,
        }

    def _image_generation_step(self, request: StandardTaskRequest, base_input: dict[str, Any] | None = None) -> ExecutionStep:
        return ExecutionStep(
            step_id="step_image_generation_001",
            step_name="image_generation",
            step_type="image_generation",
            adapter="image_generation",
            provider=request.preferred_provider,
            input=base_input or self._base_input(request),
            expected_output={"type": "image_file"},
            retry_policy={"max_attempts": 0},
        )

    def _video_generation_step(self, request: StandardTaskRequest, base_input: dict[str, Any] | None = None) -> ExecutionStep:
        return ExecutionStep(
            step_id="step_video_generation_001",
            step_name="video_generation",
            step_type="video_generation",
            adapter="workflow_runner",
            provider=request.preferred_provider,
            input=base_input or self._base_input(request),
            expected_output={"type": "video_file"},
            retry_policy={"max_attempts": 0},
            is_critical=True,
        )

    def _publish_step(self, request: StandardTaskRequest, base_input: dict[str, Any] | None = None) -> ExecutionStep:
        return ExecutionStep(
            step_id="step_publish_001",
            step_name="publish",
            step_type="publish",
            adapter=None,
            provider=request.preferred_provider,
            input=base_input or self._base_input(request),
            expected_output={"type": "publish_result"},
            retry_policy={"max_attempts": 0},
            is_critical=True,
        )

    def _manual_review_step(self, request: StandardTaskRequest, base_input: dict[str, Any] | None = None) -> ExecutionStep:
        return ExecutionStep(
            step_id="step_manual_review_001",
            step_name="manual_review_required",
            step_type="unknown",
            adapter=None,
            provider=request.preferred_provider,
            input=base_input or self._base_input(request),
            expected_output={"type": "manual_review"},
            retry_policy={"max_attempts": 0},
            metadata={"reason": "unknown task_type requires manual review"},
        )

    def _write_control_events(self, plan: ExecutionPlan, task_dir: Path) -> None:
        metadata = plan.metadata if isinstance(plan.metadata, dict) else {}
        events = metadata.get("control_events") if isinstance(metadata.get("control_events"), list) else []
        trace_names = {
            "scope_resolved": "control_scope_resolved",
            "step_enabled": "control_step_enabled",
            "step_blocked": "control_step_blocked",
            "step_requires_approval": "control_step_requires_approval",
            "approval_pending": "approval_pending",
        }
        for event in events:
            if not isinstance(event, dict):
                continue
            safe_context_call("append planner control event", self.store.append_control_event, task_dir, event)
            event_type = str(event.get("event_type") or "")
            safe_write_trace_event(
                trace_id=plan.trace_id,
                task_id=plan.task_id,
                stage="planner",
                step_name=trace_names.get(event_type, f"control_{event_type}" if event_type else "control_event"),
                status=str(event.get("reason") or event_type or "control"),
                input_summary=str(event.get("step_type") or plan.task_type),
                output_summary=str(event.get("reason") or ""),
                metadata={
                    "plan_id": plan.plan_id,
                    "step_id": event.get("step_id"),
                    "execution_scope": event.get("execution_scope"),
                    "event_type": event_type,
                },
            )

    def _resolve_task_dir(
        self,
        task_dir: str | Path | None,
        request: StandardTaskRequest,
        context: TaskContext,
    ) -> Path:
        if task_dir is not None:
            path = Path(task_dir)
            return path if path.is_absolute() else PROJECT_ROOT / path
        for metadata in (context.metadata, request.metadata):
            if not isinstance(metadata, dict):
                continue
            value = str(metadata.get("context_dir") or metadata.get("task_dir") or metadata.get("output_dir") or "").strip()
            if value and value != "auto":
                path = Path(value)
                return path if path.is_absolute() else PROJECT_ROOT / path
        return PROJECT_ROOT / "tasks" / request.task_id


def load_task_request_from_dir(task_dir: str | Path) -> StandardTaskRequest:
    resolved = Path(task_dir)
    request_path = resolved / "standard_task_request.json"
    if request_path.is_file():
        payload = json.loads(request_path.read_text(encoding="utf-8"))
        if not isinstance(payload, dict):
            raise ValueError(f"standard_task_request.json must be an object: {request_path}")
        return StandardTaskRequest(**payload)
    for name in ("task.json", "workflow_task.json", "task.normalized.json", "task.raw.json"):
        path = resolved / name
        if path.is_file():
            payload = json.loads(path.read_text(encoding="utf-8"))
            if not isinstance(payload, dict):
                raise ValueError(f"{name} must be an object: {path}")
            return StandardTaskRequest.from_legacy_task(payload, task_path=path, task_dir=resolved, output_dir=resolved)
    raise FileNotFoundError(f"no task request source found in {resolved}")
