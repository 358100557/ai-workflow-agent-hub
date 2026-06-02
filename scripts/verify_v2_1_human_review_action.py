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
from hermes.failure_reviewer import FailureReviewer
from hermes.hermes_api import WORKSPACE_DIR, app
from hermes.schemas.task_context import TaskContext
from hermes.schemas.task_request import StandardTaskRequest, now_iso
from hermes.task_state import ensure_workspace


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def create_console_context(prefix: str) -> tuple[TaskContextStore, Path, TaskContext]:
    paths = ensure_workspace(WORKSPACE_DIR)
    store = TaskContextStore(WORKSPACE_ROOT)
    task_id = StandardTaskRequest.generate_task_id(prefix)
    task_dir = WORKSPACE_DIR / "outputs" / task_id
    task = {
        "task_id": task_id,
        "status": "failed",
        "task_type": "image_generation",
        "type": "image_generation",
        "prompt": f"V2.1 Phase 5 human review action verification {prefix}",
        "real_run": False,
        "run_mode": "dry_run",
        "output_dir": str(task_dir),
        "metadata": {"context_dir": str(task_dir), "output_dir": str(task_dir), "provider": "mock"},
        "created_at": now_iso(),
        "updated_at": now_iso(),
    }
    task_path = paths["failed"] / f"{task_id}.json"
    write_json(task_path, task)
    write_json(task_dir / "task.json", task)
    context = store.ensure_context_for_legacy_task(task, source="console", task_path=task_path, task_dir=task_dir, output_dir=task_dir, dry_run=True)
    return store, task_dir, context


def add_waiting_review(store: TaskContextStore, task_dir: Path, context: TaskContext, *, step_id: str = "step_review") -> dict:
    review = FailureReviewer().review_failure(
        task_id=context.task_id,
        trace_id=context.trace_id,
        plan_id="plan_phase5",
        step_id=step_id,
        error=f"provider failure at {step_id}",
        error_type="provider_error",
        metadata={"source": "verify_v2_1_human_review_action"},
    )
    store.append_failure_review(task_dir, review)
    store.write_waiting_review(task_dir, review)
    return review


def post_action(client: TestClient, task_id: str, review_id: str, action: str, *, reason: str = "verified") -> dict:
    with patch.object(PlanExecutor, "execute_plan", side_effect=AssertionError("PlanExecutor must not be called by Phase 5 action")):
        response = client.post(
            "/api/failure-reviews/action",
            json={
                "task_id": task_id,
                "review_id": review_id,
                "action": action,
                "reason": reason,
                "operator": "phase5_tester",
                "metadata": {"test": "v2_1_phase5"},
            },
        )
    require(response.status_code == 200, f"{action} failed: {response.text}")
    payload = response.json()
    require(payload["ok"] is True, f"{action} response not ok: {payload}")
    require(payload["retry_executed"] is False, f"{action} should not execute retry")
    require(payload["replan_executed"] is False, f"{action} should not execute replan")
    return payload


def latest_review(context: TaskContext, review_id: str) -> dict:
    matches = [item for item in context.failure_reviews if isinstance(item, dict) and item.get("review_id") == review_id]
    require(len(matches) == 1, f"review should be retained exactly once: {review_id}")
    return matches[0]


def verify_ignore_action(client: TestClient) -> None:
    store, task_dir, context = create_console_context("verify_v21_phase5_ignore")
    review = add_waiting_review(store, task_dir, context)
    payload = post_action(client, context.task_id, review["review_id"], "ignore")
    updated = store.load_context(task_dir)
    updated_review = latest_review(updated, review["review_id"])
    require(len(updated.human_decision_log) == 1, "ignore should append human_decision_log")
    require(updated.human_decision_log[-1]["action"] == "ignore", "ignore action log mismatch")
    require(updated_review["status"] == "ignored", f"ignore status mismatch: {updated_review}")
    require(updated_review["decision"] == "ignored", f"ignore decision mismatch: {updated_review}")
    require(len(updated.failure_reviews) == 1, "ignore should not delete failure_review")
    require(updated.retry_attempts == [], "ignore should not retry")
    require(payload["replan_candidate"]["type"] == "ignore_failure", "ignore candidate type mismatch")
    require(payload["replan_candidate"]["status"] == "proposed", "ignore candidate should be proposed")


