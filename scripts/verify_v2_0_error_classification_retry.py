from __future__ import annotations

import json
import sys
from pathlib import Path
from unittest.mock import patch


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from hermes.context.task_context_store import TaskContextStore
from hermes.errors.error_classifier import ErrorClassifier
from hermes.errors.retry_policy import RetryPolicy
from hermes.executor.plan_executor import PlanExecutor
from hermes.schemas.execution_plan import ExecutionPlan, ExecutionStep, load_execution_plan, save_execution_plan
from hermes.schemas.task_request import StandardTaskRequest, now_iso


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def trace_contains(trace_id: str, step_name: str, status: str | None = None) -> bool:
    trace_path = WORKSPACE_ROOT / "logs" / "traces.jsonl"
    if not trace_path.is_file():
        return False
    for line in trace_path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        try:
            payload = json.loads(line)
        except json.JSONDecodeError:
            continue
        if payload.get("trace_id") != trace_id or payload.get("step_name") != step_name:
            continue
        if status is None or payload.get("status") == status:
            return True
    return False


def create_context(prefix: str, *, task_type: str = "image_generation", dry_run: bool = False) -> tuple[TaskContextStore, Path]:
    store = TaskContextStore(WORKSPACE_ROOT)
    task_id = StandardTaskRequest.generate_task_id(prefix)
    task_dir = WORKSPACE_ROOT / "workspace" / "tasks" / task_id
    task_dir.mkdir(parents=True, exist_ok=True)
    request = StandardTaskRequest(
        task_id=task_id,
        source="cli",
        raw_input=f"V2.0 retry verification {prefix}",
        task_type=task_type,
        preferred_provider="mock",
        created_at=now_iso(),
        metadata={"context_dir": str(task_dir), "output_dir": str(task_dir), "provider": "mock"},
        files=[],
        dry_run=dry_run,
    )
    write_json(
        task_dir / "task.json",
        {
            "task_id": task_id,
            "task_type": task_type,
            "prompt": request.raw_input,
            "run_mode": "dry_run" if dry_run else "real_run",
            "output_dir": str(task_dir),
            "metadata": {"provider": "mock"},
        },
    )
    store.write_task_request(request, task_dir)
    store.create_context(request)
    return store, task_dir


def image_step(**overrides: object) -> ExecutionStep:
    payload = {
        "step_id": "step_image_generation_001",
        "step_name": "image_generation",
        "step_type": "image_generation",
        "adapter": "image_generation",
        "provider": "mock",
        "input": {"raw_input": "image", "metadata": {}},
        "expected_output": {"type": "image_file"},
    }
    payload.update(overrides)
    return ExecutionStep(**payload)


def write_plan(store: TaskContextStore, task_dir: Path, steps: list[ExecutionStep], *, dry_run: bool = False) -> ExecutionPlan:
    context = store.load_context(task_dir)
    plan = ExecutionPlan(
        task_id=context.task_id,
        trace_id=context.trace_id,
        source=context.source,
        task_type=context.task_type,
        dry_run=dry_run,
        preferred_provider="mock",
        steps=steps,
        metadata={"test": "v2_0"},
    )
    save_execution_plan(plan, task_dir)
    store.write_execution_plan(task_dir, plan.to_dict())
    return plan


def verify_error_classifier() -> None:
    classifier = ErrorClassifier()
    adapter = classifier.classify_error_reason("adapter not registered", stage="adapter_execution")
    require(adapter.error_type == "adapter_not_found", f"unexpected adapter error: {adapter.error_type}")
    require(adapter.retryable is False, "adapter_not_found should not retry")
    require(adapter.suggested_action == "fail_fast", "adapter_not_found should fail_fast")

    timeout = classifier.classify_error_reason("request timed out", stage="provider_call")
    require(timeout.error_type == "provider_timeout", f"unexpected timeout error: {timeout.error_type}")
    require(timeout.retryable is True, "provider_timeout should retry")
    require(timeout.suggested_action == "retry_once", "provider_timeout should retry_once")

    missing = classifier.classify_error_reason("file not found", stage="file_io")
    require(missing.error_type == "input_file_missing", f"unexpected file error: {missing.error_type}")
    require(missing.retryable is False, "input_file_missing should not retry")

    notification = classifier.classify_error_reason("open.feishu.cn tenant token socket", stage="notification")
    require(notification.error_type in {"notification_failed", "feishu_network_error"}, f"unexpected notification error: {notification.error_type}")
    require(notification.affects_task_status is False, "notification error should not affect task status")
    require(notification.severity == "warning", "notification error should be warning")


