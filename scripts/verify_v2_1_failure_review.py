from __future__ import annotations

import json
import sys
from pathlib import Path


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from hermes.context.task_context_store import TaskContextStore
from hermes.schemas.failure_review import FailureReview
from hermes.schemas.task_context import TaskContext, normalize_context_status
from hermes.schemas.task_request import StandardTaskRequest, now_iso


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def create_task_dir(prefix: str) -> tuple[TaskContextStore, Path]:
    store = TaskContextStore(WORKSPACE_ROOT)
    task_id = StandardTaskRequest.generate_task_id(prefix)
    task_dir = WORKSPACE_ROOT / "workspace" / "tasks" / task_id
    request = StandardTaskRequest(
        task_id=task_id,
        source="cli",
        raw_input="V2.1 Phase 1 failure review verification",
        task_type="image_generation",
        created_at=now_iso(),
        metadata={"context_dir": str(task_dir), "output_dir": str(task_dir)},
        files=[],
        dry_run=True,
    )
    store.write_task_request(request, task_dir)
    store.create_context(request)
    return store, task_dir


def verify_failure_review_schema() -> None:
    review = FailureReview(
        task_id="task_schema",
        trace_id="trace_schema",
        error_id="error_schema",
        error_type="provider_timeout",
        reason="Provider timeout needs human review",
        metadata={"api_key": "should_not_be_stored"},
    )
    payload = review.to_dict()
    require(payload["review_id"].startswith("review_"), "review_id should be generated")
    require(payload["status"] == "pending", "default review status should be pending")
    require(payload["decision"] == "pending", "default review decision should be pending")
    require(payload["metadata"]["api_key"] == "[REDACTED]", "metadata should be sanitized")


def verify_context_defaults_and_old_context_compatibility() -> None:
    store, task_dir = create_task_dir("verify_v21_context")
    context = store.load_context(task_dir)
    require(context.failure_reviews == [], "new context should default failure_reviews to []")
    require(normalize_context_status("waiting_review") == "waiting_review", "waiting_review status should be supported")

    context_path = task_dir / "context.json"
    payload = json.loads(context_path.read_text(encoding="utf-8"))
    payload.pop("failure_reviews", None)
    write_json(context_path, payload)
    loaded = TaskContext.load(context_path)
    require(loaded.failure_reviews == [], "old context without failure_reviews should load with []")


def verify_context_store_failure_review_methods() -> None:
    store, task_dir = create_task_dir("verify_v21_store")
    context = store.load_context(task_dir)
    review = FailureReview(
        task_id=context.task_id,
        trace_id=context.trace_id,
        plan_id="plan_phase1",
        step_id="step_phase1",
        step_type="image_generation",
        error_id="error_phase1",
        error_type="provider_timeout",
        reason="retry exhausted; waiting for human review",
        summary="Minimal Phase 1 review record",
    )

    updated = store.append_failure_review(task_dir, review)
    require(len(updated.failure_reviews) == 1, "append_failure_review should append one review")
    require(updated.status == "created", "append_failure_review should not change task status")

    updated = store.update_failure_review(
        task_dir,
        review.review_id,
        {"status": "in_review", "decision": "manual_review", "reviewer_id": "tester"},
    )
    latest = updated.failure_reviews[-1]
    require(latest["status"] == "in_review", "update_failure_review should update status")
    require(latest["decision"] == "manual_review", "update_failure_review should update decision")
    require(latest["reviewer_id"] == "tester", "update_failure_review should update reviewer_id")

    waiting_review = FailureReview(
        task_id=context.task_id,
        trace_id=context.trace_id,
        error_id="error_waiting",
        error_type="provider_server_error",
        reason="failure requires human review before continuing",
    )
    updated = store.write_waiting_review(task_dir, waiting_review)
    require(updated.status == "waiting_review", "write_waiting_review should set context.status=waiting_review")
    require(len(updated.failure_reviews) == 2, "write_waiting_review should append review")
    require(updated.failure_reviews[-1]["status"] == "waiting_review", "waiting review item should be marked waiting_review")
    require(updated.error_reason and "human review" in updated.error_reason, "write_waiting_review should set error_reason")
    require(updated.error_detail["review_id"] == waiting_review.review_id, "write_waiting_review should set error_detail")


def verify_checklist_phase1() -> None:
    checklist_path = WORKSPACE_ROOT / "docs" / "hermes_v2_1_checklist.json"
    payload = json.loads(checklist_path.read_text(encoding="utf-8"))
    phase1 = next(item for item in payload["phases"] if item["phase"] == 1)
    require(phase1["status"] in {"in_progress", "completed"}, "Phase 1 checklist should exist")


def main() -> int:
    verify_failure_review_schema()
    verify_context_defaults_and_old_context_compatibility()
    verify_context_store_failure_review_methods()
    verify_checklist_phase1()
    print("[PASS] FailureReview schema")
    print("[PASS] TaskContext failure_reviews defaults and old context compatibility")
    print("[PASS] TaskContextStore append/update/write_waiting_review")
    print("[PASS] waiting_review context status")
    print("[PASS] V2.1 checklist Phase 1 entry")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