def verify_mark_resolved_action(client: TestClient) -> None:
    store, task_dir, context = create_console_context("verify_v21_phase5_resolved")
    review = add_waiting_review(store, task_dir, context)
    post_action(client, context.task_id, review["review_id"], "mark_resolved")
    updated = store.load_context(task_dir)
    updated_review = latest_review(updated, review["review_id"])
    require(updated_review["status"] == "resolved", f"resolved status mismatch: {updated_review}")
    require(updated_review["decision"] == "resolved", f"resolved decision mismatch: {updated_review}")
    require(len(updated.human_decision_log) == 1, "mark_resolved should append log")
    require(updated.status == "created", f"resolved single review should release waiting_review: {updated.status}")
    require(len(updated.failure_reviews) == 1, "mark_resolved should retain review")


def verify_request_retry_action(client: TestClient) -> None:
    store, task_dir, context = create_console_context("verify_v21_phase5_retry")
    review = add_waiting_review(store, task_dir, context)
    payload = post_action(client, context.task_id, review["review_id"], "request_retry")
    updated = store.load_context(task_dir)
    updated_review = latest_review(updated, review["review_id"])
    require(updated_review["status"] == "retry_requested", f"retry status mismatch: {updated_review}")
    require(updated_review["decision"] == "retry_requested", f"retry decision mismatch: {updated_review}")
    require(len(updated.human_decision_log) == 1, "request_retry should append log")
    require(len(updated.replan_candidates) == 1, "request_retry should append candidate")
    require(updated.replan_candidates[-1]["type"] == "retry_step", f"retry candidate type mismatch: {updated.replan_candidates[-1]}")
    require(updated.replan_candidates[-1]["status"] == "proposed", "retry candidate should be proposed")
    require(updated.retry_attempts == [], "request_retry should not create retry_attempt")
    require(payload["replan_candidate"]["type"] == "retry_step", "API retry candidate mismatch")


def verify_request_replan_action(client: TestClient) -> None:
    store, task_dir, context = create_console_context("verify_v21_phase5_replan")
    review = add_waiting_review(store, task_dir, context)
    payload = post_action(client, context.task_id, review["review_id"], "request_replan")
    updated = store.load_context(task_dir)
    updated_review = latest_review(updated, review["review_id"])
    require(updated_review["status"] == "replan_requested", f"replan status mismatch: {updated_review}")
    require(updated_review["decision"] == "replan_requested", f"replan decision mismatch: {updated_review}")
    require(len(updated.human_decision_log) == 1, "request_replan should append log")
    require(len(updated.replan_candidates) == 1, "request_replan should append candidate")
    require(updated.replan_candidates[-1]["type"] == "replan_step", f"replan candidate type mismatch: {updated.replan_candidates[-1]}")
    require(updated.replan_candidates[-1]["status"] == "proposed", "replan candidate should be proposed")
    require(updated.execution_plan is None or isinstance(updated.execution_plan, dict), "request_replan should not create a new plan")
    require(payload["replan_candidate"]["type"] == "replan_step", "API replan candidate mismatch")


def verify_stop_action(client: TestClient) -> None:
    store, task_dir, context = create_console_context("verify_v21_phase5_stop")
    review = add_waiting_review(store, task_dir, context)
    post_action(client, context.task_id, review["review_id"], "stop")
    updated = store.load_context(task_dir)
    updated_review = latest_review(updated, review["review_id"])
    require(updated_review["status"] == "stopped", f"stop status mismatch: {updated_review}")
    require(updated_review["decision"] == "stopped", f"stop decision mismatch: {updated_review}")
    require(updated.status == "cancelled", f"stop should map context.status to cancelled: {updated.status}")
    require(len(updated.human_decision_log) == 1, "stop should append log")
    require(len(updated.failure_reviews) == 1, "stop should retain review")


def verify_append_and_no_overwrite(client: TestClient) -> None:
    store, task_dir, context = create_console_context("verify_v21_phase5_append")
    first = add_waiting_review(store, task_dir, context, step_id="step_one")
    second = add_waiting_review(store, task_dir, store.load_context(task_dir), step_id="step_two")
    post_action(client, context.task_id, first["review_id"], "request_retry")
    post_action(client, context.task_id, second["review_id"], "request_replan")
    updated = store.load_context(task_dir)
    require(len(updated.failure_reviews) == 2, "multiple actions should not clear failure_reviews")
    require(len(updated.human_decision_log) == 2, "human_decision_log should append")
    require(len(updated.replan_candidates) == 2, "replan_candidates should append")
    require(updated.failure_reviews[0]["review_id"] == first["review_id"], "first review overwritten")
    require(updated.failure_reviews[1]["review_id"] == second["review_id"], "second review overwritten")