def verify_retry_policy() -> None:
    classifier = ErrorClassifier()
    policy = RetryPolicy()
    store, task_dir = create_context("verify_v20_policy")
    context = store.load_context(task_dir)
    plan = write_plan(store, task_dir, [image_step()], dry_run=False)
    step = plan.steps[0]

    timeout = classifier.classify_error_reason("request timed out", context=context, plan=plan, step=step, stage="provider_call")
    require(policy.decide(timeout, step=step, context=context, plan=plan)["should_retry"] is True, "provider_timeout should retry")

    missing = classifier.classify_error_reason("file not found", context=context, plan=plan, step=step, stage="file_io")
    require(policy.decide(missing, step=step, context=context, plan=plan)["should_retry"] is False, "input_file_missing should not retry")

    adapter = classifier.classify_error_reason("adapter not registered", context=context, plan=plan, step=step, stage="adapter_execution")
    adapter_decision = policy.decide(adapter, step=step, context=context, plan=plan)
    require(adapter_decision["should_retry"] is False, "adapter_not_found should not retry")
    require(adapter_decision["policy"] in {"fail_fast", "no_retry"}, "adapter_not_found should fail fast or no_retry")

    notification = classifier.classify_error_reason("notification failed", context=context, plan=plan, step=step, stage="notification")
    notification_decision = policy.decide(notification, step=step, context=context, plan=plan)
    require(notification_decision["should_retry"] is False, "notification_failed should not retry task immediately")


def verify_executor_error_event() -> None:
    store, task_dir = create_context("verify_v20_error_event", dry_run=True)
    plan = write_plan(store, task_dir, [image_step()], dry_run=True)
    with patch.object(PlanExecutor, "_write_mock_step_result", side_effect=TimeoutError("request timed out")):
        result = PlanExecutor(store=store).execute_plan(plan, store.load_context(task_dir), task_dir=task_dir, dry_run=True)
    context = store.load_context(task_dir)
    require(context.error_events, "error_events missing after executor failure")
    require(context.error_events[-1]["error_type"] == "provider_timeout", f"unexpected error_type: {context.error_events[-1]}")
    require(result["status"] == "failed", f"executor failure should fail dry-run task: {result['status']}")
    require(trace_contains(plan.trace_id, "error_classified"), "error_classified trace missing")


def verify_retry_once_success() -> None:
    store, task_dir = create_context("verify_v20_retry_success", dry_run=False)
    plan = write_plan(store, task_dir, [image_step()], dry_run=False)
    calls = {"count": 0}

    def flaky_run(*_args, **_kwargs):
        calls["count"] += 1
        if calls["count"] == 1:
            raise TimeoutError("request timed out")
        return {"status": "success", "message": "retry succeeded", "outputs": []}

    with patch("hermes.executors.image_generation_executor.run", side_effect=flaky_run):
        result = PlanExecutor(store=store).execute_plan(plan, store.load_context(task_dir), task_dir=task_dir, dry_run=False)
    context = store.load_context(task_dir)
    loaded_plan = load_execution_plan(task_dir)
    require(calls["count"] == 2, f"expected one retry, got calls={calls['count']}")
    require(len(context.retry_attempts) == 1, f"retry_attempts mismatch: {context.retry_attempts}")
    require(context.retry_attempts[-1]["status"] == "done", "retry attempt should be done")
    require(loaded_plan.steps[0].status == "done", f"step should be done: {loaded_plan.steps[0].status}")
    require(context.status != "failed", f"context should not be failed: {context.status}")
    require(result["status"] == "done", f"result should be done: {result['status']}")
    require(trace_contains(plan.trace_id, "retry_started"), "retry_started trace missing")
    require(trace_contains(plan.trace_id, "retry_done"), "retry_done trace missing")


def verify_retry_once_from_failed_adapter_result() -> None:
    store, task_dir = create_context("verify_v20_retry_result", dry_run=False)
    plan = write_plan(store, task_dir, [image_step()], dry_run=False)
    calls = {"count": 0}

    def failed_then_success(*_args, **_kwargs):
        calls["count"] += 1
        if calls["count"] == 1:
            return {"status": "failed", "error": "request timed out", "outputs": []}
        return {"status": "success", "message": "retry result succeeded", "outputs": []}

    with patch("hermes.executors.image_generation_executor.run", side_effect=failed_then_success):
        result = PlanExecutor(store=store).execute_plan(plan, store.load_context(task_dir), task_dir=task_dir, dry_run=False)
    context = store.load_context(task_dir)
    loaded_plan = load_execution_plan(task_dir)
    require(calls["count"] == 2, f"failed adapter result should retry once, got calls={calls['count']}")
    require(context.error_events[-1]["error_type"] == "provider_timeout", f"unexpected adapter result error: {context.error_events[-1]}")
    require(context.retry_attempts[-1]["status"] == "done", "adapter result retry should be done")
    require(loaded_plan.steps[0].status == "done", f"step should be done after adapter-result retry: {loaded_plan.steps[0].status}")
    require(result["status"] == "done", f"result should be done after adapter-result retry: {result['status']}")


