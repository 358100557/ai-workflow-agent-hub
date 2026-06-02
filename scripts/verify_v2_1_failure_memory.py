from __future__ import annotations

import json
import subprocess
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
from hermes.planner.planner import HermesPlanner
from hermes.schemas.candidate_apply_preview import CANDIDATE_APPLY_PREVIEW_REQUIRED_FIELDS
from hermes.schemas.failure_memory import FAILURE_MEMORY_REQUIRED_FIELDS
from hermes.schemas.task_context import TaskContext
from hermes.schemas.task_request import StandardTaskRequest, now_iso
from hermes.task_state import ensure_workspace


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def empty_memory(store: TaskContextStore) -> None:
    write_json(
        store.failure_memory_path(),
        {
            "version": "hermes_failure_memory_v1",
            "phase": "v2.1_phase8",
            "max_entries": 5,
            "updated_at": now_iso(),
            "entries": [],
        },
    )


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
        "prompt": f"V2.1 Phase 8 failure memory verification {prefix}",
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


def add_waiting_review(store: TaskContextStore, task_dir: Path, context: TaskContext, *, step_id: str = "step_phase8") -> dict:
    review = FailureReviewer().review_failure(
        task_id=context.task_id,
        trace_id=context.trace_id,
        plan_id="plan_phase8",
        step_id=step_id,
        error=f"provider failure at {step_id}",
        error_type="provider_error",
        metadata={"source": "verify_v2_1_failure_memory", "severity": "error"},
    )
    store.append_failure_review(task_dir, review)
    store.write_waiting_review(task_dir, review)
    return review


def add_decision_candidate(
    store: TaskContextStore,
    task_dir: Path,
    context: TaskContext,
    *,
    candidate_id: str,
    status: str = "proposed",
    step_id: str = "step_phase8",
    candidate_type: str = "retry_step",
) -> tuple[dict, dict, dict]:
    review = add_waiting_review(store, task_dir, context, step_id=step_id)
    decision = {
        "decision_id": f"decision_{candidate_id}",
        "review_id": review["review_id"],
        "task_id": context.task_id,
        "trace_id": context.trace_id,
        "plan_id": "plan_phase8",
        "step_id": step_id,
        "action": "request_retry" if candidate_type == "retry_step" else "request_replan",
        "reason": f"human requested {candidate_type}",
        "operator": "phase8_tester",
        "created_at": now_iso(),
        "metadata": {"review_snapshot": review, "source": "verify_v2_1_failure_memory"},
    }
    store.append_human_decision_log(task_dir, decision)
    candidate = {
        "candidate_id": candidate_id,
        "source_review_id": review["review_id"],
        "source_decision_id": decision["decision_id"],
        "task_id": context.task_id,
        "trace_id": context.trace_id,
        "plan_id": "plan_phase8",
        "step_id": step_id,
        "type": candidate_type,
        "status": status,
        "summary": f"{candidate_type} memory candidate",
        "reason": decision["reason"],
        "metadata": {"source": "verify_v2_1_failure_memory"},
    }
    store.append_replan_candidate(task_dir, candidate)
    return review, decision, candidate


def assert_no_execution_boundary(callback):
    with patch.object(PlanExecutor, "execute_plan", side_effect=AssertionError("PlanExecutor must not be called by Phase 8 memory")):
        with patch.object(HermesPlanner, "create_plan", side_effect=AssertionError("LLM/new plan generation must not happen in Phase 8 memory")):
            with patch("hermes.hermes_api.get_video_provider", side_effect=AssertionError("Provider must not be called by Phase 8 memory")):
                with patch("hermes.hermes_api.get_reviewer_provider", side_effect=AssertionError("Reviewer/LLM provider must not be called by Phase 8 memory")):
                    return callback()


def memory_for_review(store: TaskContextStore, review_id: str) -> dict:
    matches = [item for item in store.list_failure_memory() if item.get("source_review_id") == review_id]
    require(len(matches) == 1, f"expected one memory entry for review {review_id}, got {matches}")
    return matches[0]


