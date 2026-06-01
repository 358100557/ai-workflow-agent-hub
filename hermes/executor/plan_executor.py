from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any

from hermes.context.task_context_store import TaskContextStore, safe_context_call
from hermes.executors import dry_run_executor, image_generation_executor
from hermes.observability.trace_writer import safe_write_trace_event
from hermes.schemas.execution_plan import ExecutionPlan, ExecutionStep, save_execution_plan
from hermes.schemas.task_context import TaskContext
from hermes.schemas.task_request import now_iso, sanitize_for_storage


PROJECT_ROOT = Path(__file__).resolve().parents[2]


class PlanExecutor:
    def __init__(self, store: TaskContextStore | None = None) -> None:
        self.store = store or TaskContextStore(PROJECT_ROOT)

    def execute_plan(
        self,
        plan: ExecutionPlan | dict[str, Any],
        context: TaskContext | dict[str, Any],
        *,
        task_dir: str | Path,
        legacy_task: dict[str, Any] | None = None,
        dry_run: bool | None = None,
        provider: str | None = None,
    ) -> dict[str, Any]:
        execution_plan = plan if isinstance(plan, ExecutionPlan) else ExecutionPlan(**plan)
        task_context = context if isinstance(context, TaskContext) else TaskContext(**context)
        resolved_task_dir = self._resolve_path(task_dir)
        effective_dry_run = execution_plan.dry_run if dry_run is None else bool(dry_run)
        execution_plan.status = "executing"
        self.store.update_status(resolved_task_dir, "running", "execute_plan")
        self.store.write_execution_plan(resolved_task_dir, execution_plan.to_dict())
        save_execution_plan(execution_plan, resolved_task_dir)

        step_results: list[dict[str, Any]] = []
        failed = False
        partial = False
        for step in execution_plan.steps:
            started = time.perf_counter()
            self.store.update_current_step(resolved_task_dir, step.step_name)
            step.status = "running"
            save_execution_plan(execution_plan, resolved_task_dir)
            safe_write_trace_event(
                trace_id=execution_plan.trace_id,
                task_id=execution_plan.task_id,
                stage="executor",
                step_name="executor_step_started",
                status="running",
                input_summary=step.step_name,
                metadata={"plan_id": execution_plan.plan_id, "step_id": step.step_id, "step_type": step.step_type},
            )
            try:
                result = self._execute_step(
                    execution_plan,
                    step,
                    resolved_task_dir,
                    legacy_task=legacy_task,
                    dry_run=effective_dry_run,
                    provider=provider,
                )
                step_results.append(result)
                if result.get("status") == "partial" or step.status == "skipped":
                    partial = True
                duration_ms = int((time.perf_counter() - started) * 1000)
                safe_context_call(
                    "append plan executor step",
                    self.store.append_step,
                    resolved_task_dir,
                    {
                        "step_name": step.step_name,
                        "status": "done" if step.status == "done" else step.status,
                        "input_summary": step.step_type,
                        "output_summary": str(result.get("message") or result.get("result_path") or ""),
                        "error_reason": result.get("error_reason"),
                    },
                )
                safe_write_trace_event(
                    trace_id=execution_plan.trace_id,
                    task_id=execution_plan.task_id,
                    stage="executor",
                    step_name="executor_step_done",
                    status=step.status,
                    duration_ms=duration_ms,
                    input_summary=step.step_name,
                    output_summary=str(result.get("result_path") or result.get("message") or ""),
                    metadata={"plan_id": execution_plan.plan_id, "step_id": step.step_id},
                )
            except Exception as exc:
                failed = True
                step.status = "failed"
                duration_ms = int((time.perf_counter() - started) * 1000)
                error_detail = {"step_id": step.step_id, "step_name": step.step_name, "error_type": exc.__class__.__name__}
                self.store.write_error(resolved_task_dir, str(exc), error_detail)
                safe_context_call(
                    "append failed plan executor step",
                    self.store.append_step,
                    resolved_task_dir,
                    {
                        "step_name": step.step_name,
                        "status": "failed",
                        "input_summary": step.step_type,
                        "output_summary": "",
                        "error_reason": str(exc),
                    },
                )
                safe_write_trace_event(
                    trace_id=execution_plan.trace_id,
                    task_id=execution_plan.task_id,
                    stage="executor",
                    step_name="executor_step_failed",
                    status="failed",
                    duration_ms=duration_ms,
                    input_summary=step.step_name,
                    error_reason=str(exc),
                    metadata={"plan_id": execution_plan.plan_id, "step_id": step.step_id, "error_type": exc.__class__.__name__},
                )
                break

        execution_plan.status = "failed" if failed else "done"
        final_status = "failed" if failed else "partial" if partial else "done"
        execution_result = {
            "task_id": execution_plan.task_id,
            "plan_id": execution_plan.plan_id,
            "trace_id": execution_plan.trace_id,
            "status": final_status,
            "dry_run": effective_dry_run,
            "steps": step_results,
            "created_at": now_iso(),
        }
        result_path = resolved_task_dir / "execution_result.json"
        result_path.write_text(json.dumps(sanitize_for_storage(execution_result), ensure_ascii=False, indent=2), encoding="utf-8")
        execution_result["execution_result_path"] = str(result_path)
        self.store.write_execution_result(resolved_task_dir, execution_result)
        self.store.write_output_files(resolved_task_dir, [str(result_path), *self._step_output_files(step_results)])
        self.store.update_status(resolved_task_dir, final_status, None)
        self.store.write_execution_plan(resolved_task_dir, execution_plan.to_dict())
        save_execution_plan(execution_plan, resolved_task_dir)
        return execution_result

    def _execute_step(
        self,
        plan: ExecutionPlan,
        step: ExecutionStep,
        task_dir: Path,
        *,
        legacy_task: dict[str, Any] | None,
        dry_run: bool,
        provider: str | None,
    ) -> dict[str, Any]:
        if step.step_type == "unknown" or not step.adapter:
            step.status = "skipped"
            return self._write_mock_step_result(
                plan,
                step,
                task_dir,
                status="partial",
                message="Manual review required. No adapter executed.",
            )
        if dry_run:
            step.status = "done"
            return self._write_mock_step_result(
                plan,
                step,
                task_dir,
                status="success",
                message=f"Dry-run mock completed for {step.step_type}.",
            )
        if step.step_type in {"image_generation", "batch_image"} or step.adapter in {"image_generation", "batch_image_tool"}:
            task = self._executor_task_from_step(plan, step, task_dir, legacy_task)
            result = image_generation_executor.run(task, real_run=True, provider=provider or step.provider or "apimart")
            step.status = "done"
            return result
        if step.step_type == "workflow_task" or step.adapter == "workflow_runner":
            step.status = "done"
            return self._write_mock_step_result(
                plan,
                step,
                task_dir,
                status="success",
                message="Workflow plan step accepted. Existing workflow runner remains the execution backend.",
            )
        if step.adapter == "self_media_placeholder":
            step.status = "done"
            return self._write_mock_step_result(
                plan,
                step,
                task_dir,
                status="success",
                message="Self-media placeholder package created in dry-run mode.",
            )
        task = self._executor_task_from_step(plan, step, task_dir, legacy_task)
        result = dry_run_executor.run(task, real_run=False, provider=provider or step.provider or "mock")
        step.status = "done"
        return result

    def _write_mock_step_result(
        self,
        plan: ExecutionPlan,
        step: ExecutionStep,
        task_dir: Path,
        *,
        status: str,
        message: str,
    ) -> dict[str, Any]:
        adapter_result = {
            "task_id": plan.task_id,
            "plan_id": plan.plan_id,
            "step_id": step.step_id,
            "step_name": step.step_name,
            "adapter": step.adapter,
            "provider": step.provider,
            "status": status,
            "dry_run": True,
            "message": message,
            "created_at": now_iso(),
        }
        output_dir = self._step_output_dir(step, task_dir)
        output_dir.mkdir(parents=True, exist_ok=True)
        adapter_path = output_dir / "adapter_result.json"
        adapter_path.write_text(json.dumps(sanitize_for_storage(adapter_result), ensure_ascii=False, indent=2), encoding="utf-8")
        result = {
            "task_id": plan.task_id,
            "plan_id": plan.plan_id,
            "step_id": step.step_id,
            "status": status,
            "executor": "plan_executor",
            "dry_run": True,
            "message": message,
            "outputs": [],
            "adapter_result_path": str(adapter_path),
            "created_at": now_iso(),
        }
        result_path = output_dir / "result.json"
        result_path.write_text(json.dumps(sanitize_for_storage(result), ensure_ascii=False, indent=2), encoding="utf-8")
        result["result_path"] = str(result_path)
        self.store.append_adapter_result(task_dir, adapter_result)
        return result

    def _step_output_dir(self, step: ExecutionStep, task_dir: Path) -> Path:
        metadata = step.input.get("metadata") if isinstance(step.input, dict) and isinstance(step.input.get("metadata"), dict) else {}
        value = str(metadata.get("output_dir") or "").strip()
        if value and value != "auto":
            path = Path(value)
            return path if path.is_absolute() else PROJECT_ROOT / path
        return task_dir

    def _executor_task_from_step(
        self,
        plan: ExecutionPlan,
        step: ExecutionStep,
        task_dir: Path,
        legacy_task: dict[str, Any] | None,
    ) -> dict[str, Any]:
        task = dict(legacy_task or {})
        step_input = step.input if isinstance(step.input, dict) else {}
        metadata = task.get("metadata") if isinstance(task.get("metadata"), dict) else {}
        metadata = dict(metadata)
        metadata.setdefault("standard_execution_plan_path", str(task_dir / "execution_plan.json"))
        metadata.setdefault("legacy_execution_plan_path", str(task_dir / "adapter_execution_plan.json"))
        task.update(
            {
                "task_id": str(task.get("task_id") or plan.task_id),
                "task_type": "image_generation" if step.step_type in {"image_generation", "batch_image"} else step.step_type,
                "raw_request": str(task.get("raw_request") or step_input.get("raw_input") or ""),
                "user_request": str(task.get("user_request") or step_input.get("raw_input") or ""),
                "final_prompt": str(task.get("final_prompt") or step_input.get("raw_input") or ""),
                "output_dir": str(task.get("output_dir") or task_dir),
                "task_dir": str(task.get("task_dir") or task_dir),
                "metadata": metadata,
            }
        )
        return task

    def _step_output_files(self, step_results: list[dict[str, Any]]) -> list[str]:
        files: list[str] = []
        for result in step_results:
            for key in ("result_path", "adapter_result_path", "execution_plan_path", "skill_task_path", "adapter_payload_path"):
                value = str(result.get(key) or "").strip()
                if value:
                    files.append(value)
        return sorted(dict.fromkeys(files))

    def _resolve_path(self, path: str | Path) -> Path:
        resolved = Path(path)
        return resolved if resolved.is_absolute() else PROJECT_ROOT / resolved
