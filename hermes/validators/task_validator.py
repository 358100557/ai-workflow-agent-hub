from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from hermes.context.task_context_store import TaskContextStore
from hermes.schemas.execution_plan import STEP_STATUSES, load_execution_plan
from hermes.schemas.task_request import sanitize_for_storage


PROJECT_ROOT = Path(__file__).resolve().parents[2]
REFUSAL_MARKERS = ("i'm sorry", "as an ai", "i can't help")


def _resolve(path: str | Path, base: Path | None = None) -> Path:
    resolved = Path(path)
    if resolved.is_absolute():
        return resolved
    if base is not None:
        return base / resolved
    return PROJECT_ROOT / resolved


def _read_json(path: Path, errors: list[str]) -> dict[str, Any]:
    if not path.is_file():
        errors.append(f"missing file: {path}")
        return {}
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        errors.append(f"invalid json: {path}: {exc}")
        return {}
    if not isinstance(payload, dict):
        errors.append(f"json root is not object: {path}")
        return {}
    return payload


def _output_paths(result: dict[str, Any], output_files: list[str] | None) -> list[str]:
    files = [str(item) for item in (output_files or []) if str(item or "").strip()]
    outputs = result.get("outputs")
    if isinstance(outputs, list):
        for item in outputs:
            if isinstance(item, dict):
                value = item.get("path") or item.get("local_path") or item.get("saved_path")
            else:
                value = item
            if str(value or "").strip():
                files.append(str(value).strip())
    return sorted(dict.fromkeys(files))


def _contains_refusal(payload: dict[str, Any]) -> bool:
    text = json.dumps(payload, ensure_ascii=False).lower()
    return any(marker in text for marker in REFUSAL_MARKERS)


def validate_task_outputs(
    *,
    task_id: str,
    task_dir: str | Path | None = None,
    output_dir: str | Path | None = None,
    output_files: list[str] | None = None,
    require_adapter_result: bool = True,
    require_execution_plan: bool = False,
    write_context: bool = True,
    store: TaskContextStore | None = None,
) -> dict[str, Any]:
    errors: list[str] = []
    warnings: list[str] = []
    resolved_output_dir = _resolve(output_dir or task_dir or Path("outputs") / "hermes_runs" / task_id)
    result_path = resolved_output_dir / "result.json"
    adapter_path = resolved_output_dir / "adapter_result.json"
    execution_plan_path = resolved_output_dir / "execution_plan.json"
    context: dict[str, Any] = {}
    context_path = resolved_output_dir / "context.json"
    if context_path.is_file():
        context = _read_json(context_path, errors)

    if require_execution_plan or execution_plan_path.is_file():
        if not execution_plan_path.is_file():
            errors.append(f"missing file: {execution_plan_path}")
        else:
            try:
                plan = load_execution_plan(execution_plan_path)
                if not plan.steps:
                    errors.append(f"execution_plan has no steps: {execution_plan_path}")
                for step in plan.steps:
                    if step.status not in STEP_STATUSES:
                        errors.append(f"invalid step status: {step.step_id}={step.status}")
            except Exception as exc:
                errors.append(f"invalid execution_plan.json: {execution_plan_path}: {exc}")

    result = _read_json(result_path, errors)
    adapter_result: dict[str, Any] = {}
    if require_adapter_result:
        adapter_result = _read_json(adapter_path, errors)
    elif adapter_path.is_file():
        adapter_result = _read_json(adapter_path, errors)
    else:
        warnings.append(f"adapter_result.json not required for this task: {adapter_path}")

    for value in _output_paths(result, output_files):
        candidate = _resolve(value, resolved_output_dir)
        if not candidate.is_file():
            errors.append(f"missing output file: {candidate}")

    if result and _contains_refusal(result):
        errors.append("result.json contains refusal-like text")
    if adapter_result and _contains_refusal(adapter_result):
        errors.append("adapter_result.json contains refusal-like text")

    health_checks = context.get("health_checks") if context else None
    if health_checks is not None and not isinstance(health_checks, list):
        errors.append("context.health_checks must be a list")
    elif isinstance(health_checks, list):
        failed_checks = [item for item in health_checks if isinstance(item, dict) and item.get("status") == "failed"]
        context_status = str(context.get("status") or "").strip()
        dry_run_value = result.get("dry_run") if isinstance(result, dict) else None
        if dry_run_value is None and isinstance(context.get("execution_result"), dict):
            dry_run_value = context["execution_result"].get("dry_run")
        is_dry_run = bool(dry_run_value)
        result_is_mock = bool(result.get("mock")) if isinstance(result, dict) else False
        if failed_checks and not is_dry_run and context_status == "done":
            errors.append("real-run context has failed health checks but status is done")
        if failed_checks and is_dry_run and not result_is_mock:
            warnings.append("dry-run has failed health checks; result is not explicitly marked mock")

    error_events = context.get("error_events") if context else None
    if error_events is not None and not isinstance(error_events, list):
        errors.append("context.error_events must be a list")
    elif isinstance(error_events, list):
        context_status = str(context.get("status") or "").strip()
        if context_status == "failed" and not context.get("error_reason") and not error_events:
            errors.append("failed context must include error_reason or error_events")
        affecting_events = [item for item in error_events if isinstance(item, dict) and item.get("affects_task_status") is not False]
        notification_only = error_events and not affecting_events
        if context_status == "failed" and notification_only:
            errors.append("notification-only error_events must not mark main task failed")

    retry_attempts = context.get("retry_attempts") if context else None
    if retry_attempts is not None and not isinstance(retry_attempts, list):
        errors.append("context.retry_attempts must be a list")
    elif isinstance(retry_attempts, list):
        plan_steps = []
        if isinstance(context.get("execution_plan"), dict) and isinstance(context["execution_plan"].get("steps"), list):
            plan_steps = context["execution_plan"]["steps"]
        step_status_by_id = {
            str(step.get("step_id") or ""): str(step.get("status") or "")
            for step in plan_steps
            if isinstance(step, dict)
        }
        context_status = str(context.get("status") or "").strip()
        for attempt in retry_attempts:
            if not isinstance(attempt, dict):
                continue
            retry_status = str(attempt.get("status") or "")
            step_status = step_status_by_id.get(str(attempt.get("step_id") or ""))
            if retry_status == "done" and step_status and step_status != "done":
                warnings.append("retry_attempt status=done but related step is not done")
            if retry_status == "failed" and step_status and step_status not in {"failed", "skipped", "waiting_approval"} and context_status not in {"failed", "partial"}:
                errors.append("retry_attempt status=failed but related step/context does not reflect failure")

    payload = {
        "ok": not errors,
        "task_id": task_id,
        "result_json": str(result_path),
        "adapter_result_json": str(adapter_path),
        "execution_plan_json": str(execution_plan_path),
        "errors": errors,
        "warnings": warnings,
    }
    if errors and write_context:
        context_store = store or TaskContextStore()
        try:
            context_key: str | Path = task_dir if task_dir is not None else task_id
            context = context_store.load_context(context_key)
            context.status = "failed"
            context.error_reason = "; ".join(errors)
            context.error_detail = sanitize_for_storage(payload)
            context_store.save_context(context)
        except Exception as exc:
            warnings.append(f"failed to write validator error to context: {exc}")
            payload["warnings"] = warnings
    return payload
