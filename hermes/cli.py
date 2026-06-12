from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

from hermes.context.task_context_store import TaskContextStore, safe_context_call
from hermes.errors.error_classifier import ErrorClassifier
from hermes.executor.plan_executor import PlanExecutor
from hermes.executors import dry_run_executor, image_generation_executor
from hermes.observability.trace_writer import safe_write_trace_event
from hermes.planner.planner import HermesPlanner, load_task_request_from_dir
from hermes.schemas.execution_plan import load_execution_plan
from hermes.schemas.task_request import StandardTaskRequest
from hermes.task_protocol import (
    load_task,
    normalize_task,
    save_normalized_task,
    validate_task,
)
from hermes.validators.task_validator import validate_task_outputs
from integrations.feishu_bot.client import send_task_update


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]


def _resolve_workspace_path(path: str | Path) -> Path:
    resolved = Path(path)
    if resolved.is_absolute():
        return resolved
    return WORKSPACE_ROOT / resolved


def _write_json(path: str | Path, payload: dict[str, Any]) -> str:
    resolved = _resolve_workspace_path(path)
    resolved.parent.mkdir(parents=True, exist_ok=True)
    resolved.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return str(resolved)


def _timestamp() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def _write_log(output_dir: Path, message: str) -> None:
    log_path = output_dir / "logs" / "run.log"
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with log_path.open("a", encoding="utf-8") as handle:
        handle.write(f"[{_timestamp()}] {message}\n")


def _write_error(output_dir: Path, task_id: str, stage: str, error: BaseException) -> str:
    payload = {
        "task_id": task_id,
        "stage": stage,
        "message": str(error),
        "detail": error.__class__.__name__,
        "timestamp": _timestamp(),
    }
    return _write_json(output_dir / "error.json", payload)


def _result_output_files(result: dict[str, Any]) -> list[str]:
    files: list[str] = []
    for key in ("result_path", "execution_plan_path", "skill_task_path", "adapter_result_path", "adapter_payload_path"):
        value = str(result.get(key) or "").strip()
        if value:
            files.append(value)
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


def _notify(
    task: dict[str, Any],
    status: str,
    message: str,
    extra: dict[str, Any] | None = None,
    notify_override: bool | None = None,
) -> None:
    should_notify = bool(task.get("notify_feishu", True)) if notify_override is None else bool(notify_override)
    if not should_notify:
        return
    try:
        send_task_update(
            task_id=str(task.get("task_id") or ""),
            status=status,
            message=message,
            extra=extra or {},
        )
    except Exception as exc:
        _record_notification_error(task, exc)
        print(f"warning: 飞书通知发送失败，不影响 Hermes V0.6 主流程: {exc}")


def _record_notification_error(task: dict[str, Any], exc: Exception) -> None:
    try:
        output_dir = str(task.get("output_dir") or "").strip()
        if not output_dir:
            return
        task_dir = _resolve_workspace_path(output_dir)
        store = TaskContextStore()
        context = store.load_context(task_dir)
        event = ErrorClassifier().classify_exception(exc, context=context, stage="notification")
        store.write_classified_error(task_dir, event)
        safe_write_trace_event(
            trace_id=context.trace_id,
            task_id=context.task_id,
            stage="notification",
            step_name="error_classified",
            status=event.severity,
            input_summary="feishu notification",
            output_summary=event.error_type,
            error_reason=event.message,
            metadata=event.to_dict(),
        )
    except Exception:
        return


def _as_reference_item(value: Any, role: str) -> dict[str, Any]:
    if isinstance(value, dict):
        item = dict(value)
        item.setdefault("role", role)
        item.setdefault("path", "")
        item.setdefault("filename", Path(str(item.get("path") or "")).name)
        return item
    path = str(value or "").strip()
    return {"filename": Path(path).name, "path": path, "role": role}


