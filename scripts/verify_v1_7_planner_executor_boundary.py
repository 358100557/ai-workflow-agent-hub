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
from hermes.schemas.execution_plan import load_execution_plan
from hermes.schemas.task_request import StandardTaskRequest, now_iso


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def trace_contains(trace_id: str, step_name: str) -> bool:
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
        if payload.get("trace_id") == trace_id and payload.get("step_name") == step_name:
            return True
    return False


def build_request(task_id: str, task_type: str, task_dir: Path) -> StandardTaskRequest:
    return StandardTaskRequest(
        task_id=task_id,
        source="cli",
        raw_input=f"V1.7 planner executor boundary verification: {task_type}",
        task_type=task_type,
        preferred_provider="mock",
        created_at=now_iso(),
        metadata={"context_dir": str(task_dir), "output_dir": str(task_dir), "provider": "mock"},
        files=[],
        dry_run=True,
    )


def verify_image_plan() -> None:
    store = TaskContextStore(WORKSPACE_ROOT)
    task_id = StandardTaskRequest.generate_task_id("verify_v17")
    task_dir = WORKSPACE_ROOT / "workspace" / "tasks" / task_id
    task_dir.mkdir(parents=True, exist_ok=True)
    request = build_request(task_id, "image_generation", task_dir)
    write_json(task_dir / "task.json", {"task_id": task_id, "task_type": "image_generation", "prompt": request.raw_input, "output_dir": str(task_dir)})
    store.write_task_request(request, task_dir)
    context = store.create_context(request)

    planner = HermesPlanner(store=store)
    with (
        patch("hermes.executors.image_generation_executor.run", side_effect=AssertionError("planner called image executor")),
        patch("hermes.executors.dry_run_executor.run", side_effect=AssertionError("planner called dry-run executor")),
    ):
        plan = planner.create_plan(request, context, task_dir=task_dir)

    plan_path = task_dir / "execution_plan.json"
    require(plan_path.is_file(), "execution_plan.json missing")
    loaded_plan = load_execution_plan(plan_path)
    require(bool(loaded_plan.plan_id), "plan_id missing")
    require(loaded_plan.task_id == task_id, "plan task_id mismatch")
    require(len(loaded_plan.steps) >= 1, "plan steps missing")
    context_after_plan = store.load_context(task_dir)
    require(isinstance(context_after_plan.execution_plan, dict), "context.execution_plan missing")

    result = PlanExecutor(store=store).execute_plan(loaded_plan, context_after_plan, task_dir=task_dir, dry_run=True)
    require(result["status"] in {"done", "partial"}, f"unexpected execution status: {result['status']}")
    context_after_run = store.load_context(task_dir)
    require(context_after_run.status in {"done", "partial"}, f"unexpected context status: {context_after_run.status}")
    require(len(context_after_run.previous_steps) >= 1, "previous_steps missing")
    require(isinstance(context_after_run.execution_result, dict), "context.execution_result missing")
    require(trace_contains(context.trace_id, "planner_started"), "planner_started trace missing")
    require(trace_contains(context.trace_id, "planner_created_execution_plan"), "planner_created_execution_plan trace missing")
    require(trace_contains(context.trace_id, "executor_step_done"), "executor_step_done trace missing")


def verify_unknown_plan() -> None:
    store = TaskContextStore(WORKSPACE_ROOT)
    task_id = StandardTaskRequest.generate_task_id("verify_v17_unknown")
    task_dir = WORKSPACE_ROOT / "workspace" / "tasks" / task_id
    task_dir.mkdir(parents=True, exist_ok=True)
    request = build_request(task_id, "unknown", task_dir)
    write_json(task_dir / "task.json", {"task_id": task_id, "task_type": "unknown", "prompt": request.raw_input, "output_dir": str(task_dir)})
    store.write_task_request(request, task_dir)
    context = store.create_context(request)

    plan = HermesPlanner(store=store).create_plan(request, context, task_dir=task_dir)
    require(plan.steps[0].step_type == "unknown", "unknown task did not create unknown step")
    require(plan.steps[0].expected_output.get("type") == "manual_review", "unknown task did not create manual_review output")

    result = PlanExecutor(store=store).execute_plan(plan, context, task_dir=task_dir, dry_run=True)
    context_after_run = store.load_context(task_dir)
    require(result["status"] in {"partial", "done"}, "unknown execution crashed or failed")
    require(context_after_run.status in {"partial", "done"}, "unknown context has abnormal status")


def main() -> int:
    verify_image_plan()
    verify_unknown_plan()
    print("[PASS] Planner generated execution_plan.json without calling adapters")
    print("[PASS] context.execution_plan written")
    print("[PASS] PlanExecutor dry-run executed plan and wrote execution_result")
    print("[PASS] previous_steps and trace include planner/executor stages")
    print("[PASS] unknown task_type creates manual_review step and does not crash")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