def verify_retry_once_failed() -> None:
    store, task_dir = create_context("verify_v20_retry_failed", dry_run=False)
    plan = write_plan(store, task_dir, [image_step()], dry_run=False)
    with patch("hermes.executors.image_generation_executor.run", side_effect=TimeoutError("request timed out")):
        result = PlanExecutor(store=store).execute_plan(plan, store.load_context(task_dir), task_dir=task_dir, dry_run=False)
    context = store.load_context(task_dir)
    loaded_plan = load_execution_plan(task_dir)
    require(len(context.retry_attempts) == 1, "retry_attempt missing")
    require(context.retry_attempts[-1]["status"] == "failed", "retry should be failed")
    require(len(context.error_events) >= 2, "retry failure should write second error_event")
    require(loaded_plan.steps[0].status == "failed", f"step should fail: {loaded_plan.steps[0].status}")
    require(context.status in {"failed", "partial"}, f"context should fail/partial: {context.status}")
    require(result["status"] in {"failed", "partial"}, f"result should fail/partial: {result['status']}")
    require(trace_contains(plan.trace_id, "retry_failed"), "retry_failed trace missing")


def verify_no_retry_for_non_retryable() -> None:
    store, task_dir = create_context("verify_v20_no_retry", dry_run=False)
    plan = write_plan(store, task_dir, [image_step()], dry_run=False)
    with patch("hermes.executors.image_generation_executor.run", side_effect=FileNotFoundError("file not found")):
        PlanExecutor(store=store).execute_plan(plan, store.load_context(task_dir), task_dir=task_dir, dry_run=False)
    context = store.load_context(task_dir)
    loaded_plan = load_execution_plan(task_dir)
    require(context.error_events, "non-retryable error_event missing")
    require(context.error_events[-1]["error_type"] == "input_file_missing", f"unexpected error: {context.error_events[-1]}")
    require(not context.retry_attempts, f"non-retryable error should not retry: {context.retry_attempts}")
    require(loaded_plan.steps[0].status == "failed", "non-retryable step should fail")
    require(context.error_events[-1]["suggested_action"] == "check_files", "input file missing should suggest check_files")


def verify_notification_error_does_not_fail_task() -> None:
    store, task_dir = create_context("verify_v20_notification", dry_run=True)
    context = store.load_context(task_dir)
    store.update_status(task_dir, "done", None)
    event = ErrorClassifier().classify_error_reason("open.feishu.cn tenant token socket", context=context, stage="notification")
    store.write_classified_error(task_dir, event)
    updated = store.load_context(task_dir)
    require(updated.error_events[-1]["affects_task_status"] is False, "notification should not affect task")
    require(updated.error_events[-1]["severity"] == "warning", "notification should be warning")
    require(updated.status == "done", f"notification changed task status: {updated.status}")


def verify_retry_does_not_bypass_human_control() -> None:
    store, task_dir = create_context("verify_v20_control_gate", dry_run=False)
    disabled = image_step(enabled=False, skip_reason="blocked_by_user_request", control_reason="step explicitly blocked by user")
    pending = image_step(
        step_id="step_image_generation_002",
        requires_approval=True,
        approval_status="pending",
        is_critical=True,
    )
    plan = write_plan(store, task_dir, [disabled, pending], dry_run=False)
    with patch("hermes.executors.image_generation_executor.run", side_effect=AssertionError("adapter should not be called")):
        result = PlanExecutor(store=store).execute_plan(plan, store.load_context(task_dir), task_dir=task_dir, dry_run=False)
    context = store.load_context(task_dir)
    loaded_plan = load_execution_plan(task_dir)
    require(loaded_plan.steps[0].status == "skipped", "disabled step should be skipped")
    require(loaded_plan.steps[1].status == "waiting_approval", "pending approval step should wait")
    require(not context.retry_attempts, "control-gated steps must not retry")
    require(result["status"] == "waiting_approval", f"unexpected control result: {result['status']}")


def main() -> int:
    verify_error_classifier()
    verify_retry_policy()
    verify_executor_error_event()
    verify_retry_once_success()
    verify_retry_once_from_failed_adapter_result()
    verify_retry_once_failed()
    verify_no_retry_for_non_retryable()
    verify_notification_error_does_not_fail_task()
    verify_retry_does_not_bypass_human_control()
    print("[PASS] ErrorClassifier base rules")
    print("[PASS] RetryPolicy retry_once/no_retry/fail_fast decisions")
    print("[PASS] Executor writes error_event and error_classified trace")
    print("[PASS] retry_once success records retry_attempt done")
    print("[PASS] failed adapter_result can retry_once and recover")
    print("[PASS] retry_once failure records retry_attempt failed and second error_event")
    print("[PASS] non-retryable errors do not retry")
    print("[PASS] notification_failed/feishu_network_error does not fail main task")
    print("[PASS] retry does not bypass disabled or pending approval steps")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