def _create_execution_plan(task: dict[str, Any]) -> dict[str, Any]:
    source_images = [_as_reference_item(item, "source") for item in task.get("source_images", [])]
    reference_images = [_as_reference_item(item, "reference") for item in task.get("reference_images", [])]
    assets = [_as_reference_item(item, "asset") for item in task.get("assets", [])]
    count = int((task.get("metadata") or {}).get("count") or task.get("count") or 1)
    aspect_ratio = str((task.get("metadata") or {}).get("aspect_ratio") or task.get("aspect_ratio") or "4:5")
    return {
        "plan_version": "hermes_v0.6_execution_plan",
        "task_id": task["task_id"],
        "task_type": task["task_type"],
        "user_request": task["user_request"],
        "prompt": task["user_request"],
        "negative_prompt": str((task.get("metadata") or {}).get("negative_prompt") or ""),
        "count": count,
        "aspect_ratio": aspect_ratio,
        "reference_dir": "",
        "reference_images": [*source_images, *reference_images],
        "inputs": {
            "source_images": source_images,
            "reference_images": reference_images,
            "assets": assets,
        },
        "output_dir": task["output_dir"],
        "run_mode": task["run_mode"],
        "steps": [
            {"name": "parse_user_request", "status": "planned"},
            {"name": "create_skill_task", "status": "planned"},
            {"name": "run_adapter", "status": "planned"},
        ],
    }


def _executor_task_from_protocol(task: dict[str, Any]) -> dict[str, Any]:
    plan = _create_execution_plan(task)
    return {
        "task_id": task["task_id"],
        "task_type": "image_generation"
        if task.get("task_type") in {"auto", "image_generation", "image_edit", "image_expand", "image_variation", "batch_image_generation"}
        else str(task.get("task_type") or "other"),
        "raw_request": task["user_request"],
        "user_request": task["user_request"],
        "final_prompt": task["user_request"],
        "count": plan["count"],
        "aspect_ratio": plan["aspect_ratio"],
        "reference_dir": "",
        "source_images": task.get("source_images", []),
        "reference_images": task.get("reference_images", []),
        "assets": task.get("assets", []),
        "output_dir": task["output_dir"],
        "task_dir": str(_resolve_workspace_path(task["output_dir"])),
        "metadata": {
            **(task.get("metadata") if isinstance(task.get("metadata"), dict) else {}),
            "protocol_version": task.get("version"),
            "original_task_type": task.get("task_type"),
        },
    }


def _select_executor(task_type: str):
    if task_type in {"auto", "image_generation", "image_edit", "image_expand", "image_variation", "batch_image_generation"}:
        return image_generation_executor
    return dry_run_executor


def _task_dir_path(task_dir: str | Path) -> Path:
    resolved = Path(task_dir)
    return resolved if resolved.is_absolute() else WORKSPACE_ROOT / resolved


def plan_task_dir(task_dir: str | Path) -> dict[str, Any]:
    resolved_task_dir = _task_dir_path(task_dir)
    store = TaskContextStore()
    task_request = load_task_request_from_dir(resolved_task_dir)
    context = store.load_context(resolved_task_dir)
    plan = HermesPlanner(store=store).create_plan(task_request, context, task_dir=resolved_task_dir)
    return {
        "task_id": plan.task_id,
        "plan_id": plan.plan_id,
        "trace_id": plan.trace_id,
        "status": plan.status,
        "steps": len(plan.steps),
        "execution_plan_path": str(resolved_task_dir / "execution_plan.json"),
        "context_path": str(resolved_task_dir / "context.json"),
        "control": _plan_control_summary(plan.to_dict()),
        "plan": plan.to_dict(),
    }


