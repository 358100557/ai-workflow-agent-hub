from __future__ import annotations

import json
import sys
from pathlib import Path


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from hermes.context.task_context_store import TaskContextStore
from hermes.failure_reviewer import FailureReviewer
from hermes.schemas.task_context import TaskContext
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
        raw_input="V2.1 Phase 2 failure reviewer rules verification",
        task_type="image_generation",
        created_at=now_iso(),
        metadata={"context_dir": str(task_dir), "output_dir": str(task_dir)},
        files=[],
        dry_run=True,
    )
    store.write_task_request(request, task_dir)
    store.create_context(request)
    return store, task_dir


def review_for(error_type: str, *, task_id: str = "task_rules", trace_id: str = "trace_rules") -> dict:
    return FailureReviewer().review_failure(
        task_id=task_id,
        trace_id=trace_id,
        plan_id="plan_phase2",
        step_id="step_phase2",
        error=f"{error_type} verification failure",
        error_type=error_type,
        metadata={"source": "verify_v2_1_failure_reviewer_rules", "api_key": "should_not_be_stored"},
    )


def verify_rule_outputs() -> None:
    expected = {
        "provider_error": ("need_human_review", "waiting_review"),
        "validation_error": ("need_human_review", "waiting_review"),
        "timeout": ("retryable", "created"),
        "rate_limit": ("retryable", "created"),
        "user_cancelled": ("ignored", "created"),
        "unknown_error": ("need_human_review", "waiting_review"),
    }
    for error_type, (decision, status) in expected.items():
        review = review_for(error_type)
        require(review["decision"] == decision, f"{error_type} decision mismatch: {review}")
        require(review["status"] == status, f"{error_type} status mismatch: {review}")
        require(review["review_id"].startswith("review_task_rules_step_phase2_"), "review_id should include task and step")
        require(review["task_id"] == "task_rules", "task_id missing")
        require(review["trace_id"] == "trace_rules", "trace_id missing")
        require(review["plan_id"] == "plan_phase2", "plan_id missing")
        require(review["step_id"] == "step_phase2", "step_id missing")
        require(review["error"] == f"{error_type} verification failure", "error should be preserved")
        require(review["error_type"] == error_type, "error_type should be preserved")
        require(review["reason"], "reason should be set")
        require(review["summary"], "summary should be set")
        require(review["metadata"]["raw_error"] == f"{error_type} verification failure", "raw_error metadata missing")
        require(review["metadata"]["api_key"] == "[REDACTED]", "metadata should be sanitized")


def verify_append_failure_review() -> None:
    store, task_dir = create_task_dir("verify_v21_reviewer_append")
    context = store.load_context(task_dir)
    review = review_for("timeout", task_id=context.task_id, trace_id=context.trace_id)

    updated = store.append_failure_review(task_dir, review)
    require(len(updated.failure_reviews) == 1, "append_failure_review should append review")
    require(updated.failure_reviews[-1]["decision"] == "retryable", "appended review decision mismatch")
    require(updated.failure_reviews[-1]["status"] == "created", "appended review status mismatch")
    require(updated.status == "created", "append_failure_review should not change context status")


def verify_waiting_review_write() -> None:
    store, task_dir = create_task_dir("verify_v21_reviewer_waiting")
    context = store.load_context(task_dir)
    review = review_for("provider_error", task_id=context.task_id, trace_id=context.trace_id)

    require(review["status"] == "waiting_review", "provider_error should wait for review")
    require(review["decision"] == "need_human_review", "provider_error should need human review")

    updated = store.append_failure_review(task_dir, review)
    require(len(updated.failure_reviews) == 1, "append_failure_review should append waiting review")
    updated = store.write_waiting_review(task_dir, review)
    require(updated.status == "waiting_review", "write_waiting_review should set context.status")
    require(len(updated.failure_reviews) == 1, "write_waiting_review should not append or clear reviews")
    require(updated.failure_reviews[-1]["review_id"] == review["review_id"], "waiting review id mismatch")


def verify_old_context_compatibility() -> None:
    store, task_dir = create_task_dir("verify_v21_reviewer_compat")
    context_path = task_dir / "context.json"
    payload = json.loads(context_path.read_text(encoding="utf-8"))
    payload.pop("failure_reviews", None)
    write_json(context_path, payload)

    loaded = TaskContext.load(context_path)
    require(loaded.failure_reviews == [], "old context without failure_reviews should load with []")

    review = review_for("schema_error", task_id=loaded.task_id, trace_id=loaded.trace_id)
    updated = store.append_failure_review(task_dir, review)
    require(len(updated.failure_reviews) == 1, "old-compatible context should accept appended review")


def verify_checklist_phase2() -> None:
    checklist_path = WORKSPACE_ROOT / "docs" / "hermes_v2_1_checklist.json"
    payload = json.loads(checklist_path.read_text(encoding="utf-8"))
    phase1 = next(item for item in payload["phases"] if item["phase"] == 1)
    phase2 = next(item for item in payload["phases"] if item["phase"] == 2)
    phase6 = next(item for item in payload["phases"] if item["phase"] == 6)
    phase7 = next(item for item in payload["phases"] if item["phase"] == 7)
    later_phases = [item for item in payload["phases"] if item["phase"] > 7]
    require(phase1["status"] == "completed", "Phase 1 should remain completed")
    require(phase2["status"] == "completed", "Phase 2 should be completed")
    require(phase6["status"] == "completed", "Phase 6 should be completed")
    require(phase7["status"] == "completed", "Phase 7 should be completed")
    require(all(item["status"] in {"pending", "completed"} for item in later_phases), "phases after Phase 7 should not regress")


def main() -> int:
    verify_rule_outputs()
    verify_append_failure_review()
    verify_waiting_review_write()
    verify_old_context_compatibility()
    verify_checklist_phase2()
    print("[PASS] FailureReviewer provider/validation/transient/cancelled/unknown rules")
    print("[PASS] FailureReviewer preserves required review fields and metadata")
    print("[PASS] TaskContextStore append_failure_review accepts reviewer output")
    print("[PASS] waiting_review reviewer output can set context.status=waiting_review")
    print("[PASS] old context.json compatibility remains intact")
    print("[PASS] V2.1 checklist Phase 2 entry")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
