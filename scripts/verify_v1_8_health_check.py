from __future__ import annotations

import json
import sys
from pathlib import Path
from unittest.mock import patch


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from hermes.context.task_context_store import TaskContextStore
from hermes.executor.plan_executor import PlanExecutor
from hermes.planner.planner import HermesPlanner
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


def build_request(task_id: str, task_type: str, task_dir: Path, *, dry_run: bool = True) -> StandardTaskRequest:
    return StandardTaskRequest(
        task_id=task_id,
        source="cli",
        raw_input=f"V1.8 health check verification: {task_type}",
        task_type=task_type,
        preferred_provider="mock",
        created_at=now_iso(),
        metadata={"context_dir": str(task_dir), "output_dir": str(task_dir), "provider": "mock"},
        files=[],
        dry_run=dry_run,
    )


def create_context_and_plan(task_type: str, *, prefix: str, dry_run: bool = True) -> tuple[TaskContextStore, Path, StandardTaskRequest, ExecutionPlan]:
    store = TaskContextStore(WORKSPACE_ROOT)
    task_id = StandardTaskRequest.generate_task_id(prefix)
    task_dir = WORKSPACE_ROOT / "workspace" / "tasks" / task_id
    task_dir.mkdir(parents=True, exist_ok=True)
    request = build_request(task_id, task_type, task_dir, dry_run=dry_run)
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
    context = store.create_context(request)
    plan = HermesPlanner(store=store).create_plan(request, context, task_dir=task_dir)
    return store, task_dir, request, plan


def verify_dry_run_healthy_adapter() -> None:
    store, task_dir, _request, plan = create_context_and_plan("image_generation", prefix="verify_v18_healthy")
    loaded_plan = load_execution_plan(task_dir)
    result = PlanExecutor(store=store).execute_plan(loaded_plan, store.load_context(task_dir), task_dir=task_dir, dry_run=True)
    context = store.load_context(task_dir)
    require(context.health_checks, "context.health_checks missing")
    require(context.health_checks[-1]["status"] in {"healthy", "warning"}, f"unexpected health status: {context.health_checks[-1]}")
    require(context.status in {"done", "partial"}, f"unexpected context status: {context.status}")
    require(result["status"] in {"done", "partial"}, f"unexpected execution status: {result['status']}")
    require(trace_contains(plan.trace_id, "health_check_started"), "health_check_started trace missing")
    require(trace_contains(plan.trace_id, "health_check_done"), "health_check_done trace missing")


def missing_adapter_plan(store: TaskContextStore, task_dir: Path, dry_run: bool) -> ExecutionPlan:
    context = store.load_context(task_dir)
    plan = ExecutionPlan(
        task_id=context.task_id,
        trace_id=context.trace_id,
        source=context.source,
        task_type="image_generation",
        dry_run=dry_run,
        preferred_provider="mock",
        steps=[
            ExecutionStep(
                step_id="step_missing_adapter_001",
                step_name="missing_adapter_for_test",
                step_type="image_generation",
                adapter="missing_adapter_for_test",
                provider="mock",
                input={"raw_input": "missing adapter health check test", "metadata": {"output_dir": str(task_dir)}},
                expected_output={"type": "image_file"},
            )
        ],
        metadata={"test": "missing_adapter"},
    )
    save_execution_plan(plan, task_dir)
    store.write_execution_plan(task_dir, plan.to_dict())
    return plan


def verify_dry_run_missing_adapter() -> None:
    store, task_dir, _request, _plan = create_context_and_plan("image_generation", prefix="verify_v18_missing_dry")
    plan = missing_adapter_plan(store, task_dir, dry_run=True)
    result = PlanExecutor(store=store).execute_plan(plan, store.load_context(task_dir), task_dir=task_dir, dry_run=True)
    context = store.load_context(task_dir)
    latest = context.health_checks[-1]
    require(latest["status"] in {"warning", "failed"}, f"missing adapter health status unexpected: {latest}")
    require(context.status in {"done", "partial"}, f"dry-run missing adapter failed context: {context.status}")
    step_result = result["steps"][0]
    require(step_result.get("mock") is True, "dry-run missing adapter result is not marked mock")
    require(str(step_result.get("reason") or "").startswith("dry_run_health_check_"), "mock reason missing health-check marker")
    adapter_result = json.loads(Path(step_result["adapter_result_path"]).read_text(encoding="utf-8"))
    require(adapter_result.get("mock") is True, "adapter_result is not marked mock")
    require(adapter_result.get("health_check_status") in {"warning", "failed"}, "adapter_result missing health status")
    require(trace_contains(plan.trace_id, "health_check_done") or trace_contains(plan.trace_id, "health_check_failed"), "health trace missing")


def verify_real_run_missing_adapter() -> None:
    store, task_dir, _request, _plan = create_context_and_plan("image_generation", prefix="verify_v18_missing_real", dry_run=False)
    plan = missing_adapter_plan(store, task_dir, dry_run=False)
    with (
        patch("hermes.executors.image_generation_executor.run", side_effect=AssertionError("real adapter should not be called")),
        patch("hermes.executors.dry_run_executor.run", side_effect=AssertionError("dry-run executor should not be called")),
    ):
        result = PlanExecutor(store=store).execute_plan(plan, store.load_context(task_dir), task_dir=task_dir, dry_run=False)
    context = store.load_context(task_dir)
    loaded_plan = load_execution_plan(task_dir)
    require(result["status"] == "failed", f"real-run missing adapter did not fail: {result}")
    require(loaded_plan.steps[0].status == "failed", "step.status not failed")
    require(context.status == "failed", f"context.status not failed: {context.status}")
    require(bool(context.error_reason), "context.error_reason missing")
    require(context.health_checks[-1]["status"] == "failed", "health check status not failed")
    require(trace_contains(plan.trace_id, "health_check_failed"), "health_check_failed trace missing")
    require(trace_contains(plan.trace_id, "executor_step_failed"), "executor_step_failed trace missing")


def verify_unknown_manual_review() -> None:
    store, task_dir, _request, plan = create_context_and_plan("unknown", prefix="verify_v18_unknown")
    require(plan.steps[0].step_type == "unknown", "unknown planner step mismatch")
    result = PlanExecutor(store=store).execute_plan(plan, store.load_context(task_dir), task_dir=task_dir, dry_run=True)
    context = store.load_context(task_dir)
    require(context.health_checks, "unknown task health_checks missing")
    require(context.health_checks[-1]["status"] in {"skipped", "warning"}, f"unexpected unknown health status: {context.health_checks[-1]}")
    require(context.status in {"done", "partial"}, f"unknown dry-run crashed: {context.status}")
    require(result["status"] in {"done", "partial"}, f"unknown result status unexpected: {result['status']}")


def main() -> int:
    verify_dry_run_healthy_adapter()
    verify_dry_run_missing_adapter()
    verify_real_run_missing_adapter()
    verify_unknown_manual_review()
    print("[PASS] dry-run healthy adapter writes context.health_checks and trace")
    print("[PASS] dry-run missing adapter does not crash and writes mock health-check result")
    print("[PASS] real-run missing adapter fail_fast without calling adapters")
    print("[PASS] unknown/manual_review step records skipped/warning health check")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