def run_plan_dir(task_dir: str | Path, dry_run: bool = True) -> dict[str, Any]:
    resolved_task_dir = _task_dir_path(task_dir)
    store = TaskContextStore()
    context = store.load_context(resolved_task_dir)
    plan = load_execution_plan(resolved_task_dir)
    result = PlanExecutor(store=store).execute_plan(
        plan,
        context,
        task_dir=resolved_task_dir,
        dry_run=dry_run,
        provider=plan.preferred_provider,
    )
    context_after_run = store.load_context(resolved_task_dir)
    return {
        "task_id": plan.task_id,
        "plan_id": plan.plan_id,
        "trace_id": plan.trace_id,
        "status": result.get("status"),
        "steps": len(plan.steps),
        "health_checks": _health_summary(context_after_run.to_dict().get("health_checks")),
        "control": _plan_control_summary(context_after_run.to_dict().get("execution_plan")),
        "errors": _error_summary(context_after_run.to_dict().get("error_events")),
        "retries": _retry_summary(context_after_run.to_dict().get("retry_attempts")),
        "execution_plan_path": str(resolved_task_dir / "execution_plan.json"),
        "context_path": str(resolved_task_dir / "context.json"),
        "traces_path": str(WORKSPACE_ROOT / "logs" / "traces.jsonl"),
        "result": result,
    }


def _print_plan_summary(result: dict[str, Any]) -> None:
    print(f"task_id: {result.get('task_id', '')}")
    print(f"plan_id: {result.get('plan_id', '')}")
    print(f"trace_id: {result.get('trace_id', '')}")
    print(f"steps: {result.get('steps', '')}")
    print(f"status: {result.get('status', '')}")
    health = result.get("health_checks") if isinstance(result.get("health_checks"), dict) else {}
    if health:
        print(
            "health_checks: "
            f"total={health.get('total', 0)} "
            f"healthy={health.get('healthy', 0)} "
            f"warning={health.get('warning', 0)} "
            f"failed={health.get('failed', 0)}"
        )
    control = result.get("control") if isinstance(result.get("control"), dict) else {}
    if control:
        print(f"execution_scope: {control.get('execution_scope', '')}")
        print(f"blocked_steps: {','.join(control.get('blocked_steps', []) if isinstance(control.get('blocked_steps'), list) else [])}")
        print(f"auto_continue: {control.get('auto_continue', False)}")
        print(f"approval_status: {control.get('approval_status', '')}")
        print(f"skipped_steps: {control.get('skipped_steps', 0)}")
        print(f"waiting_approval_steps: {control.get('waiting_approval_steps', 0)}")
    errors = result.get("errors") if isinstance(result.get("errors"), dict) else {}
    if errors:
        print(f"error_events: {errors.get('total', 0)}")
        print(f"latest_error_type: {errors.get('latest_error_type', '')}")
        print(f"latest_error_retryable: {errors.get('latest_retryable', False)}")
    retries = result.get("retries") if isinstance(result.get("retries"), dict) else {}
    if retries:
        print(f"retry_attempts: {retries.get('total', 0)}")
        print(f"latest_retry_status: {retries.get('latest_status', '')}")
    print(f"execution_plan_path: {result.get('execution_plan_path', '')}")
    print(f"context_path: {result.get('context_path', '')}")
    if result.get("traces_path"):
        print(f"traces_path: {result.get('traces_path', '')}")


def _health_summary(health_checks: Any) -> dict[str, int]:
    checks = health_checks if isinstance(health_checks, list) else []
    summary = {"total": len(checks), "healthy": 0, "warning": 0, "failed": 0, "skipped": 0}
    for item in checks:
        if not isinstance(item, dict):
            continue
        status = str(item.get("status") or "")
        if status in summary:
            summary[status] += 1
    return summary


def _plan_control_summary(plan: Any) -> dict[str, Any]:
    if not isinstance(plan, dict):
        return {}
    steps = plan.get("steps") if isinstance(plan.get("steps"), list) else []
    skipped = [step for step in steps if isinstance(step, dict) and str(step.get("status") or "") == "skipped"]
    waiting = [step for step in steps if isinstance(step, dict) and str(step.get("status") or "") == "waiting_approval"]
    disabled = [step for step in steps if isinstance(step, dict) and step.get("enabled") is False]
    return {
        "execution_scope": str(plan.get("execution_scope") or "task_default"),
        "blocked_steps": plan.get("blocked_steps") if isinstance(plan.get("blocked_steps"), list) else [],
        "auto_continue": bool(plan.get("auto_continue", False)),
        "approval_status": str(plan.get("approval_status") or "not_required"),
        "skipped_steps": len(skipped),
        "disabled_steps": len(disabled),
        "waiting_approval_steps": len(waiting),
    }