def verify_append_fifo_update_sources_and_api(client: TestClient) -> None:
    store = TaskContextStore(WORKSPACE_ROOT)
    empty_memory(store)
    for index in range(1, 7):
        entry = assert_no_execution_boundary(
            lambda index=index: store.append_failure_memory(
                {
                    "source_task_id": f"task_fifo_{index}",
                    "source_review_id": f"review_fifo_{index}",
                    "source_decision_id": f"decision_fifo_{index}",
                    "source_candidate_id": f"candidate_fifo_{index}",
                    "source_preview_id": f"preview_fifo_{index}",
                    "trace_id": f"trace_fifo_{index}",
                    "plan_id": "plan_fifo",
                    "step_id": f"step_fifo_{index}",
                    "error_type": "provider_error" if index % 2 == 0 else "validation_error",
                    "error_severity": "error",
                    "error_summary": f"failure summary {index}",
                    "failure_reason": f"failure reason {index}",
                    "candidate_action_type": "retry_step",
                    "candidate_risk": "medium",
                    "candidate_status": "proposed",
                    "apply_preview_status": "preview_created",
                    "human_decision": "request_retry",
                    "final_handling_status": "recorded",
                    "notes": f"note {index}",
                    "metadata": {"source": "verify_fifo"},
                }
            )
        )
        for field in FAILURE_MEMORY_REQUIRED_FIELDS:
            require(field in entry, f"memory entry missing field: {field}")

    entries = store.list_failure_memory()
    require(len(entries) == 5, f"FIFO should retain five entries: {entries}")
    retained_reviews = {item["source_review_id"] for item in entries}
    require("review_fifo_1" not in retained_reviews, "FIFO should drop oldest memory entry")
    require("review_fifo_6" in retained_reviews, "FIFO should keep newest memory entry")

    before = next(item for item in entries if item["source_review_id"] == "review_fifo_6")
    updated = store.append_failure_memory(
        {
            "source_task_id": "task_fifo_6",
            "source_review_id": "review_fifo_6",
            "source_decision_id": "decision_fifo_6",
            "source_candidate_id": "candidate_fifo_6",
            "source_preview_id": "preview_fifo_6",
            "step_id": "step_fifo_6",
            "error_type": "provider_error",
            "candidate_action_type": "retry_step",
            "candidate_status": "selected",
            "apply_preview_status": "approved",
            "human_decision": "request_retry",
            "final_handling_status": "approved",
            "notes": "updated duplicate failure",
        }
    )
    after_entries = store.list_failure_memory()
    require(len(after_entries) == 5, "duplicate failure should update instead of appending")
    require(updated["memory_id"] == before["memory_id"], "duplicate failure update should preserve memory_id")
    require(updated["candidate_status"] == "selected", "duplicate update should refresh candidate status")
    require(updated["source_task_id"] == "task_fifo_6", "source_task_id should be retained")
    require(updated["source_review_id"] == "review_fifo_6", "source_review_id should be retained")
    require(updated["source_decision_id"] == "decision_fifo_6", "source_decision_id should be retained")
    require(updated["source_candidate_id"] == "candidate_fifo_6", "source_candidate_id should be retained")
    require(updated["source_preview_id"] == "preview_fifo_6", "source_preview_id should be retained")

    api_response = assert_no_execution_boundary(
        lambda: client.post(
            "/api/failure-memory/append",
            json={
                "source_task_id": "task_api_memory",
                "source_review_id": "review_api_memory",
                "source_decision_id": "decision_api_memory",
                "source_candidate_id": "candidate_api_memory",
                "source_preview_id": "preview_api_memory",
                "trace_id": "trace_api_memory",
                "plan_id": "plan_api_memory",
                "step_id": "step_api_memory",
                "error_type": "timeout",
                "error_severity": "error",
                "error_summary": "timeout while calling provider",
                "failure_reason": "provider timed out",
                "candidate_action_type": "retry_step",
                "candidate_risk": "medium",
                "candidate_status": "selected",
                "apply_preview_status": "canceled",
                "human_decision": "request_retry",
                "final_handling_status": "canceled",
                "notes": "api append memory only",
                "metadata": {"source": "api_append"},
            },
        )
    )
    require(api_response.status_code == 200, f"failure memory API append failed: {api_response.text}")
    payload = api_response.json()
    require(payload["execution_performed"] is False, "failure memory append API must not execute")
    listed = client.get("/api/failure-memory")
    require(listed.status_code == 200, f"failure memory API list failed: {listed.text}")
    require(len(listed.json()["entries"]) <= 5, "failure memory API list should return at most five entries")


def verify_similar_rule_matching_no_execution(client: TestClient) -> None:
    store = TaskContextStore(WORKSPACE_ROOT)
    matches = assert_no_execution_boundary(
        lambda: store.find_similar_failure_memory_minimal(
            {
                "error_type": "provider_error",
                "step_id": "step_fifo_6",
                "action_type": "retry_step",
                "provider_error": True,
            },
            limit=3,
        )
    )
    require(matches, "similar search should return rule-based matches")
    require(matches[0]["similarity_score"] > 0, "similar match should include score")
    require(any("matched" in reason for reason in matches[0]["similarity_reasons"]), "similar match should include reasons")

    response = assert_no_execution_boundary(
        lambda: client.get("/api/failure-memory/similar?error_type=provider_error&step_id=step_fifo_6&action_type=retry_step&provider_error=true")
    )
    require(response.status_code == 200, f"similar API failed: {response.text}")
    payload = response.json()
    require(payload["rule_based"] is True, "similar API should declare rule_based")
    require(payload["execution_performed"] is False, "similar API must not execute")
    require(payload["matches"], "similar API should return matches")


