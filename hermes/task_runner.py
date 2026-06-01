from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from hermes.context.task_context_store import TaskContextStore, safe_context_call
from hermes.executor.plan_executor import PlanExecutor
from hermes.executors import dry_run_executor, image_generation_executor
from hermes.observability.trace_writer import safe_write_trace_event
from hermes.planner.planner import HermesPlanner
from hermes.schemas.task_request import StandardTaskRequest
from hermes.task_loader import load_task, save_task, update_task_status
from hermes.validators.task_validator import validate_task_outputs
from integrations.feishu_bot.client import send_task_update


def _notify_task_update(
    *,
    notify: bool,
    task_id: str,
    status: str,
    message: str,
    extra: dict[str, Any],
) -> None:
    if not notify:
        return
    try:
        send_task_update(task_id=task_id, status=status, message=message, extra=extra)
    except Exception as exc:
        print(f"warning: 飞书通知发送失败，不影响任务执行: {exc}")


def _select_executor(task_type: str) -> Any:
    if task_type == "image_generation":
        return image_generation_executor
    return dry_run_executor


def _success_message(executor_name: str) -> str:
    if executor_name == "image_generation_executor":
        return "Hermes 已生成生图执行计划。"
    return "Hermes dry-run 执行完成。"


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


def run_task(
    task_json_path: str,
    notify: bool = True,
    real_run: bool = False,
    provider: str = "apimart",
) -> dict[str, Any]:
    task = load_task(task_json_path)
    task_id = str(task.get("task_id") or "").strip()
    task_type = str(task.get("task_type") or "image_generation").strip()
    output_dir = str(task.get("output_dir") or "").strip()
    task_dir = Path(task_json_path).parent
    context_store = TaskContextStore()

    if not task_id:
        raise ValueError("task.json missing task_id.")

    context = safe_context_call(
        "ensure legacy task context",
        context_store.ensure_context_for_legacy_task,
        task,
        source=str((task.get("metadata") or {}).get("source") or "cli") if isinstance(task.get("metadata"), dict) else "cli",
        task_path=task_json_path,
        task_dir=task_dir,
        output_dir=output_dir or task_dir,
        dry_run=not bool(real_run),
    )
    if context is not None:
        safe_context_call("update context status", context_store.update_status, task_dir, "running", "run_executor")
        safe_write_trace_event(
            trace_id=context.trace_id,
            task_id=context.task_id,
            stage="executor",
            step_name="execution_started",
            status="running",
            input_summary=task.get("raw_request") or task.get("user_request") or task.get("prompt") or "",
            output_summary=output_dir,
            metadata={"real_run": bool(real_run), "provider": provider},
        )

    _notify_task_update(
        notify=notify,
        task_id=task_id,
        status="running",
        message="Hermes 开始执行任务。",
        extra={
            "task_type": task_type,
            "task_json_path": task_json_path,
            "real_run": bool(real_run),
            "provider": provider,
            "mode": "real_run" if real_run else "dry_run",
        },
    )

    try:
        task_request = StandardTaskRequest.from_legacy_task(
            task,
            task_path=task_json_path,
            task_dir=task_dir,
            output_dir=output_dir or task_dir,
            dry_run=not bool(real_run),
        )
        plan = HermesPlanner(store=context_store).create_plan(
            task_request,
            context or context_store.load_context(task_dir),
            task_dir=task_dir,
        )
        executor = _select_executor(task_type)
        if context is not None:
            safe_write_trace_event(
                trace_id=context.trace_id,
                task_id=context.task_id,
                stage="adapter",
                step_name="adapter_called",
                status="running",
                input_summary=f"executor={executor.__name__.split('.')[-1]} provider={provider}",
                metadata={"real_run": bool(real_run)},
            )

        result = PlanExecutor(store=context_store).execute_plan(
            plan,
            context or context_store.load_context(task_dir),
            task_dir=task_dir,
            legacy_task=task,
            dry_run=not bool(real_run),
            provider=provider,
        )
        executor_name = str(result.get("executor") or "plan_executor")
        success_message = _success_message(executor_name)
        result_json_path = str(result.get("result_path") or Path(output_dir) / "result.json")

        output_files = _result_output_files({**result, "result_path": result_json_path})
        safe_context_call("write output files", context_store.write_output_files, task_dir, output_files)
        safe_context_call("write execution result", context_store.write_execution_result, task_dir, result)

        adapter_result_path = str(result.get("adapter_result_path") or "").strip()
        if adapter_result_path and Path(adapter_result_path).is_file():
            try:
                adapter_payload = json.loads(Path(adapter_result_path).read_text(encoding="utf-8"))
                safe_context_call("append adapter result", context_store.append_adapter_result, task_dir, adapter_payload)
            except Exception as exc:
                print(f"warning: failed to append adapter result to context: {exc}")

        validator_result = validate_task_outputs(
            task_id=task_id,
            task_dir=task_dir,
            output_dir=output_dir or task_dir,
            output_files=output_files,
            require_adapter_result=executor_name != "dry_run_executor",
            require_execution_plan=True,
            write_context=True,
            store=context_store,
        )
        context_status = "done" if validator_result.get("ok") else "failed"
        safe_context_call("update context status", context_store.update_status, task_dir, context_status, None)
        if context is not None:
            safe_write_trace_event(
                trace_id=context.trace_id,
                task_id=context.task_id,
                stage="adapter",
                step_name="adapter_finished",
                status=context_status,
                input_summary=f"executor={executor_name}",
                output_summary=result_json_path,
                error_reason="; ".join(validator_result.get("errors") or []),
                metadata={"validator": validator_result},
            )
            safe_write_trace_event(
                trace_id=context.trace_id,
                task_id=context.task_id,
                stage="executor",
                step_name="execution_done" if validator_result.get("ok") else "execution_failed",
                status=context_status,
                output_summary=result_json_path,
                error_reason="; ".join(validator_result.get("errors") or []),
                metadata={"real_run": bool(real_run), "provider": provider},
            )

        update_task_status(task, "success", success_message)
        save_task(task, task_json_path)
        success_extra = {
            "executor": executor_name,
            "real_run": bool(real_run),
            "provider": provider,
            "mode": result.get("mode", ""),
            "result_path": result_json_path,
            "output_dir": output_dir,
        }
        if result.get("execution_plan_path"):
            success_extra["execution_plan_path"] = result["execution_plan_path"]
        if result.get("skill_task_path"):
            success_extra["skill_task_path"] = result["skill_task_path"]
        if result.get("adapter_result_path"):
            success_extra["adapter_result_path"] = result["adapter_result_path"]
        _notify_task_update(
            notify=notify,
            task_id=task_id,
            status="success",
            message=success_message,
            extra=success_extra,
        )
        return result
    except Exception as error:
        safe_context_call(
            "write task context error",
            context_store.write_error,
            task_dir,
            str(error),
            {"error_type": error.__class__.__name__},
        )
        if context is not None:
            safe_write_trace_event(
                trace_id=context.trace_id,
                task_id=context.task_id,
                stage="executor",
                step_name="execution_failed",
                status="failed",
                input_summary=task.get("raw_request") or task.get("user_request") or task.get("prompt") or "",
                output_summary=output_dir,
                error_reason=str(error),
                metadata={"error_type": error.__class__.__name__},
            )
        update_task_status(task, "failed", "Hermes execution failed.")
        save_task(task, task_json_path)
        _notify_task_update(
            notify=notify,
            task_id=task_id,
            status="failed",
            message="Hermes 执行失败。",
            extra={"error": str(error)},
        )
        raise
