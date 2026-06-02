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
from hermes.failure_reviewer import FailureReviewer
from hermes.schemas.execution_plan import ExecutionPlan, ExecutionStep, save_execution_plan
from hermes.schemas.task_context import TaskContext
from hermes.schemas.task_request import StandardTaskRequest, now_iso


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def create_context(prefix: str, *, dry_run: bool = True) -> tuple[TaskContextStore, Path]:
    store = TaskContextStore(WORKSPACE_ROOT)
    task_id = StandardTaskRequest.generate_task_id(prefix)
    task_dir = WORKSPACE_ROOT / "workspace" / "tasks" / task_id
    task_dir.mkdir(parents=True, exist_ok=True)
    request = StandardTaskRequest(
        task_id=task_id,
        source="cli",
        raw_input=f"V2.1 Phase 3 plan executor failure review verification {prefix}",
        task_type="image_generation",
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
            "task_type": "image_generation",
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


def write_plan(store: TaskContextStore, task_dir: Path, *, dry_run: bool = True) -> ExecutionPlan:
    context = store.load_context(task_dir)
    plan = ExecutionPlan(
        task_id=context.task_id,
        trace_id=context.trace_id,
        source=context.source,
        task_type=context.task_type,
        dry_run=dry_run,
        preferred_provider="mock",
        steps=[image_step()],
        metadata={"test": "v2_1_phase3"},
    )
    save_execution_plan(plan, task_dir)
    store.write_execution_plan(task_dir, plan.to_dict())
    return plan


def failed_adapter_result(plan: ExecutionPlan, error_type: str, error: str) -> dict:
    return {
        "task_id": plan.task_id,
        "plan_id": plan.plan_id,
        "step_id": plan.steps[0].step_id,
        "status": "failed",
        "executor": "plan_executor",
        "dry_run": True,
        "mock": True,
        "error_type": error_type,
        "error": error,
        "outputs": [],
        "created_at": now_iso(),
    }


def verify_provider_error_waiting_review() -> None:
    store, task_dir = create_context("verify_v21_phase3_provider")
    plan = write_plan(store, task_dir)
    with patch.object(PlanExecutor, "_execute_step", return_value=failed_adapter_result(plan, "provider_error", "provider failed")):
        result = PlanExecutor(store=store).execute_plan(plan, store.load_context(task_dir), task_dir=task_dir, dry_run=True)

    context = store.load_context(task_dir)
    require(result["status"] == "waiting_review", f"provider_error should wait for review: {result['status']}")
    require(context.status == "waiting_review", f"context should be waiting_review: {context.status}")
    require(len(context.failure_reviews) == 1, f"expected one failure_review: {context.failure_reviews}")
    review = context.failure_reviews[-1]
    require(review["decision"] == "need_human_review", f"provider_error decision mismatch: {review}")
    require(review["status"] == "waiting_review", f"provider_error review status mismatch: {review}")
    require(review["error_type"] == "provider_error", f"provider_error type mismatch: {review}")


def verify_timeout_records_without_retry_or_replan() -> None:
    store, task_dir = create_context("verify_v21_phase3_timeout")
    plan = write_plan(store, task_dir)
    with patch.object(PlanExecutor, "_execute_step", side_effect=TimeoutError("request timed out")):
        result = PlanExecutor(store=store).execute_plan(plan, store.load_context(task_dir), task_dir=task_dir, dry_run=True)

    context = store.load_context(task_dir)
    require(context.status != "waiting_review", f"timeout should not force waiting_review: {context.status}")
    require(len(context.failure_reviews) == 1, "timeout should write one failure_review")
    review = context.failure_reviews[-1]
    require(review["decision"] == "retryable", f"timeout decision mismatch: {review}")
    require(review["status"] == "created", f"timeout review status mismatch: {review}")
    require(review["error_type"] == "timeout", f"timeout error_type mismatch: {review}")
    require(context.retry_attempts == [], f"Phase 3 should not add retry attempts: {context.retry_attempts}")
    require(result["retries"]["total"] == 0, f"Phase 3 should not auto retry: {result['retries']}")
    require("replan_candidates" not in result, "Phase 3 should not generate replan_candidates")


def verify_user_cancelled_records_without_waiting_review() -> None:
    store, task_dir = create_context("verify_v21_phase3_cancel")
    plan = write_plan(store, task_dir)
    with patch.object(PlanExecutor, "_execute_step", return_value=failed_adapter_result(plan, "user_cancelled", "user cancelled task")):
        PlanExecutor(store=store).execute_plan(plan, store.load_context(task_dir), task_dir=task_dir, dry_run=True)

    context = store.load_context(task_dir)
    require(context.status != "waiting_review", f"user_cancelled should not wait for review: {context.status}")
    require(len(context.failure_reviews) == 1, "user_cancelled should write one failure_review")
    review = context.failure_reviews[-1]
    require(review["decision"] == "ignored", f"user_cancelled decision mismatch: {review}")
    require(review["status"] == "created", f"user_cancelled review status mismatch: {review}")


def verify_success_path_unchanged() -> None:
    store, task_dir = create_context("verify_v21_phase3_success")
    plan = write_plan(store, task_dir)
    result = PlanExecutor(store=store).execute_plan(plan, store.load_context(task_dir), task_dir=task_dir, dry_run=True)

    context = store.load_context(task_dir)
    require(context.failure_reviews == [], f"success path should not write failure_reviews: {context.failure_reviews}")
    require(context.status != "waiting_review", f"success path should not wait for review: {context.status}")
    require(result["status"] in {"done", "partial"}, f"success path status changed unexpectedly: {result['status']}")
    require(isinstance(context.execution_result, dict), "success path should still write execution_result")
    require(context.output_files, "success path should still write output_files")


def verify_multiple_failure_reviews_append() -> None:
    store, task_dir = create_context("verify_v21_phase3_append")
    context = store.load_context(task_dir)
    reviewer = FailureReviewer()
    first = reviewer.review_failure(
        task_id=context.task_id,
        trace_id=context.trace_id,
        plan_id="plan_append",
        step_id="step_one",
        error="first provider failure",
        error_type="provider_error",
    )
    second = reviewer.review_failure(
        task_id=context.task_id,
        trace_id=context.trace_id,
        plan_id="plan_append",
        step_id="step_two",
        error="second timeout",
        error_type="timeout",
    )

    updated = store.append_failure_review(task_dir, first)
    require(len(updated.failure_reviews) == 1, "first append should create one review")
    updated = store.append_failure_review(task_dir, second)
    require(len(updated.failure_reviews) == 2, "second append should add, not overwrite")
    require(updated.failure_reviews[0]["review_id"] == first["review_id"], "first review should be preserved")
    require(updated.failure_reviews[1]["review_id"] == second["review_id"], "second review should be appended")


def verify_write_waiting_review_boundary() -> None:
    store, task_dir = create_context("verify_v21_phase3_boundary")
    context = store.load_context(task_dir)
    review = FailureReviewer().review_failure(
        task_id=context.task_id,
        trace_id=context.trace_id,
        plan_id="plan_boundary",
        step_id="step_boundary",
        error="provider failure",
        error_type="provider_error",
    )
    context = store.append_failure_review(task_dir, review)
    before = context.to_dict()
    updated = store.write_waiting_review(task_dir, review)
    after = updated.to_dict()

    require(after["status"] == "waiting_review", "write_waiting_review should set status")
    require(after["failure_reviews"] == before["failure_reviews"], "write_waiting_review should not alter failure_reviews")
    for key in ("task_id", "trace_id", "raw_input", "metadata", "error_reason", "error_detail", "current_step"):
        require(after.get(key) == before.get(key), f"write_waiting_review should not modify {key}")


def verify_old_context_compatibility() -> None:
    store, task_dir = create_context("verify_v21_phase3_compat")
    context_path = task_dir / "context.json"
    payload = json.loads(context_path.read_text(encoding="utf-8"))
    payload.pop("failure_reviews", None)
    write_json(context_path, payload)

    loaded = TaskContext.load(context_path)
    require(loaded.failure_reviews == [], "old context without failure_reviews should load with []")
    plan = write_plan(store, task_dir)
    with patch.object(PlanExecutor, "_execute_step", return_value=failed_adapter_result(plan, "provider_error", "provider failed")):
        PlanExecutor(store=store).execute_plan(plan, loaded, task_dir=task_dir, dry_run=True)
    updated = store.load_context(task_dir)
    require(len(updated.failure_reviews) == 1, "old-compatible context should accept failure_review")


def verify_checklist_phase3() -> None:
    checklist_path = WORKSPACE_ROOT / "docs" / "hermes_v2_1_checklist.json"
    payload = json.loads(checklist_path.read_text(encoding="utf-8"))
    phase1 = next(item for item in payload["phases"] if item["phase"] == 1)
    phase2 = next(item for item in payload["phases"] if item["phase"] == 2)
    phase3 = next(item for item in payload["phases"] if item["phase"] == 3)
    phase6 = next(item for item in payload["phases"] if item["phase"] == 6)
    phase7 = next(item for item in payload["phases"] if item["phase"] == 7)
    later_phases = [item for item in payload["phases"] if item["phase"] > 7]
    require(phase1["status"] == "completed", "Phase 1 should remain completed")
    require(phase2["status"] == "completed", "Phase 2 should remain completed")
    require(phase3["status"] == "completed", "Phase 3 should be completed")
    require(phase6["status"] == "completed", "Phase 6 should be completed")
    require(phase7["status"] == "completed", "Phase 7 should be completed")
    require(all(item["status"] in {"pending", "completed"} for item in later_phases), "phases after Phase 7 should not regress")


def main() -> int:
    verify_provider_error_waiting_review()
    verify_timeout_records_without_retry_or_replan()
    verify_user_cancelled_records_without_waiting_review()
    verify_success_path_unchanged()
    verify_multiple_failure_reviews_append()
    verify_write_waiting_review_boundary()
    verify_old_context_compatibility()
    verify_checklist_phase3()
    print("[PASS] PlanExecutor provider_error writes waiting FailureReview")
    print("[PASS] PlanExecutor timeout writes retryable review without retry/replan")
    print("[PASS] PlanExecutor user_cancelled writes ignored review without waiting_review")
    print("[PASS] PlanExecutor success path writes no failure_review")
    print("[PASS] append_failure_review appends without overwrite")
    print("[PASS] write_waiting_review only updates context status")
    print("[PASS] old context.json compatibility remains intact")
    print("[PASS] V2.1 checklist Phase 3 entry")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