def verify_review_candidate_preview_triggers(client: TestClient) -> None:
    store, task_dir, context = create_console_context("verify_v21_phase8_trigger")
    review = add_waiting_review(store, task_dir, context)
    action_response = assert_no_execution_boundary(
        lambda: client.post(
            "/api/failure-reviews/action",
            json={
                "task_id": context.task_id,
                "review_id": review["review_id"],
                "action": "request_retry",
                "reason": "record memory from handled failure review",
                "operator": "phase8_tester",
                "metadata": {"source": "verify_v2_1_failure_memory"},
            },
        )
    )
    require(action_response.status_code == 200, f"review action failed: {action_response.text}")
    action_payload = action_response.json()
    candidate = action_payload["replan_candidate"]
    memory = memory_for_review(store, review["review_id"])
    require(memory["source_decision_id"] == action_payload["human_decision_log_entry"]["decision_id"], "memory should retain source_decision_id")
    require(memory["source_candidate_id"] == candidate["candidate_id"], "memory should retain source_candidate_id")
    require(memory["human_decision"] == "request_retry", "memory should record human decision")
    require(memory["candidate_status"] == "proposed", "memory should record proposed candidate")

    selected = assert_no_execution_boundary(lambda: store.update_replan_candidate_status(task_dir, candidate["candidate_id"], "selected", reason="select for preview"))
    memory = memory_for_review(store, review["review_id"])
    require(selected["status"] == "selected", "Phase 6 proposed -> selected should still work")
    require(memory["candidate_status"] == "selected", "candidate selected should update existing memory")

    before_preview_context = store.load_context(task_dir)
    preview = assert_no_execution_boundary(lambda: store.create_candidate_apply_preview_for_candidate(task_dir, candidate["candidate_id"], reason="preview for memory"))
    for field in CANDIDATE_APPLY_PREVIEW_REQUIRED_FIELDS:
        require(field in preview, f"preview missing field: {field}")
    require(preview["execution_allowed"] is False, "Phase 7 preview execution_allowed must stay false")
    approved = assert_no_execution_boundary(lambda: store.update_candidate_apply_preview_status(task_dir, preview["preview_id"], "approved", reason="approve memory summary"))
    after_preview_context = store.load_context(task_dir)
    require(approved["status"] == "approved", "Phase 7 preview_created -> approved should still work")
    require(approved["execution_allowed"] is False, "approved preview must not allow execution")
    require(after_preview_context.retry_attempts == before_preview_context.retry_attempts, "approved preview should not create retry attempts")
    require(after_preview_context.execution_plan == before_preview_context.execution_plan, "approved preview should not change execution_plan")
    try:
        store.update_candidate_apply_preview_status(task_dir, preview["preview_id"], "canceled")
    except ValueError as exc:
        require("terminal" in str(exc), f"approved preview should remain terminal: {exc}")
    else:
        raise AssertionError("approved preview should not allow later cancel")

    memory = memory_for_review(store, review["review_id"])
    require(memory["source_preview_id"] == preview["preview_id"], "memory should retain source_preview_id")
    require(memory["apply_preview_status"] == "approved", "approved preview should sediment into memory")
    require(memory["final_handling_status"] == "approved", "memory final handling should follow approved preview")

    dismissed = assert_no_execution_boundary(lambda: store.update_replan_candidate_status(task_dir, candidate["candidate_id"], "dismissed", reason="manual dismissal after approval"))
    require(dismissed["status"] == "dismissed", "Phase 6 selected -> dismissed should still work")
    try:
        store.update_replan_candidate_status(task_dir, candidate["candidate_id"], "executed")
    except ValueError as exc:
        require("not allowed" in str(exc) or "unsupported" in str(exc), f"execution status should remain rejected: {exc}")
    else:
        raise AssertionError("Phase 6 should reject execution statuses")