def _error_summary(error_events: Any) -> dict[str, Any]:
    events = error_events if isinstance(error_events, list) else []
    latest = events[-1] if events and isinstance(events[-1], dict) else {}
    return {
        "total": len(events),
        "latest_error_type": str(latest.get("error_type") or ""),
        "latest_severity": str(latest.get("severity") or ""),
        "latest_retryable": bool(latest.get("retryable", False)),
        "latest_suggested_action": str(latest.get("suggested_action") or ""),
    }


def _retry_summary(retry_attempts: Any) -> dict[str, Any]:
    attempts = retry_attempts if isinstance(retry_attempts, list) else []
    latest = attempts[-1] if attempts and isinstance(attempts[-1], dict) else {}
    return {
        "total": len(attempts),
        "latest_status": str(latest.get("status") or ""),
        "latest_error_type": str(latest.get("error_type") or ""),
    }


def run_task_file(task_path: str, notify_override: bool | None = None) -> dict[str, Any]:
    raw_task: dict[str, Any] = {}
    normalized: dict[str, Any] = {}
    output_dir = Path("outputs/hermes_runs/unknown")
    context_store = TaskContextStore()
    context = None
    stage = "load_task"
    try:
        raw_task = load_task(task_path)
        stage = "normalize_task"
        normalized = normalize_task(raw_task)
        output_dir = _resolve_workspace_path(normalized["output_dir"])
        output_dir.mkdir(parents=True, exist_ok=True)
        _write_log(output_dir, f"normalized task_id={normalized['task_id']}")
        _write_json(output_dir / "task.raw.json", raw_task)
        _write_json(output_dir / "task.json", normalized)
        normalized_path = save_normalized_task(normalized, output_dir)
        context = safe_context_call(
            "ensure run-task context",
            context_store.ensure_context_for_legacy_task,
            normalized,
            task_path=task_path,
            task_dir=output_dir,
            output_dir=output_dir,
            dry_run=normalized.get("run_mode") != "real_run",
        )
        if context is not None:
            safe_context_call("update context status", context_store.update_status, output_dir, "running", "validate_task")
            safe_write_trace_event(
                trace_id=context.trace_id,
                task_id=context.task_id,
                stage="executor",
                step_name="execution_started",
                status="running",
                input_summary=normalized.get("user_request", ""),
                output_summary=str(output_dir),
                metadata={"run_mode": normalized.get("run_mode"), "task_path": task_path},
            )

        stage = "validate_task"
        validation = validate_task(normalized)
        _write_json(output_dir / "validation.json", validation)
        if not validation["ok"]:
            raise ValueError("; ".join(validation["errors"]))

        stage = "create_execution_plan"
        task_request = StandardTaskRequest.from_legacy_task(
            normalized,
            task_path=task_path,
            task_dir=output_dir,
            output_dir=output_dir,
            dry_run=normalized.get("run_mode") != "real_run",
        )
        context = context or context_store.load_context(output_dir)
        execution_plan = HermesPlanner(store=context_store).create_plan(task_request, context, task_dir=output_dir)

        _notify(
            normalized,
            "created",
            "Hermes V0.6 已创建标准任务。",
            {
                "run_mode": normalized["run_mode"],
                "output_dir": normalized["output_dir"],
                "task_normalized_path": normalized_path,
            },
            notify_override=notify_override,
        )

        stage = "run_executor"
        real_run = normalized["run_mode"] == "real_run"
        provider = str((normalized.get("metadata") or {}).get("provider") or "apimart")
        executor_task = _executor_task_from_protocol(normalized)
        if context is not None:
            safe_context_call("update context status", context_store.update_status, output_dir, "running", "run_plan")
        result = PlanExecutor(store=context_store).execute_plan(
            execution_plan,
            context or context_store.load_context(output_dir),
            task_dir=output_dir,
            legacy_task=executor_task,
            dry_run=not real_run,
            provider=provider,
        )

        result_path = output_dir / "result.json"
        if str(result.get("result_path") or "") != str(result_path):
            _write_json(result_path, result)

        adapter_result_path = result.get("adapter_result_path")
        if adapter_result_path and Path(str(adapter_result_path)).exists():
            adapter_payload = json.loads(Path(str(adapter_result_path)).read_text(encoding="utf-8"))
            _write_json(output_dir / "adapter_payload.json", adapter_payload)
            safe_context_call("append adapter result", context_store.append_adapter_result, output_dir, adapter_payload)

        output_files = _result_output_files({**result, "result_path": str(result_path)})
        safe_context_call("write output files", context_store.write_output_files, output_dir, output_files)
        safe_context_call("write execution result", context_store.write_execution_result, output_dir, result)
        executor_name = str(result.get("executor") or "plan_executor")
        validator_result = validate_task_outputs(
            task_id=str(normalized["task_id"]),
            task_dir=output_dir,
            output_dir=output_dir,
            output_files=output_files,
            require_adapter_result=executor_name != "dry_run_executor",
            require_execution_plan=True,
            write_context=True,
            store=context_store,
        )
        final_context_status = "done" if validator_result.get("ok") else "failed"
        safe_context_call("update context status", context_store.update_status, output_dir, final_context_status, None)
        if context is not None:
            safe_write_trace_event(
                trace_id=context.trace_id,
                task_id=context.task_id,
                stage="adapter",
                step_name="adapter_finished",
                status=final_context_status,
                input_summary=f"executor={executor_name}",
                output_summary=str(result_path),
                error_reason="; ".join(validator_result.get("errors") or []),
                metadata={"validator": validator_result},
            )
            safe_write_trace_event(
                trace_id=context.trace_id,
                task_id=context.task_id,
                stage="executor",
                step_name="execution_done" if validator_result.get("ok") else "execution_failed",
                status=final_context_status,
                input_summary=normalized.get("user_request", ""),
                output_summary=str(result_path),
                error_reason="; ".join(validator_result.get("errors") or []),
                metadata={"run_mode": normalized["run_mode"]},
            )

        _notify(
            normalized,
            "success",
            "Hermes V0.6 任务执行完成。",
            {
                "run_mode": normalized["run_mode"],
                "result_path": str(result_path),
                "output_dir": normalized["output_dir"],
            },
            notify_override=notify_override,
        )

        return {
            "task_id": normalized["task_id"],
            "run_mode": normalized["run_mode"],
            "output_dir": str(output_dir),
            "result_path": str(result_path),
            "task_normalized_path": normalized_path,
            "result": result,
        }
    except Exception as exc:
        task_id = str(normalized.get("task_id") or raw_task.get("task_id") or "")
        try:
            _write_error(output_dir, task_id, stage, exc)
        except Exception:
            pass
        if normalized:
            context = context or safe_context_call(
                "ensure failed task context",
                context_store.ensure_context_for_legacy_task,
                normalized,
                task_path=task_path,
                task_dir=output_dir,
                output_dir=output_dir,
                dry_run=normalized.get("run_mode") != "real_run",
            )
            safe_context_call(
                "write task context error",
                context_store.write_error,
                output_dir,
                str(exc),
                {"stage": stage, "error_type": exc.__class__.__name__},
            )
            if context is not None:
                safe_write_trace_event(
                    trace_id=context.trace_id,
                    task_id=context.task_id,
                    stage="executor",
                    step_name="execution_failed",
                    status="failed",
                    input_summary=normalized.get("user_request", ""),
                    output_summary=str(output_dir),
                    error_reason=str(exc),
                    metadata={"stage": stage, "error_type": exc.__class__.__name__},
                )
        if normalized:
            _notify(
                normalized,
                "failed",
                "Hermes V0.6 任务执行失败。",
                {"stage": stage, "error": str(exc)},
                notify_override=notify_override,
            )
        setattr(exc, "hermes_stage", stage)
        raise


