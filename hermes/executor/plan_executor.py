from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any

from hermes.control.execution_scope import create_control_event
from hermes.context.task_context_store import TaskContextStore, safe_context_call
from hermes.errors.error_classifier import ErrorClassifier
from hermes.errors.retry_policy import RetryPolicy
from hermes.executors import dry_run_executor, image_generation_executor
from hermes.failure_reviewer import FailureReviewer
from hermes.health.health_checker import HealthChecker
from hermes.observability.trace_writer import safe_write_trace_event
from hermes.schemas.error_event import ErrorEvent
from hermes.schemas.execution_plan import ExecutionPlan, ExecutionStep, save_execution_plan
from hermes.schemas.health_check import HealthCheckResult
from hermes.schemas.retry_attempt import RetryAttempt
from hermes.schemas.task_context import TaskContext
from hermes.schemas.task_request import now_iso, sanitize_for_storage


PROJECT_ROOT = Path(__file__).resolve().parents[2]


class PlanExecutor:
    def __init__(
        self,
        store: TaskContextStore | None = None,
        health_checker: HealthChecker | None = None,
        error_classifier: ErrorClassifier | None = None,
        retry_policy: RetryPolicy | None = None,
        failure_reviewer: FailureReviewer | None = None,
    ) -> None:
        self.store = store or TaskContextStore(PROJECT_ROOT)
        self.health_checker = health_checker or HealthChecker()
        self.error_classifier = error_classifier or ErrorClassifier()
        self.retry_policy = retry_policy or RetryPolicy()
        self.failure_reviewer = failure_reviewer or FailureReviewer()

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
        execution_plan.dry_run = effective_dry_run
        execution_plan.status = "executing"
        self.store.update_status(resolved_task_dir, "running", "execute_plan")
        self.store.write_execution_plan(resolved_task_dir, execution_plan.to_dict())
        save_execution_plan(execution_plan, resolved_task_dir)

        step_results: list[dict[str, Any]] = []
        health_results: list[dict[str, Any]] = []
        failed = False
        partial = False
        waiting_approval = False
        waiting_review = False
        for step in execution_plan.steps:
            started = time.perf_counter()
            gate = self._control_gate(execution_plan, step, resolved_task_dir, started_at=started)
            if gate is not None:
                result, should_stop = gate
                step_results.append(result)
                if result.get("status") == "skipped":
                    partial = True
                if result.get("status") == "waiting_approval":
                    waiting_approval = True
                save_execution_plan(execution_plan, resolved_task_dir)
                self.store.write_execution_plan(resolved_task_dir, execution_plan.to_dict())
                if should_stop:
                    break
                continue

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
                health_check = self._run_health_check(
                    execution_plan,
                    step,
                    task_context,
                    resolved_task_dir,
                    mode="dry_run" if effective_dry_run else "real_run",
                )
                health_results.append(health_check.to_dict())
                if not effective_dry_run and health_check.status == "failed":
                    failed = True
                    step.status = "failed"
                    reason = self._health_error_reason(health_check)
                    duration_ms = int((time.perf_counter() - started) * 1000)
                    error_event = self.error_classifier.classify_health_check_result(
                        health_check,
                        context=task_context,
                        plan=execution_plan,
                        step=step,
                    )
                    if error_event is not None:
                        self._record_error_event(error_event, resolved_task_dir)
                    result = {
                        "task_id": execution_plan.task_id,
                        "plan_id": execution_plan.plan_id,
                        "step_id": step.step_id,
                        "status": "failed",
                        "executor": "plan_executor",
                        "dry_run": False,
                        "mock": False,
                        "error_reason": reason,
                        "health_check_status": health_check.status,
                        "health_check_errors": list(health_check.errors),
                        "health_check_warnings": list(health_check.warnings),
                        "created_at": now_iso(),
                    }
                    step_results.append(result)
                    self.store.write_error(
                        resolved_task_dir,
                        reason,
                        {
                            "stage": "health_check",
                            "plan_id": execution_plan.plan_id,
                            "step_id": step.step_id,
                            "health_check": health_check.to_dict(),
                        },
                    )
                    safe_context_call(
                        "append failed health-check step",
                        self.store.append_step,
                        resolved_task_dir,
                        {
                            "step_name": step.step_name,
                            "status": "failed",
                            "input_summary": step.step_type,
                            "output_summary": "",
                            "error_reason": reason,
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
                        error_reason=reason,
                        metadata={"plan_id": execution_plan.plan_id, "step_id": step.step_id, "health_check_status": health_check.status},
                    )
                    break

                result = self._execute_step(
                    execution_plan,
                    step,
                    resolved_task_dir,
                    legacy_task=legacy_task,
                    dry_run=effective_dry_run,
                    provider=provider,
                    health_check=health_check,
                )
                adapter_error = self.error_classifier.classify_adapter_result(
                    result,
                    context=task_context,
                    plan=execution_plan,
                    step=step,
                )
                if adapter_error is not None:
                    self._record_error_event(adapter_error, resolved_task_dir)
                    if adapter_error.affects_task_status:
                        latest_context = self.store.load_context(resolved_task_dir)
                        decision = self.retry_policy.decide(adapter_error, step=step, context=latest_context, plan=execution_plan)
                        if bool(decision.get("should_retry")):
                            retry_result = self._retry_once(
                                execution_plan,
                                step,
                                task_context,
                                resolved_task_dir,
                                adapter_error,
                                decision,
                                legacy_task=legacy_task,
                                provider=provider,
                                effective_dry_run=effective_dry_run,
                                health_results=health_results,
                            )
                            if retry_result.get("done"):
                                result = retry_result["result"]
                                step_results.append(result)
                                duration_ms = int((time.perf_counter() - started) * 1000)
                                safe_context_call(
                                    "append retried adapter-result step",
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
                                    metadata={"plan_id": execution_plan.plan_id, "step_id": step.step_id, "retried": True},
                                )
                                continue
                            result = retry_result["result"]
                            review = self._record_step_failure_review(
                                execution_plan,
                                step,
                                resolved_task_dir,
                                error=str(result.get("error_reason") or adapter_error.message),
                                error_type=str(result.get("error_type") or adapter_error.error_type),
                                metadata={
                                    "stage": "adapter_execution",
                                    "source": "adapter_result_retry_failed",
                                    "adapter_result": result,
                                    "error_event": adapter_error.to_dict(),
                                    "retry_decision": decision,
                                },
                            )
                            waiting_review = waiting_review or self._requires_waiting_review(review)
                            step_results.append(result)
                            self._write_failed_step(
                                execution_plan,
                                step,
                                resolved_task_dir,
                                str(result.get("error_reason") or adapter_error.message),
                                started,
                                error_type=str(result.get("error_type") or adapter_error.error_type),
                            )
                            failed = True
                            break
                        failed = True
                        step.status = "failed"
                        result["status"] = "failed"
                        result["error_reason"] = adapter_error.message
                        review = self._record_step_failure_review(
                            execution_plan,
                            step,
                            resolved_task_dir,
                            error=str(result.get("error") or result.get("error_reason") or adapter_error.message),
                            error_type=str(result.get("error_type") or adapter_error.error_type),
                            metadata={
                                "stage": "adapter_execution",
                                "source": "adapter_result",
                                "adapter_result": result,
                                "error_event": adapter_error.to_dict(),
                                "retry_decision": decision,
                            },
                        )
                        waiting_review = waiting_review or self._requires_waiting_review(review)
                        step_results.append(result)
                        safe_context_call(
                            "append failed adapter-result step",
                            self.store.append_step,
                            resolved_task_dir,
                            {
                                "step_name": step.step_name,
                                "status": "failed",
                                "input_summary": step.step_type,
                                "output_summary": "",
                                "error_reason": adapter_error.message,
                            },
                        )
                        safe_write_trace_event(
                            trace_id=execution_plan.trace_id,
                            task_id=execution_plan.task_id,
                            stage="executor",
                            step_name="executor_step_failed",
                            status="failed",
                            duration_ms=int((time.perf_counter() - started) * 1000),
                            input_summary=step.step_name,
                            error_reason=adapter_error.message,
                            metadata={"plan_id": execution_plan.plan_id, "step_id": step.step_id, "error_type": adapter_error.error_type},
                        )
                        break
                step_results.append(result)
                if result.get("status") == "partial" or step.status == "skipped":
                    partial = True
                if effective_dry_run and health_check.status in {"failed", "skipped"}:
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
                handled = self._handle_step_exception(
                    exc,
                    execution_plan,
                    step,
                    task_context,
                    resolved_task_dir,
                    legacy_task=legacy_task,
                    provider=provider,
                    effective_dry_run=effective_dry_run,
                    health_results=health_results,
                    started_at=started,
                )
                step_results.append(handled["result"])
                if handled.get("done"):
                    continue
                failed = bool(handled.get("failed", True))
                partial = partial or bool(handled.get("partial", False))
                waiting_review = waiting_review or bool(handled.get("waiting_review", False))
                break

        execution_plan.status = "waiting_review" if waiting_review else "failed" if failed else "waiting_approval" if waiting_approval else "done"
        final_status = "waiting_review" if waiting_review else "failed" if failed else "waiting_approval" if waiting_approval else "partial" if partial else "done"
        execution_result = {
            "task_id": execution_plan.task_id,
            "plan_id": execution_plan.plan_id,
            "trace_id": execution_plan.trace_id,
            "status": final_status,
            "dry_run": effective_dry_run,
            "steps": step_results,
            "health_checks": self._health_summary(health_results),
            "control": self._control_summary(execution_plan),
            "errors": self._error_summary(resolved_task_dir),
            "retries": self._retry_summary(resolved_task_dir),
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

    def _handle_step_exception(
        self,
        exc: Exception,
        plan: ExecutionPlan,
        step: ExecutionStep,
        context: TaskContext,
        task_dir: Path,
        *,
        legacy_task: dict[str, Any] | None,
        provider: str | None,
        effective_dry_run: bool,
        health_results: list[dict[str, Any]],
        started_at: float,
    ) -> dict[str, Any]:
        error_event = self.error_classifier.classify_exception(
            exc,
            context=context,
            plan=plan,
            step=step,
            stage="adapter_execution",
        )
        self._record_error_event(error_event, task_dir)
        latest_context = self.store.load_context(task_dir)
        decision = self.retry_policy.decide(error_event, step=step, context=latest_context, plan=plan)
        if bool(decision.get("should_retry")):
            retry_result = self._retry_once(
                plan,
                step,
                context,
                task_dir,
                error_event,
                decision,
                legacy_task=legacy_task,
                provider=provider,
                effective_dry_run=effective_dry_run,
                health_results=health_results,
            )
            if retry_result.get("done"):
                duration_ms = int((time.perf_counter() - started_at) * 1000)
                result = retry_result["result"]
                safe_context_call(
                    "append retried plan executor step",
                    self.store.append_step,
                    task_dir,
                    {
                        "step_name": step.step_name,
                        "status": "done" if step.status == "done" else step.status,
                        "input_summary": step.step_type,
                        "output_summary": str(result.get("message") or result.get("result_path") or ""),
                        "error_reason": result.get("error_reason"),
                    },
                )
                safe_write_trace_event(
                    trace_id=plan.trace_id,
                    task_id=plan.task_id,
                    stage="executor",
                    step_name="executor_step_done",
                    status=step.status,
                    duration_ms=duration_ms,
                    input_summary=step.step_name,
                    output_summary=str(result.get("result_path") or result.get("message") or ""),
                    metadata={"plan_id": plan.plan_id, "step_id": step.step_id, "retried": True},
                )
                return {"done": True, "failed": False, "result": result}
            result = retry_result["result"]
            review = self._record_step_failure_review(
                plan,
                step,
                task_dir,
                error=str(result.get("error_reason") or error_event.message),
                error_type=str(result.get("error_type") or error_event.error_type),
                metadata={
                    "stage": error_event.stage,
                    "source": "exception_retry_failed",
                    "error_event": error_event.to_dict(),
                    "retry_decision": decision,
                    "retry_result": result,
                },
            )
            self._write_failed_step(plan, step, task_dir, str(result.get("error_reason") or error_event.message), started_at, error_type=str(result.get("error_type") or error_event.error_type))
            return {"done": False, "failed": True, "waiting_review": self._requires_waiting_review(review), "result": result}

        step.status = "failed"
        reason = error_event.message or str(exc)
        if error_event.affects_task_status:
            safe_context_call(
                "write step exception error",
                self.store.write_error,
                task_dir,
                reason,
                {"stage": error_event.stage, "error_event": error_event.to_dict(), "retry_decision": decision},
            )
        review = self._record_step_failure_review(
            plan,
            step,
            task_dir,
            error=reason,
            error_type=error_event.error_type,
            metadata={
                "stage": error_event.stage,
                "source": "exception",
                "exception_type": exc.__class__.__name__,
                "error_event": error_event.to_dict(),
                "retry_decision": decision,
            },
        )
        self._write_failed_step(plan, step, task_dir, reason, started_at, error_type=error_event.error_type)
        return {
            "done": False,
            "failed": bool(error_event.affects_task_status),
            "partial": not bool(error_event.affects_task_status),
            "waiting_review": self._requires_waiting_review(review),
            "result": self._step_failure_result(plan, step, error_event, retry_decision=decision),
        }

    def _retry_once(
        self,
        plan: ExecutionPlan,
        step: ExecutionStep,
        context: TaskContext,
        task_dir: Path,
        error_event: ErrorEvent,
        decision: dict[str, Any],
        *,
        legacy_task: dict[str, Any] | None,
        provider: str | None,
        effective_dry_run: bool,
        health_results: list[dict[str, Any]],
    ) -> dict[str, Any]:
        if not self._retry_allowed_by_controls(plan, step):
            return {
                "done": False,
                "result": self._step_failure_result(plan, step, error_event, retry_decision={**decision, "reason": "retry blocked by human control gate"}),
            }

        retry_attempt = RetryAttempt(
            task_id=plan.task_id,
            trace_id=plan.trace_id,
            plan_id=plan.plan_id,
            step_id=step.step_id,
            error_id=error_event.error_id,
            attempt=1,
            policy="retry_once",
            status="started",
            error_type=error_event.error_type,
            metadata={"decision": decision},
        )
        retry_payload = retry_attempt.to_dict()
        safe_context_call("append retry attempt", self.store.append_retry_attempt, task_dir, retry_payload)
        safe_write_trace_event(
            trace_id=plan.trace_id,
            task_id=plan.task_id,
            stage="executor",
            step_name="retry_started",
            status="started",
            input_summary=step.step_name,
            output_summary=str(decision.get("reason") or ""),
            metadata={"plan_id": plan.plan_id, "step_id": step.step_id, "retry_id": retry_attempt.retry_id, "error_id": error_event.error_id},
        )

        try:
            health_check = self._run_health_check(
                plan,
                step,
                context,
                task_dir,
                mode="dry_run" if effective_dry_run else "real_run",
            )
            health_results.append(health_check.to_dict())
            if health_check.status == "failed":
                health_error = self.error_classifier.classify_health_check_result(health_check, context=context, plan=plan, step=step)
                if health_error is not None:
                    self._record_error_event(health_error, task_dir)
                reason = self._health_error_reason(health_check)
                step.status = "failed"
                safe_context_call(
                    "update retry attempt failed",
                    self.store.update_retry_attempt,
                    task_dir,
                    retry_attempt.retry_id,
                    {
                        "status": "failed",
                        "ended_at": now_iso(),
                        "result_summary": reason,
                        "error_type": "health_check_failed",
                    },
                )
                safe_write_trace_event(
                    trace_id=plan.trace_id,
                    task_id=plan.task_id,
                    stage="executor",
                    step_name="retry_failed",
                    status="failed",
                    input_summary=step.step_name,
                    error_reason=reason,
                    metadata={"plan_id": plan.plan_id, "step_id": step.step_id, "retry_id": retry_attempt.retry_id},
                )
                if health_error is not None and health_error.affects_task_status:
                    safe_context_call("write retry health-check error", self.store.write_error, task_dir, reason, {"error_event": health_error.to_dict()})
                return {"done": False, "result": self._step_failure_result(plan, step, health_error or error_event, retry_decision=decision)}

            step.status = "running"
            result = self._execute_step(
                plan,
                step,
                task_dir,
                legacy_task=legacy_task,
                dry_run=effective_dry_run,
                provider=provider,
                health_check=health_check,
            )
            safe_context_call(
                "update retry attempt done",
                self.store.update_retry_attempt,
                task_dir,
                retry_attempt.retry_id,
                {
                    "status": "done",
                    "ended_at": now_iso(),
                    "result_summary": str(result.get("message") or result.get("result_path") or "retry succeeded"),
                },
            )
            safe_write_trace_event(
                trace_id=plan.trace_id,
                task_id=plan.task_id,
                stage="executor",
                step_name="retry_done",
                status="done",
                input_summary=step.step_name,
                output_summary=str(result.get("result_path") or result.get("message") or ""),
                metadata={"plan_id": plan.plan_id, "step_id": step.step_id, "retry_id": retry_attempt.retry_id},
            )
            return {"done": True, "result": result}
        except Exception as retry_exc:
            retry_error = self.error_classifier.classify_exception(
                retry_exc,
                context=context,
                plan=plan,
                step=step,
                stage="adapter_execution",
            )
            self._record_error_event(retry_error, task_dir)
            step.status = "failed"
            safe_context_call(
                "update retry attempt failed",
                self.store.update_retry_attempt,
                task_dir,
                retry_attempt.retry_id,
                {
                    "status": "failed",
                    "ended_at": now_iso(),
                    "result_summary": retry_error.message,
                    "error_type": retry_error.error_type,
                },
            )
            safe_write_trace_event(
                trace_id=plan.trace_id,
                task_id=plan.task_id,
                stage="executor",
                step_name="retry_failed",
                status="failed",
                input_summary=step.step_name,
                error_reason=retry_error.message,
                metadata={"plan_id": plan.plan_id, "step_id": step.step_id, "retry_id": retry_attempt.retry_id, "error_type": retry_error.error_type},
            )
            if retry_error.affects_task_status:
                safe_context_call("write retry failure", self.store.write_error, task_dir, retry_error.message, {"error_event": retry_error.to_dict()})
            return {"done": False, "result": self._step_failure_result(plan, step, retry_error, retry_decision=decision)}

    def _retry_allowed_by_controls(self, plan: ExecutionPlan, step: ExecutionStep) -> bool:
        if not bool(step.enabled):
            return False
        approval_status = self._effective_approval_status(plan, step)
        if bool(step.requires_approval) and approval_status != "approved":
            return False
        if not bool(plan.auto_continue) and bool(step.is_critical) and approval_status != "approved":
            return False
        return True

    def _record_error_event(self, error_event: ErrorEvent, task_dir: Path) -> None:
        payload = error_event.to_dict()
        safe_context_call("write classified error", self.store.write_classified_error, task_dir, payload)
        safe_write_trace_event(
            trace_id=error_event.trace_id,
            task_id=error_event.task_id,
            stage="executor",
            step_name="error_classified",
            status=error_event.severity,
            input_summary=str(error_event.step_type or error_event.stage),
            output_summary=str(error_event.error_type),
            error_reason=error_event.message,
            metadata=payload,
        )

    def _record_step_failure_review(
        self,
        plan: ExecutionPlan,
        step: ExecutionStep,
        task_dir: Path,
        *,
        error: Any,
        error_type: str | None,
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        review_error_type = self._failure_review_error_type(error_type, error=error)
        review = self.failure_reviewer.review_failure(
            task_id=plan.task_id,
            trace_id=plan.trace_id,
            plan_id=plan.plan_id,
            step_id=step.step_id,
            error=error,
            error_type=review_error_type,
            metadata={
                "executor": "plan_executor",
                "step_name": step.step_name,
                "step_type": step.step_type,
                "adapter": step.adapter,
                "provider": step.provider,
                "raw_error_type": str(error_type or ""),
                **(metadata or {}),
            },
        )
        safe_context_call("append failure review", self.store.append_failure_review, task_dir, review)
        if self._requires_waiting_review(review):
            safe_context_call("write waiting review", self.store.write_waiting_review, task_dir, review)
        return review

    def _failure_review_error_type(self, error_type: str | None, *, error: Any = None) -> str:
        value = str(error_type or "").strip().lower()
        text = f"{value} {error}".lower()
        if value in {"provider_error", "api_error", "model_error", "validation_error", "schema_error", "user_cancelled", "cancelled", "timeout", "rate_limit", "network_error"}:
            return value
        if "cancel" in text:
            return "user_cancelled"
        if "timeout" in text or "timed out" in text:
            return "timeout"
        if "rate_limit" in text or "rate limit" in text or "too many requests" in text or "429" in text:
            return "rate_limit"
        if "network" in text or "socket" in text or "connection" in text:
            return "network_error"
        if "model" in value:
            return "model_error"
        if "api" in value:
            return "api_error"
        if "provider" in value or value == "adapter_execution_error":
            return "provider_error"
        if any(item in value for item in ("validation", "schema", "invalid", "missing_output", "input_file")):
            return "validation_error"
        return "unknown_error"

    def _requires_waiting_review(self, review: dict[str, Any] | None) -> bool:
        if not isinstance(review, dict):
            return False
        return review.get("status") == "waiting_review" or review.get("decision") == "need_human_review"

    def _write_failed_step(
        self,
        plan: ExecutionPlan,
        step: ExecutionStep,
        task_dir: Path,
        reason: str,
        started_at: float,
        *,
        error_type: str,
    ) -> None:
        safe_context_call(
            "append failed plan executor step",
            self.store.append_step,
            task_dir,
            {
                "step_name": step.step_name,
                "status": "failed",
                "input_summary": step.step_type,
                "output_summary": "",
                "error_reason": reason,
            },
        )
        safe_write_trace_event(
            trace_id=plan.trace_id,
            task_id=plan.task_id,
            stage="executor",
            step_name="executor_step_failed",
            status="failed",
            duration_ms=int((time.perf_counter() - started_at) * 1000),
            input_summary=step.step_name,
            error_reason=reason,
            metadata={"plan_id": plan.plan_id, "step_id": step.step_id, "error_type": error_type},
        )

    def _step_failure_result(
        self,
        plan: ExecutionPlan,
        step: ExecutionStep,
        error_event: ErrorEvent,
        *,
        retry_decision: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        return {
            "task_id": plan.task_id,
            "plan_id": plan.plan_id,
            "step_id": step.step_id,
            "status": "failed" if error_event.affects_task_status else "partial",
            "executor": "plan_executor",
            "dry_run": plan.dry_run,
            "mock": False,
            "error_id": error_event.error_id,
            "error_type": error_event.error_type,
            "error_reason": error_event.message,
            "retry_decision": sanitize_for_storage(retry_decision or {}),
            "created_at": now_iso(),
        }

    def _control_gate(
        self,
        plan: ExecutionPlan,
        step: ExecutionStep,
        task_dir: Path,
        *,
        started_at: float,
    ) -> tuple[dict[str, Any], bool] | None:
        if not bool(step.enabled):
            step.status = "skipped"
            reason = step.skip_reason or "disabled_by_control"
            result = self._control_step_result(plan, step, "skipped", reason)
            safe_context_call(
                "append skipped control step",
                self.store.append_step,
                task_dir,
                {
                    "step_id": step.step_id,
                    "step_name": step.step_name,
                    "step_type": step.step_type,
                    "status": "skipped",
                    "input_summary": step.step_type,
                    "output_summary": reason,
                    "skip_reason": reason,
                    "control_reason": step.control_reason,
                    "approval_status": step.approval_status,
                },
            )
            self._record_control_event(plan, step, task_dir, event_type="step_skipped", reason=reason)
            safe_write_trace_event(
                trace_id=plan.trace_id,
                task_id=plan.task_id,
                stage="executor",
                step_name="executor_step_skipped",
                status="skipped",
                duration_ms=int((time.perf_counter() - started_at) * 1000),
                input_summary=step.step_name,
                output_summary=reason,
                metadata={
                    "plan_id": plan.plan_id,
                    "step_id": step.step_id,
                    "step_type": step.step_type,
                    "skip_reason": reason,
                    "control_reason": step.control_reason,
                },
            )
            return result, False

        approval_status = self._effective_approval_status(plan, step)
        if approval_status == "rejected":
            step.status = "skipped"
            step.skip_reason = step.skip_reason or "approval_rejected"
            step.control_reason = step.control_reason or "approval rejected by user"
            result = self._control_step_result(plan, step, "skipped", step.skip_reason)
            safe_context_call(
                "append rejected approval step",
                self.store.append_step,
                task_dir,
                {
                    "step_id": step.step_id,
                    "step_name": step.step_name,
                    "step_type": step.step_type,
                    "status": "skipped",
                    "input_summary": step.step_type,
                    "output_summary": step.skip_reason,
                    "skip_reason": step.skip_reason,
                    "control_reason": step.control_reason,
                    "approval_status": approval_status,
                },
            )
            self._record_control_event(plan, step, task_dir, event_type="approval_rejected", reason=step.skip_reason)
            safe_write_trace_event(
                trace_id=plan.trace_id,
                task_id=plan.task_id,
                stage="executor",
                step_name="executor_step_skipped",
                status="skipped",
                duration_ms=int((time.perf_counter() - started_at) * 1000),
                input_summary=step.step_name,
                output_summary=step.skip_reason,
                metadata={"plan_id": plan.plan_id, "step_id": step.step_id, "approval_status": approval_status},
            )
            return result, False

        needs_approval = bool(step.requires_approval)
        if not bool(plan.auto_continue) and bool(step.is_critical) and approval_status != "approved":
            needs_approval = True
            step.requires_approval = True
        if needs_approval and approval_status != "approved":
            step.status = "waiting_approval"
            step.approval_status = "pending" if approval_status == "not_required" else approval_status
            step.control_reason = step.control_reason or "approval required before execution"
            result = self._control_step_result(plan, step, "waiting_approval", "approval_pending")
            safe_context_call("update waiting approval context", self.store.update_status, task_dir, "waiting_approval", step.step_name)
            safe_context_call(
                "append waiting approval step",
                self.store.append_step,
                task_dir,
                {
                    "step_id": step.step_id,
                    "step_name": step.step_name,
                    "step_type": step.step_type,
                    "status": "waiting_approval",
                    "input_summary": step.step_type,
                    "output_summary": "approval pending",
                    "control_reason": step.control_reason,
                    "approval_status": step.approval_status,
                },
            )
            self._record_control_event(plan, step, task_dir, event_type="approval_pending", reason="approval_pending")
            safe_write_trace_event(
                trace_id=plan.trace_id,
                task_id=plan.task_id,
                stage="executor",
                step_name="executor_step_waiting_approval",
                status="waiting_approval",
                duration_ms=int((time.perf_counter() - started_at) * 1000),
                input_summary=step.step_name,
                output_summary="approval pending",
                metadata={
                    "plan_id": plan.plan_id,
                    "step_id": step.step_id,
                    "step_type": step.step_type,
                    "auto_continue": plan.auto_continue,
                    "approval_status": step.approval_status,
                    "is_critical": step.is_critical,
                },
            )
            return result, True

        return None

    def _control_step_result(self, plan: ExecutionPlan, step: ExecutionStep, status: str, reason: str) -> dict[str, Any]:
        return {
            "task_id": plan.task_id,
            "plan_id": plan.plan_id,
            "step_id": step.step_id,
            "step_name": step.step_name,
            "step_type": step.step_type,
            "status": status,
            "executor": "plan_executor",
            "dry_run": plan.dry_run,
            "mock": False,
            "enabled": bool(step.enabled),
            "requires_approval": bool(step.requires_approval),
            "approval_status": step.approval_status,
            "skip_reason": step.skip_reason,
            "control_reason": step.control_reason,
            "reason": reason,
            "created_at": now_iso(),
        }

    def _effective_approval_status(self, plan: ExecutionPlan, step: ExecutionStep) -> str:
        step_status = str(step.approval_status or "not_required").strip()
        if step_status != "not_required":
            return step_status
        plan_status = str(plan.approval_status or "not_required").strip()
        return plan_status if plan_status in {"not_required", "pending", "approved", "rejected"} else "not_required"

    def _record_control_event(
        self,
        plan: ExecutionPlan,
        step: ExecutionStep,
        task_dir: Path,
        *,
        event_type: str,
        reason: str,
    ) -> None:
        event = create_control_event(plan, step, event_type=event_type, execution_scope=plan.execution_scope, reason=reason)
        safe_context_call("append executor control event", self.store.append_control_event, task_dir, event)
        safe_write_trace_event(
            trace_id=plan.trace_id,
            task_id=plan.task_id,
            stage="executor",
            step_name=str(event_type or "control_event"),
            status=str(reason or event_type),
            input_summary=step.step_name,
            output_summary=str(reason or ""),
            metadata={
                "plan_id": plan.plan_id,
                "step_id": step.step_id,
                "step_type": step.step_type,
                "execution_scope": plan.execution_scope,
            },
        )

    def _execute_step(
        self,
        plan: ExecutionPlan,
        step: ExecutionStep,
        task_dir: Path,
        *,
        legacy_task: dict[str, Any] | None,
        dry_run: bool,
        provider: str | None,
        health_check: HealthCheckResult | None = None,
    ) -> dict[str, Any]:
        if step.step_type == "unknown" or not step.adapter:
            step.status = "skipped"
            return self._write_mock_step_result(
                plan,
                step,
                task_dir,
                status="partial",
                message="Manual review required. No adapter executed.",
                health_check=health_check,
            )
        if dry_run:
            step.status = "done"
            return self._write_mock_step_result(
                plan,
                step,
                task_dir,
                status="success",
                message=f"Dry-run mock completed for {step.step_type}.",
                health_check=health_check,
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
                health_check=health_check,
            )
        if step.adapter == "self_media_placeholder":
            step.status = "done"
            return self._write_mock_step_result(
                plan,
                step,
                task_dir,
                status="success",
                message="Self-media placeholder package created in dry-run mode.",
                health_check=health_check,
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
        health_check: HealthCheckResult | None = None,
    ) -> dict[str, Any]:
        health_status = health_check.status if health_check is not None else "not_checked"
        mock_reason = "dry_run"
        if health_status in {"warning", "failed", "skipped"}:
            mock_reason = f"dry_run_health_check_{health_status}"
        adapter_result = {
            "task_id": plan.task_id,
            "plan_id": plan.plan_id,
            "step_id": step.step_id,
            "step_name": step.step_name,
            "adapter": step.adapter,
            "provider": step.provider,
            "status": status,
            "dry_run": True,
            "mock": True,
            "reason": mock_reason,
            "health_check_status": health_status,
            "health_check_warnings": list(health_check.warnings) if health_check is not None else [],
            "health_check_errors": list(health_check.errors) if health_check is not None else [],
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
            "mock": True,
            "reason": mock_reason,
            "health_check_status": health_status,
            "health_check_warnings": list(health_check.warnings) if health_check is not None else [],
            "health_check_errors": list(health_check.errors) if health_check is not None else [],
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

    def _run_health_check(
        self,
        plan: ExecutionPlan,
        step: ExecutionStep,
        context: TaskContext,
        task_dir: Path,
        *,
        mode: str,
    ) -> HealthCheckResult:
        safe_write_trace_event(
            trace_id=plan.trace_id,
            task_id=plan.task_id,
            stage="executor",
            step_name="health_check_started",
            status="running",
            input_summary=step.step_name,
            metadata={"plan_id": plan.plan_id, "step_id": step.step_id, "step_type": step.step_type},
        )
        try:
            health_check = self.health_checker.check_step(step, context, plan=plan, mode=mode)
        except Exception as exc:
            is_dry_run = mode != "real_run"
            health_check = HealthCheckResult(
                task_id=plan.task_id,
                trace_id=plan.trace_id,
                plan_id=plan.plan_id,
                step_id=step.step_id,
                step_type=step.step_type,
                adapter=step.adapter,
                provider=step.provider,
                mode="dry_run" if is_dry_run else "real_run",
                level="step",
                status="warning" if is_dry_run else "failed",
                can_execute=is_dry_run,
                warnings=[f"health checker exception ignored in dry-run: {exc}"] if is_dry_run else [],
                errors=[] if is_dry_run else [f"health checker exception: {exc}"],
                metadata={"error_type": exc.__class__.__name__},
            )
        safe_context_call("append health check", self.store.append_health_check, task_dir, health_check.to_dict())
        safe_write_trace_event(
            trace_id=plan.trace_id,
            task_id=plan.task_id,
            stage="executor",
            step_name="health_check_failed" if health_check.status == "failed" else "health_check_done",
            status=health_check.status,
            input_summary=step.step_name,
            output_summary=f"can_execute={health_check.can_execute}",
            error_reason=self._health_error_reason(health_check) if health_check.status == "failed" else None,
            metadata={
                "plan_id": plan.plan_id,
                "step_id": step.step_id,
                "adapter": step.adapter,
                "provider": step.provider,
                "warnings": list(health_check.warnings),
                "errors": list(health_check.errors),
            },
        )
        return health_check

    def _health_error_reason(self, health_check: HealthCheckResult) -> str:
        return "; ".join([*health_check.errors, *health_check.warnings]) or "health check failed"

    def _health_summary(self, health_results: list[dict[str, Any]]) -> dict[str, Any]:
        counts = {"healthy": 0, "warning": 0, "failed": 0, "skipped": 0}
        for item in health_results:
            status = str(item.get("status") or "")
            if status in counts:
                counts[status] += 1
        return {
            "total": len(health_results),
            **counts,
        }

    def _control_summary(self, plan: ExecutionPlan) -> dict[str, Any]:
        skipped = 0
        waiting = 0
        disabled = 0
        for step in plan.steps:
            if not bool(step.enabled):
                disabled += 1
            if step.status == "skipped":
                skipped += 1
            if step.status == "waiting_approval":
                waiting += 1
        return {
            "execution_scope": plan.execution_scope,
            "auto_continue": plan.auto_continue,
            "approval_status": plan.approval_status,
            "blocked_steps": list(plan.blocked_steps),
            "skipped_steps": skipped,
            "disabled_steps": disabled,
            "waiting_approval_steps": waiting,
        }

    def _error_summary(self, task_dir: Path) -> dict[str, Any]:
        try:
            context = self.store.load_context(task_dir)
        except Exception:
            return {"total": 0}
        events = context.error_events if isinstance(context.error_events, list) else []
        latest = events[-1] if events and isinstance(events[-1], dict) else {}
        return {
            "total": len(events),
            "latest_error_type": str(latest.get("error_type") or ""),
            "latest_severity": str(latest.get("severity") or ""),
            "latest_retryable": bool(latest.get("retryable", False)),
            "latest_suggested_action": str(latest.get("suggested_action") or ""),
        }

    def _retry_summary(self, task_dir: Path) -> dict[str, Any]:
        try:
            context = self.store.load_context(task_dir)
        except Exception:
            return {"total": 0}
        attempts = context.retry_attempts if isinstance(context.retry_attempts, list) else []
        latest = attempts[-1] if attempts and isinstance(attempts[-1], dict) else {}
        return {
            "total": len(attempts),
            "latest_status": str(latest.get("status") or ""),
            "latest_error_type": str(latest.get("error_type") or ""),
        }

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