def verify_duplicate_action_rejected(client: TestClient) -> None:
    store, task_dir, context = create_console_context("verify_v21_phase5_duplicate")
    review = add_waiting_review(store, task_dir, context)
    post_action(client, context.task_id, review["review_id"], "mark_resolved")
    response = client.post(
        "/api/failure-reviews/action",
        json={
            "task_id": context.task_id,
            "review_id": review["review_id"],
            "action": "ignore",
            "operator": "phase5_tester",
        },
    )
    require(response.status_code == 409, f"duplicate action should be rejected: {response.text}")
    updated = store.load_context(task_dir)
    require(len(updated.human_decision_log) == 1, "duplicate action should not append log")
    require(latest_review(updated, review["review_id"])["status"] == "resolved", "duplicate action should not alter review")


def verify_phase4_console_regression(client: TestClient) -> None:
    store, task_dir, context = create_console_context("verify_v21_phase5_console")
    review = add_waiting_review(store, task_dir, context)
    response = client.get(f"/api/tasks/{context.task_id}")
    require(response.status_code == 200, f"Console task detail failed: {response.text}")
    task = response.json()["task"]
    require(len(task["failure_reviews"]) == 1, "Console should still read failure_reviews")
    require(task["failure_review_summary"]["total"] == 1, "Console should still read failure_review_summary")
    require(task["failure_reviews"][0]["review_id"] == review["review_id"], "Console review id mismatch")
    app_js = (WORKSPACE_ROOT / "hermes_console" / "app.js").read_text(encoding="utf-8")
    for token in ("failureReviewSortSelect", "failureReviewStatusFilter", "failureReviewDecisionFilter", "failureReviewSearchInput"):
        require(token in app_js, f"Phase 4 filter/sort/search token missing: {token}")


def verify_old_context_compatibility() -> None:
    store, task_dir, context = create_console_context("verify_v21_phase5_compat")
    context_path = task_dir / "context.json"
    payload = json.loads(context_path.read_text(encoding="utf-8"))
    payload.pop("human_decision_log", None)
    payload.pop("replan_candidates", None)
    payload.pop("failure_reviews", None)
    write_json(context_path, payload)
    loaded = TaskContext.load(context_path)
    require(loaded.human_decision_log == [], "old context without human_decision_log should load with []")
    require(loaded.replan_candidates == [], "old context without replan_candidates should load with []")
    require(loaded.failure_reviews == [], "old context without failure_reviews should load with []")


def verify_checklist_phase5() -> None:
    checklist_path = WORKSPACE_ROOT / "docs" / "hermes_v2_1_checklist.json"
    payload = json.loads(checklist_path.read_text(encoding="utf-8"))
    for phase in (1, 2, 3, 4, 5, 6, 7):
        item = next(entry for entry in payload["phases"] if entry["phase"] == phase)
        require(item["status"] == "completed", f"Phase {phase} should be completed")
    later_phases = [item for item in payload["phases"] if item["phase"] > 7]
    require(all(item["status"] in {"pending", "completed"} for item in later_phases), "phases after Phase 7 should not regress")


def main() -> int:
    client = TestClient(app)
    verify_ignore_action(client)
    verify_mark_resolved_action(client)
    verify_request_retry_action(client)
    verify_request_replan_action(client)
    verify_stop_action(client)
    verify_append_and_no_overwrite(client)
    verify_duplicate_action_rejected(client)
    verify_phase4_console_regression(client)
    verify_old_context_compatibility()
    verify_checklist_phase5()
    print("[PASS] ignore action logs decision and preserves review")
    print("[PASS] mark_resolved logs decision and releases waiting_review")
    print("[PASS] request_retry logs proposed retry_step without execution")
    print("[PASS] request_replan logs proposed replan_step without execution")
    print("[PASS] stop logs decision and maps context.status to cancelled")
    print("[PASS] logs/reviews/candidates append without overwrite")
    print("[PASS] duplicate handled review action is rejected")
    print("[PASS] Phase 4 Console review read/filter/sort/search remains present")
    print("[PASS] old context compatibility for human_decision_log and replan_candidates")
    print("[PASS] V2.1 checklist Phase 5 entry")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