def run_task_command(task_path: str) -> int:
    try:
        from hermes.task_router import run_task

        result = run_task(task_path)
    except Exception as exc:
        stage = getattr(exc, "hermes_stage", "unknown")
        print(f"[Hermes V0.6 error] stage={stage}: {exc}")
        return 1
    else:
        print(f"task_id: {result.get('task_id') or result.get('workflow_id')}")
        print(f"run_mode: {result.get('run_mode') or result.get('mode')}")
        print(f"output_dir: {result.get('output_dir') or result.get('workflow_dir')}")
        print(f"result_path: {result.get('result_path') or result.get('workflow_result_path')}")
        return 0


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Hermes CLI")
    subparsers = parser.add_subparsers(dest="command")
    run_parser = subparsers.add_parser("run-task", help="Run a Hermes V0.6 task protocol file.")
    run_parser.add_argument("task_json_path")
    plan_parser = subparsers.add_parser("plan-task", help="Create execution_plan.json without executing adapters.")
    plan_parser.add_argument("--task-dir", required=True)
    run_plan_parser = subparsers.add_parser("run-plan", help="Execute an existing execution_plan.json.")
    run_plan_parser.add_argument("--task-dir", required=True)
    run_plan_parser.add_argument("--dry-run", action="store_true", default=True)
    run_plan_parser.add_argument("--real-run", action="store_true")
    feishu_parser = subparsers.add_parser("feishu-text", help="Create a waiting-approval Hermes task from Feishu text.")
    feishu_parser.add_argument("text")
    event_mock_parser = subparsers.add_parser("feishu-event-mock", help="Run a fake Feishu text event locally.")
    event_mock_parser.add_argument("text")
    return parser.parse_args()


