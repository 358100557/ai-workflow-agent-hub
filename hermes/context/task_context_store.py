from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Any

from hermes.observability.trace_writer import safe_write_trace_event
from hermes.schemas.error_event import ErrorEvent
from hermes.schemas.failure_review import FailureReview
from hermes.schemas.retry_attempt import RetryAttempt
from hermes.schemas.task_context import TaskContext, normalize_context_status
from hermes.schemas.task_request import StandardTaskRequest, now_iso, sanitize_for_storage


PROJECT_ROOT = Path(__file__).resolve().parents[2]


def _warn(message: str) -> None:
    print(f"warning: {message}")


def _atomic_write_json(path: Path, payload: dict[str, Any]) -> str:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    temp_path.write_text(json.dumps(sanitize_for_storage(payload), ensure_ascii=False, indent=2), encoding="utf-8")
    temp_path.replace(path)
    return str(path)


def _load_json(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError(f"JSON must be an object: {path}")
    return payload


def _as_path(value: str | Path, project_root: Path) -> Path:
    path = Path(value)
    return path if path.is_absolute() else project_root / path


def _step_payload(step_info: dict[str, Any]) -> dict[str, Any]:
    now = now_iso()
    status = str(step_info.get("status") or "done")
    payload = {
        "step_name": str(step_info.get("step_name") or step_info.get("name") or step_info.get("stage_id") or "step"),
        "status": normalize_context_status(status) if status in {"success", "done", "failed", "running", "created", "partial", "cancelled", "waiting_approval", "waiting_review"} else status,
        "started_at": str(step_info.get("started_at") or now),
        "ended_at": str(step_info.get("ended_at") or now),
        "input_summary": str(step_info.get("input_summary") or ""),
        "output_summary": str(step_info.get("output_summary") or ""),
        "error_reason": step_info.get("error_reason"),
    }
    for key in ("step_id", "step_type", "skip_reason", "control_reason", "approval_status"):
        if step_info.get(key) is not None:
            payload[key] = step_info.get(key)
    return payload


class TaskContextStore:
    def __init__(self, project_root: str | Path | None = None) -> None:
        self.project_root = Path(project_root) if project_root is not None else PROJECT_ROOT

    def create_context(self, task_request: StandardTaskRequest | dict[str, Any]) -> TaskContext:
        request = task_request if isinstance(task_request, StandardTaskRequest) else StandardTaskRequest(**task_request)
        task_dir = self._task_dir_from_request(request)
        request.metadata.setdefault("context_dir", str(task_dir))
        context_path = task_dir / "context.json"
        if context_path.is_file():
            return TaskContext.load(context_path)
        context = TaskContext.from_task_request(request)
        context.metadata.setdefault("context_dir", str(task_dir))
        self.save_context(context)
        safe_write_trace_event(
            trace_id=context.trace_id,
            task_id=context.task_id,
            stage="planner",
            step_name="context_created",
            status="created",
            input_summary=request.raw_input,
            output_summary=str(context_path),
            metadata={"source": request.source, "task_type": request.task_type, "dry_run": request.dry_run},
        )
        return context

    def write_task_request(
        self,
        task_request: StandardTaskRequest | dict[str, Any],
        task_dir: str | Path | None = None,
    ) -> str:
        request = task_request if isinstance(task_request, StandardTaskRequest) else StandardTaskRequest(**task_request)
        resolved_dir = _as_path(task_dir, self.project_root) if task_dir is not None else self._task_dir_from_request(request)
        request.metadata.setdefault("context_dir", str(resolved_dir))
        path = resolved_dir / "standard_task_request.json"
        result = _atomic_write_json(path, request.to_dict())
        trace_id = None
        context_path = resolved_dir / "context.json"
        if context_path.is_file():
            try:
                trace_id = TaskContext.load(context_path).trace_id
            except Exception:
                trace_id = None
        safe_write_trace_event(
            trace_id=trace_id or f"pending_{request.task_id}",
            task_id=request.task_id,
            stage="planner",
            step_name="task_created",
            status="created",
            input_summary=request.raw_input,
            output_summary=str(path),
            metadata={"source": request.source, "task_type": request.task_type, "dry_run": request.dry_run},
        )
        return result

    def load_context(self, task_id_or_dir: str | Path) -> TaskContext:
        context_path = self._resolve_context_path(task_id_or_dir)
        if context_path.is_file():
            return TaskContext.load(context_path)
        legacy_task = self._legacy_task_for_context_path(context_path)
        if legacy_task is None:
            raise FileNotFoundError(f"context.json not found: {context_path}")
        request = StandardTaskRequest.from_legacy_task(
            legacy_task["payload"],
            task_path=legacy_task.get("task_path"),
            task_dir=context_path.parent,
        )
        context = self.create_context(request)
        self.write_task_request(request, context_path.parent)
        return context

    def save_context(self, context: TaskContext | dict[str, Any]) -> str:
        payload = context if isinstance(context, TaskContext) else TaskContext(**context)
        payload.updated_at = now_iso()
        context_dir = self._task_dir_from_context(payload)
        payload.metadata.setdefault("context_dir", str(context_dir))
        return _atomic_write_json(context_dir / "context.json", payload.to_dict())

    def update_status(self, task_id: str | Path, status: str, current_step: str | None = None) -> TaskContext:
        context = self.load_context(task_id)
        context.status = normalize_context_status(status)
        context.updated_at = now_iso()
        if current_step is not None:
            context.current_step = current_step
        elif context.status in {"done", "failed", "cancelled"}:
            context.current_step = None
        self.save_context(context)
        return context

    def update_current_step(self, task_id: str | Path, current_step: str | None) -> TaskContext:
        context = self.load_context(task_id)
        context.current_step = current_step
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def append_step(self, task_id: str | Path, step_info: dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        step = _step_payload(step_info)
        context.previous_steps.append(sanitize_for_storage(step))
        context.current_step = None if step["status"] in {"done", "failed", "skipped"} else step["step_name"]
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def write_execution_plan(self, task_id: str | Path, execution_plan: dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        context.execution_plan = sanitize_for_storage(execution_plan)
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def write_execution_result(self, task_id: str | Path, execution_result: dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        context.execution_result = sanitize_for_storage(execution_result)
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def append_adapter_result(self, task_id: str | Path, adapter_result: dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        context.adapter_results.append(sanitize_for_storage(adapter_result))
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def append_health_check(self, task_id: str | Path, health_check_result: dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        context.health_checks.append(sanitize_for_storage(health_check_result))
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def append_control_event(self, task_id: str | Path, control_event: dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        context.control_events.append(sanitize_for_storage(control_event))
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def append_error_event(self, task_id: str | Path, error_event: ErrorEvent | dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        payload = error_event.to_dict() if isinstance(error_event, ErrorEvent) else sanitize_for_storage(dict(error_event))
        context.error_events.append(payload)
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def append_retry_attempt(self, task_id: str | Path, retry_attempt: RetryAttempt | dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        payload = retry_attempt.to_dict() if isinstance(retry_attempt, RetryAttempt) else sanitize_for_storage(dict(retry_attempt))
        context.retry_attempts.append(payload)
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def update_retry_attempt(self, task_id: str | Path, retry_id: str, updates: dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        retry_id_text = str(retry_id or "").strip()
        sanitized_updates = sanitize_for_storage(dict(updates or {}))
        for item in context.retry_attempts:
            if isinstance(item, dict) and str(item.get("retry_id") or "") == retry_id_text:
                item.update(sanitized_updates)
                if item.get("status") in {"done", "failed", "skipped"} and not item.get("ended_at"):
                    item["ended_at"] = now_iso()
                break
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def append_failure_review(self, task_id: str | Path, failure_review: FailureReview | dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        payload = failure_review.to_dict() if isinstance(failure_review, FailureReview) else sanitize_for_storage(dict(failure_review))
        context.failure_reviews.append(payload)
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def update_failure_review(self, task_id: str | Path, review_id: str, updates: dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        review_id_text = str(review_id or "").strip()
        sanitized_updates = sanitize_for_storage(dict(updates or {}))
        for item in context.failure_reviews:
            if isinstance(item, dict) and str(item.get("review_id") or "") == review_id_text:
                item.update(sanitized_updates)
                item["updated_at"] = str(sanitized_updates.get("updated_at") or now_iso())
                break
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def write_waiting_review(self, task_id: str | Path, failure_review: FailureReview | dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        payload = failure_review.to_dict() if isinstance(failure_review, FailureReview) else sanitize_for_storage(dict(failure_review))
        payload["status"] = str(payload.get("status") or "waiting_review")
        if payload["status"] == "pending":
            payload["status"] = "waiting_review"
        payload["updated_at"] = now_iso()
        context.failure_reviews.append(payload)
        context.status = "waiting_review"
        context.error_reason = str(payload.get("reason") or payload.get("summary") or context.error_reason or "waiting failure review")
        context.error_detail = sanitize_for_storage(payload)
        context.current_step = None
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def write_classified_error(self, task_id: str | Path, error_event: ErrorEvent | dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        payload = error_event.to_dict() if isinstance(error_event, ErrorEvent) else sanitize_for_storage(dict(error_event))
        context.error_events.append(payload)
        context.error_reason = str(payload.get("message") or payload.get("error_type") or "classified error")
        context.error_detail = sanitize_for_storage(payload)
        affects_status = bool(payload.get("affects_task_status", True))
        severity = str(payload.get("severity") or "error")
        if affects_status and severity in {"error", "critical"}:
            context.status = "failed"
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def update_approval_status(
        self,
        task_id: str | Path,
        approval_status: str,
        step_id: str | None = None,
    ) -> TaskContext:
        context = self.load_context(task_id)
        status = str(approval_status or "").strip()
        if status not in {"not_required", "pending", "approved", "rejected"}:
            status = "not_required"
        if isinstance(context.execution_plan, dict):
            if step_id:
                steps = context.execution_plan.get("steps") if isinstance(context.execution_plan.get("steps"), list) else []
                for step in steps:
                    if isinstance(step, dict) and str(step.get("step_id") or "") == str(step_id):
                        step["approval_status"] = status
            else:
                context.execution_plan["approval_status"] = status
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def write_error(
        self,
        task_id: str | Path,
        error_reason: str,
        error_detail: dict[str, Any] | None = None,
    ) -> TaskContext:
        context = self.load_context(task_id)
        context.status = "failed"
        context.error_reason = str(error_reason or "unknown error")
        context.error_detail = sanitize_for_storage(error_detail or {})
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def write_output_files(self, task_id: str | Path, output_files: list[str]) -> TaskContext:
        context = self.load_context(task_id)
        existing = list(context.output_files)
        for item in output_files:
            text = str(item or "").strip()
            if text and text not in existing:
                existing.append(text)
        context.output_files = existing
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def ensure_context_for_legacy_task(
        self,
        legacy_task: dict[str, Any],
        *,
        source: str | None = None,
        task_path: str | Path | None = None,
        task_dir: str | Path | None = None,
        output_dir: str | Path | None = None,
        dry_run: bool | None = None,
    ) -> TaskContext:
        resolved_dir = self._legacy_task_dir(legacy_task, task_path=task_path, task_dir=task_dir, output_dir=output_dir)
        request = StandardTaskRequest.from_legacy_task(
            legacy_task,
            source=source,
            task_path=task_path,
            task_dir=resolved_dir,
            output_dir=output_dir or legacy_task.get("output_dir"),
            dry_run=dry_run,
        )
        request.metadata.setdefault("context_dir", str(resolved_dir))
        context = self.create_context(request)
        self.write_task_request(request, resolved_dir)
        return context

    def safe_ensure_context_for_legacy_task(self, *args: Any, **kwargs: Any) -> TaskContext | None:
        try:
            return self.ensure_context_for_legacy_task(*args, **kwargs)
        except Exception as exc:
            _warn(f"failed to ensure task context: {exc}")
            return None

    def _task_dir_from_request(self, request: StandardTaskRequest) -> Path:
        metadata = request.metadata if isinstance(request.metadata, dict) else {}
        for key in ("context_dir", "task_dir", "output_dir"):
            value = str(metadata.get(key) or "").strip()
            if value and value != "auto":
                return _as_path(value, self.project_root)
        return self.project_root / "tasks" / request.task_id

    def _task_dir_from_context(self, context: TaskContext) -> Path:
        metadata = context.metadata if isinstance(context.metadata, dict) else {}
        for key in ("context_dir", "task_dir", "output_dir"):
            value = str(metadata.get(key) or "").strip()
            if value and value != "auto":
                return _as_path(value, self.project_root)
        found = self._find_context_path_by_task_id(context.task_id)
        if found is not None:
            return found.parent
        return self.project_root / "tasks" / context.task_id

    def _legacy_task_dir(
        self,
        legacy_task: dict[str, Any],
        *,
        task_path: str | Path | None = None,
        task_dir: str | Path | None = None,
        output_dir: str | Path | None = None,
    ) -> Path:
        if task_dir is not None:
            return _as_path(task_dir, self.project_root)
        if output_dir is not None and str(output_dir).strip() and str(output_dir).strip() != "auto":
            return _as_path(output_dir, self.project_root)
        for key in ("task_dir", "output_dir"):
            value = str(legacy_task.get(key) or "").strip()
            if value and value != "auto":
                return _as_path(value, self.project_root)
        if task_path is not None:
            path = _as_path(task_path, self.project_root)
            if path.name in {"task.json", "workflow_task.json"}:
                return path.parent
        task_id = str(legacy_task.get("task_id") or legacy_task.get("workflow_id") or "").strip()
        if task_id and task_id != "auto":
            return self.project_root / "outputs" / "hermes_runs" / task_id
        return self.project_root / "outputs" / "hermes_runs" / "unknown"

    def _resolve_context_path(self, task_id_or_dir: str | Path) -> Path:
        text = str(task_id_or_dir)
        path = _as_path(task_id_or_dir, self.project_root)
        if path.name == "context.json":
            return path
        if path.exists():
            if path.is_dir():
                return path / "context.json"
            if path.is_file():
                payload = _load_json(path)
                context_dir = self._legacy_task_dir(payload, task_path=path)
                return context_dir / "context.json"
        if any(sep in text for sep in ("/", "\\")):
            return path / "context.json"
        found = self._find_context_path_by_task_id(text)
        if found is not None:
            return found
        legacy = self._find_legacy_task_by_task_id(text)
        if legacy is not None:
            return self._legacy_task_dir(legacy["payload"], task_path=legacy["task_path"]) / "context.json"
        return self.project_root / "tasks" / text / "context.json"

    def _find_context_path_by_task_id(self, task_id: str) -> Path | None:
        candidates = [
            self.project_root / "tasks" / task_id / "context.json",
            self.project_root / "output" / "hermes" / task_id / "context.json",
            self.project_root / "outputs" / "hermes_runs" / task_id / "context.json",
            self.project_root / "hermes_workspace" / "outputs" / task_id / "context.json",
            self.project_root / "workspace" / "tasks" / task_id / "context.json",
            self.project_root / "hermes_workspace" / "workflows" / task_id / "context.json",
        ]
        existing = [path for path in candidates if path.is_file()]
        if existing:
            existing.sort(key=lambda item: item.stat().st_mtime, reverse=True)
            return existing[0]
        return None

    def _find_legacy_task_by_task_id(self, task_id: str) -> dict[str, Any] | None:
        direct_files = [
            self.project_root / "tasks" / task_id / "task.json",
            self.project_root / "workspace" / "tasks" / task_id / "workflow_task.json",
            self.project_root / "hermes_workspace" / "workflows" / task_id / "workflow_task.json",
        ]
        workspace = self.project_root / "hermes_workspace"
        for location in ("inbox", "running", "done", "failed"):
            direct_files.append(workspace / location / f"{task_id}.json")
        for path in direct_files:
            if path.is_file():
                payload = _load_json(path)
                return {"payload": payload, "task_path": path}
        return None

    def _legacy_task_for_context_path(self, context_path: Path) -> dict[str, Any] | None:
        for name in ("task.json", "workflow_task.json", "task.normalized.json", "task.raw.json"):
            path = context_path.parent / name
            if path.is_file():
                return {"payload": _load_json(path), "task_path": path}
        return None


def safe_context_call(label: str, callback: Any, *args: Any, **kwargs: Any) -> Any:
    try:
        return callback(*args, **kwargs)
    except Exception as exc:
        _warn(f"{label} failed: {exc}")
        return None