def verify_canceled_preview_memory() -> None:
    store, task_dir, context = create_console_context("verify_v21_phase8_cancel")
    review, _decision, _candidate = add_decision_candidate(
        store,
        task_dir,
        context,
        candidate_id="candidate_phase8_cancel",
        status="selected",
        step_id="step_phase8_cancel",
    )
    preview = assert_no_execution_boundary(lambda: store.create_candidate_apply_preview_for_candidate(task_dir, "candidate_phase8_cancel", reason="cancel memory preview"))
    canceled = assert_no_execution_boundary(lambda: store.update_candidate_apply_preview_status(task_dir, preview["preview_id"], "canceled", reason="cancel preview memory"))
    require(canceled["status"] == "canceled", "Phase 7 preview_created -> canceled should still work")
    memory = memory_for_review(store, review["review_id"])
    require(memory["apply_preview_status"] == "canceled", "canceled preview should sediment into memory")
    require(memory["source_preview_id"] == preview["preview_id"], "canceled preview memory should retain source_preview_id")


def verify_console_ui_static() -> None:
    index = (WORKSPACE_ROOT / "hermes_console" / "index.html").read_text(encoding="utf-8")
    app_js = (WORKSPACE_ROOT / "hermes_console" / "app.js").read_text(encoding="utf-8")
    css = (WORKSPACE_ROOT / "hermes_console" / "style.css").read_text(encoding="utf-8")
    for token in [
        "Failure Memory",
        "Similar Failure Memory",
        "failureMemoryPanel",
        "similarFailureMemoryPanel",
    ]:
        require(token in index, f"Console index missing token: {token}")
    for token in [
        "Phase 8 memory only, no execution.",
        "View Memory Detail",
        "setFailureMemory",
        "renderFailureMemory",
        "renderSimilarFailureMemory",
        "failure_memory.json summary",
    ]:
        require(token in app_js, f"Console JS missing token: {token}")
    for token in [".failure-memory-list", ".failure-memory-row", ".failure-memory-actions"]:
        require(token in css, f"Console CSS missing token: {token}")


def verify_checklist_phase8() -> None:
    checklist_path = WORKSPACE_ROOT / "docs" / "hermes_v2_1_checklist.json"
    payload = json.loads(checklist_path.read_text(encoding="utf-8"))
    for phase in range(1, 9):
        item = next(entry for entry in payload["phases"] if entry["phase"] == phase)
        require(item["status"] == "completed", f"Phase {phase} should be completed")
    phase8 = next(entry for entry in payload["phases"] if entry["phase"] == 8)
    require(phase8["name"] == "Failure Memory Minimal", "Phase 8 checklist name mismatch")
    require("No retry execution" in phase8.get("non_goals", []), "Phase 8 non-goals should preserve no retry execution")
    require("scripts/verify_v2_1_failure_memory.py" in phase8.get("verification", []), "Phase 8 verification script missing")


def verify_phase4_phase5_regressions() -> None:
    for command in [
        ["python", "scripts\\verify_v2_1_failure_review.py"],
        ["python", "scripts\\verify_v2_1_human_review_action.py"],
    ]:
        completed = subprocess.run(command, cwd=str(WORKSPACE_ROOT), capture_output=True, text=True)
        require(completed.returncode == 0, f"{' '.join(command)} failed:\n{completed.stdout}\n{completed.stderr}")


def main() -> int:
    client = TestClient(app)
    store = TaskContextStore(WORKSPACE_ROOT)
    memory_path = store.failure_memory_path()
    had_memory = memory_path.is_file()
    backup = memory_path.read_text(encoding="utf-8") if had_memory else ""
    try:
        verify_append_fifo_update_sources_and_api(client)
        verify_similar_rule_matching_no_execution(client)
        verify_review_candidate_preview_triggers(client)
        verify_canceled_preview_memory()
        verify_console_ui_static()
        verify_checklist_phase8()
        verify_phase4_phase5_regressions()
    finally:
        if had_memory:
            memory_path.parent.mkdir(parents=True, exist_ok=True)
            memory_path.write_text(backup, encoding="utf-8")
        elif memory_path.is_file():
            memory_path.unlink()
    print("[PASS] append failure memory and required schema fields")
    print("[PASS] FIFO keeps only the recent five memory entries")
    print("[PASS] duplicate source failure updates existing memory")
    print("[PASS] source task/review/decision/candidate/preview ids are retained")
    print("[PASS] similar search is rule-based and does not execute")
    print("[PASS] review/candidate/approved preview triggers update failure memory")
    print("[PASS] canceled preview sediments into failure memory")
    print("[PASS] Phase 7 apply preview status logic remains intact")
    print("[PASS] Phase 6 candidate status logic remains intact")
    print("[PASS] Console Failure Memory minimal UI tokens")
    print("[PASS] Phase 4/5 regression scripts pass")
    print("[PASS] V2.1 checklist Phase 8 entry")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