def main() -> int:
    args = _parse_args()
    if args.command == "run-task":
        return run_task_command(args.task_json_path)
    if args.command == "plan-task":
        result = plan_task_dir(args.task_dir)
        _print_plan_summary(result)
        return 0
    if args.command == "run-plan":
        result = run_plan_dir(args.task_dir, dry_run=not bool(args.real_run))
        _print_plan_summary(result)
        return 0
    if args.command == "feishu-text":
        from hermes.feishu_handler import handle_feishu_text_message

        result = handle_feishu_text_message(args.text)
        if result["ok"]:
            print("Feishu text task created, waiting approval")
            print(f"task_file: {result['task_file']}")
            print("")
            print("Hermes waiting_approval")
            print(result["reply"])
            return 0
        print("Hermes Feishu task creation failed")
        print(result["reply"])
        return 1
    if args.command == "feishu-event-mock":
        from hermes.feishu_event_handler import handle_feishu_event

        event = {
            "schema": "2.0",
            "header": {"event_type": "im.message.receive_v1"},
            "event": {
                "sender": {"sender_id": {"open_id": "mock_open_id"}},
                "message": {
                    "message_id": "mock_message_id",
                    "chat_id": "mock_chat_id",
                    "message_type": "text",
                    "content": json.dumps({"text": args.text}, ensure_ascii=False),
                },
            },
        }
        result = handle_feishu_event(event)
        print(result.get("reply_text", ""))
        return 0 if result.get("ok") else 1
    print("用法: python -m hermes.cli run-task path\\to\\task.json")
    print("用法: python -m hermes.cli feishu-text \"生成一张图，16:9\"")
    print("用法: python -m hermes.cli feishu-event-mock \"生成一张图，dry-run\"")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
