from __future__ import annotations

import json
import sys
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from hermes.context.task_context_store import TaskContextStore
from hermes.executor.plan_executor import PlanExecutor
from hermes.hermes_api import WORKSPACE_DIR, app
from hermes.schemas.execution_plan import ExecutionPlan, ExecutionStep, save_execution_plan
from hermes.schemas.task_request import StandardTaskRequest, now_iso
from hermes.task_state import ensure_workspace


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def create_console_task(prefix: str, *, location: str = "done") -> tuple[TaskContextStore, Path, str]:
    paths = ensure_workspace(WORKSPACE_DIR)
    store = TaskContextStore(WORKSPACE_ROOT)
    task_id = StandardTaskRequest.generate_task_id(prefix)
    output_dir = WORKSPACE_DIR / "outputs" / task_id
    task = {
        "task_id": task_id,
        "status": "created",
        "task_type": "image_generation",
        "type": "image_generation",
        "prompt": f"V2.1 Phase 4 console failure review verification {prefix}",
        "real_run": False,
        "run_mode": "dry_run",
        "output_dir": str(output_dir),
        "metadata": {"context_dir": str(output_dir), "output_dir": str(output_dir), "provider": "mock"},
        "created_at": now_iso(),
        "updated_at": now_iso(),
    }
    task_path = paths[location] / f"{task_id}.json"
    write_json(task_path, task)
    write_json(output_dir / "task.json", task)
    store.ensure_context_for_legacy_task(task, source="console", task_path=task_path, task_dir=output_dir, output_dir=output_dir, dry_run=True)
    return store, output_dir, task_id


def image_step() -> ExecutionStep:
    return ExecutionStep(
        step_id="step_image_generation_001",
        step_name="image_generation",
        step_type="image_generation",
        adapter="image_generation",
        provider="mock",
        input={"raw_input": "image", "metadata": {}},
        expected_output={"type": "image_file"},
    )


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
        metadata={"test": "v2_1_phase4_console"},
    )
    save_execution_plan(plan, task_dir)
    store.write_execution_plan(task_dir, plan.to_dict())
    return plan


def failed_adapter_result(plan: ExecutionPlan) -> dict:
    return {
        "task_id": plan.task_id,
        "plan_id": plan.plan_id,
        "step_id": plan.steps[0].step_id,
        "status": "failed",
        "executor": "plan_executor",
        "dry_run": True,
        "mock": True,
        "error_type": "provider_error",
        "error": "provider failed for console review verification",
        "outputs": [],
        "created_at": now_iso(),
    }


def create_task_with_phase3_review() -> str:
    store, task_dir, task_id = create_console_task("verify_v21_phase4_waiting", location="failed")
    plan = write_plan(store, task_dir)
    with patch.object(PlanExecutor, "_execute_step", return_value=failed_adapter_result(plan)):
        PlanExecutor(store=store).execute_plan(plan, store.load_context(task_dir), task_dir=task_dir, dry_run=True)
    return task_id


def create_success_task() -> str:
    store, task_dir, task_id = create_console_task("verify_v21_phase4_success", location="done")
    plan = write_plan(store, task_dir)
    PlanExecutor(store=store).execute_plan(plan, store.load_context(task_dir), task_dir=task_dir, dry_run=True)
    return task_id


def verify_console_api_displays_failure_review(client: TestClient, task_id: str) -> None:
    response = client.get(f"/api/tasks/{task_id}")
    require(response.status_code == 200, f"GET task detail failed: {response.text}")
    task = response.json()["task"]
    reviews = task.get("failure_reviews")
    summary = task.get("failure_review_summary") or {}
    require(task["status"] == "waiting_review", f"task status should be waiting_review: {task['status']}")
    require(isinstance(reviews, list) and len(reviews) == 1, f"failure_reviews missing: {task}")
    review = reviews[0]
    require(review["decision"] == "need_human_review", f"decision mismatch: {review}")
    require(review["status"] == "waiting_review", f"review status mismatch: {review}")
    require(review["error_type"] == "provider_error", f"error_type mismatch: {review}")
    require(review["trace_id"] == task["trace_id"], f"trace_id mismatch: {review}")
    require("provider failed" in review["error"], f"review error missing: {review}")
    require(summary["total"] == 1, f"summary total mismatch: {summary}")
    require(summary["waiting_review"] == 1, f"summary waiting_review mismatch: {summary}")


def verify_success_task_has_no_review(client: TestClient, task_id: str) -> None:
    response = client.get(f"/api/tasks/{task_id}")
    require(response.status_code == 200, f"GET success task detail failed: {response.text}")
    task = response.json()["task"]
    require(task["status"] != "waiting_review", f"success task should not wait for review: {task['status']}")
    require(task.get("failure_reviews") == [], f"success task should not show reviews: {task.get('failure_reviews')}")
    require((task.get("failure_review_summary") or {}).get("total") == 0, "success task review summary should be empty")


def verify_console_static_ui() -> None:
    index = (WORKSPACE_ROOT / "hermes_console" / "index.html").read_text(encoding="utf-8")
    app_js = (WORKSPACE_ROOT / "hermes_console" / "app.js").read_text(encoding="utf-8")
    css = (WORKSPACE_ROOT / "hermes_console" / "style.css").read_text(encoding="utf-8")

    for token in [
        "failureReviewPanel",
        "failureReviewSortSelect",
        "failureReviewStatusFilter",
        "failureReviewDecisionFilter",
        "failureReviewSearchInput",
        "step_id",
        "task_id",
        "decision",
        "status",
        "error_type",
    ]:
        require(token in index, f"Console UI missing token: {token}")

    for token in [
        "function renderFailureReviews",
        "function reviewMatchesFilters",
        "sortedFailureReviews",
        "reviewNeedsHuman",
        "trace_id",
        "failure-review-row",
        "waiting-review",
        "No failure reviews.",
    ]:
        require(token in app_js, f"Console JS missing token: {token}")

    for token in [
        ".failure-review-list",
        ".failure-review-controls",
        ".failure-review-row.waiting-review",
        ".status-label.waiting-review",
        "overflow: auto",
    ]:
        require(token in css, f"Console CSS missing token: {token}")


def verify_checklist_phase4() -> None:
    checklist_path = WORKSPACE_ROOT / "docs" / "hermes_v2_1_checklist.json"
    payload = json.loads(checklist_path.read_text(encoding="utf-8"))
    for phase in (1, 2, 3, 4, 5, 6, 7):
        item = next(entry for entry in payload["phases"] if entry["phase"] == phase)
        require(item["status"] == "completed", f"Phase {phase} should be completed")
    later_phases = [item for item in payload["phases"] if item["phase"] > 7]
    require(all(item["status"] in {"pending", "completed"} for item in later_phases), "phases after Phase 7 should not regress")


def main() -> int:
    client = TestClient(app)
    waiting_task_id = create_task_with_phase3_review()
    success_task_id = create_success_task()
    verify_console_api_displays_failure_review(client, waiting_task_id)
    verify_success_task_has_no_review(client, success_task_id)
    verify_console_static_ui()
    verify_checklist_phase4()
    print("[PASS] Console API exposes Phase 3 failure_reviews")
    print("[PASS] Console API marks waiting_review task status")
    print("[PASS] Console static UI includes read-only failure review panel")
    print("[PASS] waiting_review highlight styles exist")
    print("[PASS] success task shows no failure reviews")
    print("[PASS] V2.1 checklist Phase 4 entry")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
