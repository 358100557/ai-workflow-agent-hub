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
from hermes.schemas.replan_candidate import (
    REPLAN_CANDIDATE_REQUIRED_FIELDS,
    REPLAN_CANDIDATE_RISK_LEVELS,
    REPLAN_CANDIDATE_STATUSES,
    REPLAN_CANDIDATE_TYPES,
)
from hermes.schemas.task_context import TaskContext
from hermes.schemas.task_request import StandardTaskRequest, now_iso
from hermes.task_state import ensure_workspace


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def create_console_context(prefix: str, *, status: str = "failed") -> tuple[TaskContextStore, Path, TaskContext]:
    paths = ensure_workspace(WORKSPACE_DIR)
    store = TaskContextStore(WORKSPACE_ROOT)
    task_id = StandardTaskRequest.generate_task_id(prefix)
    task_dir = WORKSPACE_DIR / "outputs" / task_id
    task = {
        "task_id": task_id,
        "status": status,
        "task_type": "image_generation",
        "type": "image_generation",
        "prompt": f"V2.1 Phase 6 replan candidate verification {prefix}",
        "real_run": False,
        "run_mode": "dry_run",
        "output_dir": str(task_dir),
        "metadata": {"context_dir": str(task_dir), "output_dir": str(task_dir), "provider": "mock"},
        "created_at": now_iso(),
        "updated_at": now_iso(),
    }
    task_path = paths["failed" if status == "failed" else "done"] / f"{task_id}.json"
    write_json(task_path, task)
    write_json(task_dir / "task.json", task)
    context = store.ensure_context_for_legacy_task(task, source="console", task_path=task_path, task_dir=task_dir, output_dir=task_dir, dry_run=True)
    return store, task_dir, context


def add_review_and_decision(
    store: TaskContextStore,
    task_dir: Path,
    context: TaskContext,
    *,
    action: str = "request_retry",
    step_id: str = "step_phase6",
) -> tuple[dict, dict]:
    review = FailureReviewer().review_failure(
        task_id=context.task_id,
        trace_id=context.trace_id,
        plan_id="plan_phase6",
        step_id=step_id,
        error=f"provider failure at {step_id}",
        error_type="provider_error",
        metadata={"source": "verify_v2_1_replan_candidates"},
    )
    store.append_failure_review(task_dir, review)
    decision = {
        "decision_id": f"decision_{step_id}",
        "review_id": review["review_id"],
        "task_id": context.task_id,
        "trace_id": context.trace_id,
        "plan_id": "plan_phase6",
        "step_id": step_id,
        "action": action,
        "reason": f"human requested {action}",
        "operator": "phase6_tester",
        "created_at": now_iso(),
        "metadata": {"review_snapshot": review, "source": "verify_v2_1_replan_candidates"},
    }
    store.append_human_decision_log(task_dir, decision)
    return review, decision


def candidate_payload(
    candidate_id: str,
    review: dict,
    decision: dict,
    *,
    candidate_type: str = "retry_step",
    status: str = "proposed",
) -> dict:
    return {
        "candidate_id": candidate_id,
        "source_review_id": review["review_id"],
        "source_decision_id": decision["decision_id"],
        "task_id": decision["task_id"],
        "trace_id": decision["trace_id"],
        "plan_id": decision["plan_id"],
        "step_id": decision["step_id"],
        "type": candidate_type,
        "status": status,
        "summary": f"{candidate_type} candidate for {decision['step_id']}",
        "reason": decision["reason"],
        "metadata": {"source": "verify_v2_1_replan_candidates"},
    }


def verify_old_context_compatibility() -> None:
    store, task_dir, context = create_console_context("verify_v21_phase6_compat")
    review, decision = add_review_and_decision(store, task_dir, context)
    context_path = task_dir / "context.json"
    payload = json.loads(context_path.read_text(encoding="utf-8"))
    payload.pop("human_decision_log", None)
    payload.pop("replan_candidates", None)
    write_json(context_path, payload)
    loaded = TaskContext.load(context_path)
    require(loaded.human_decision_log == [], "old context without human_decision_log should load with []")
    require(loaded.replan_candidates == [], "old context without replan_candidates should load with []")

    payload["human_decision_log"] = [decision]
    payload["failure_reviews"] = [review]
    payload["replan_candidates"] = [
        {
            "source_review_id": review["review_id"],
            "source_decision_id": decision["decision_id"],
            "type": "retry_step",
            "status": "proposed",
        }
    ]
    write_json(context_path, payload)
    candidates = store.list_replan_candidates(task_dir)
    require(len(candidates) == 1, "old candidate should normalize into one candidate")
    candidate = candidates[0]
    for field in REPLAN_CANDIDATE_REQUIRED_FIELDS:
        require(field in candidate, f"normalized old candidate missing field: {field}")
    require(candidate["source_review_id"] == review["review_id"], "source_review_id should be preserved")
    require(candidate["source_decision_id"] == decision["decision_id"], "source_decision_id should be preserved")


def verify_append_and_schema() -> None:
    store, task_dir, context = create_console_context("verify_v21_phase6_append")
    review, decision = add_review_and_decision(store, task_dir, context)
    first = candidate_payload("candidate_append_first", review, decision, candidate_type="retry_step")
    second = candidate_payload("candidate_append_second", review, decision, candidate_type="replan_step")
    updated = store.append_replan_candidate(task_dir, first)
    require(len(updated.replan_candidates) == 1, "append_replan_candidate should append first candidate")
    updated = store.append_replan_candidate(task_dir, second)
    require(len(updated.replan_candidates) == 2, "append_replan_candidate should append without overwrite")
    require(updated.replan_candidates[0]["candidate_id"] == "candidate_append_first", "first candidate should be retained")
    require(updated.replan_candidates[1]["candidate_id"] == "candidate_append_second", "second candidate should be appended")
    try:
        store.append_replan_candidate(task_dir, first)
    except ValueError as exc:
        require("duplicate" in str(exc), f"duplicate candidate should be explicit: {exc}")
    else:
        raise AssertionError("duplicate candidate_id should be rejected")

    candidate = store.list_replan_candidates(task_dir, candidate_type="retry_step")[0]
    for field in REPLAN_CANDIDATE_REQUIRED_FIELDS:
        require(field in candidate, f"new candidate missing field: {field}")
    require(candidate["type"] in REPLAN_CANDIDATE_TYPES, f"candidate type should be legal: {candidate}")
    require(candidate["status"] in REPLAN_CANDIDATE_STATUSES, f"candidate status should be legal: {candidate}")
    require(candidate["risk_level"] in REPLAN_CANDIDATE_RISK_LEVELS, f"risk_level should be legal: {candidate}")
    require(candidate["created_at"], "created_at should exist")
    require(candidate["updated_at"], "updated_at should exist")


def verify_status_updates_and_no_execution() -> None:
    store, task_dir, context = create_console_context("verify_v21_phase6_status")
    review, decision = add_review_and_decision(store, task_dir, context)
    base_plan = {"plan_id": "plan_phase6_existing", "steps": [{"step_id": "step_phase6", "status": "failed"}]}
    store.write_execution_plan(task_dir, base_plan)
    store.append_replan_candidate(task_dir, candidate_payload("candidate_status_a", review, decision, candidate_type="retry_step"))
    store.append_replan_candidate(task_dir, candidate_payload("candidate_status_b", review, decision, candidate_type="ignore_failure"))
    store.append_replan_candidate(task_dir, candidate_payload("candidate_status_c", review, decision, candidate_type="stop_task"))

    before = store.load_context(task_dir)
    with patch.object(PlanExecutor, "execute_plan", side_effect=AssertionError("PlanExecutor must not be called by Phase 6")):
        with patch.object(HermesPlanner, "create_plan", side_effect=AssertionError("HermesPlanner must not create a new plan in Phase 6")):
            selected = store.update_replan_candidate_status(task_dir, "candidate_status_a", "selected", reason="select for future")
            dismissed_from_proposed = store.update_replan_candidate_status(task_dir, "candidate_status_b", "dismissed", reason="not useful")
            dismissed_from_selected = store.update_replan_candidate_status(task_dir, "candidate_status_a", "dismissed", reason="manual dismissal")
    after = store.load_context(task_dir)
    require(selected["status"] == "selected", "proposed -> selected should succeed")
    require(dismissed_from_proposed["status"] == "dismissed", "proposed -> dismissed should succeed")
    require(dismissed_from_selected["status"] == "dismissed", "selected -> dismissed should succeed")
    require(after.retry_attempts == before.retry_attempts, "status updates should not create retry attempts")
    require(after.execution_plan == before.execution_plan, "status updates should not generate a new plan")

    for status in ("executing", "executed"):
        try:
            store.update_replan_candidate_status(task_dir, "candidate_status_c", status)
        except ValueError as exc:
            require("not allowed" in str(exc) or "unsupported" in str(exc), f"{status} rejection should be explicit: {exc}")
        else:
            raise AssertionError(f"{status} should be rejected")


def verify_source_relation_and_summary() -> None:
    store, task_dir, context = create_console_context("verify_v21_phase6_source")
    review, decision = add_review_and_decision(store, task_dir, context)
    store.append_replan_candidate(task_dir, candidate_payload("candidate_source_ok", review, decision, candidate_type="retry_step"))
    orphan = {
        "candidate_id": "candidate_source_missing",
        "source_review_id": "review_missing",
        "source_decision_id": "decision_missing",
        "task_id": context.task_id,
        "trace_id": context.trace_id,
        "type": "replan_step",
        "status": "proposed",
    }
    store.append_replan_candidate(task_dir, orphan)
    candidates = store.list_replan_candidates(task_dir)
    ok_candidate = next(item for item in candidates if item["candidate_id"] == "candidate_source_ok")
    missing_candidate = next(item for item in candidates if item["candidate_id"] == "candidate_source_missing")
    require(ok_candidate["source_review_id"] == review["review_id"], "candidate should retain source_review_id")
    require(ok_candidate["source_decision_id"] == decision["decision_id"], "candidate should retain source_decision_id")
    require(ok_candidate["metadata"].get("missing_source") is False, "valid source should not be marked missing")
    require(missing_candidate["metadata"].get("missing_source") is True, "missing source should be marked")
    require(missing_candidate["metadata"].get("orphaned") is True, "missing source should be marked orphaned")

    summary = store.summarize_replan_candidates(candidates)
    require(summary["total"] == 2, f"summary total mismatch: {summary}")
    require(summary["by_status"]["proposed"] == 2, f"summary by_status mismatch: {summary}")
    require(summary["by_type"]["retry_step"] == 1, f"summary by_type retry mismatch: {summary}")
    require(summary["proposed_count"] == 2, f"summary proposed_count mismatch: {summary}")


def verify_console_api(client: TestClient) -> None:
    store, task_dir, context = create_console_context("verify_v21_phase6_api")
    review, decision = add_review_and_decision(store, task_dir, context)
    store.append_replan_candidate(task_dir, candidate_payload("candidate_api_a", review, decision, candidate_type="retry_step"))
    store.append_replan_candidate(task_dir, candidate_payload("candidate_api_b", review, decision, candidate_type="replan_step"))

    response = client.get(f"/api/replan-candidates?task_id={context.task_id}")
    require(response.status_code == 200, f"GET /api/replan-candidates failed: {response.text}")
    payload = response.json()
    require(len(payload["candidates"]) == 2, f"GET should return candidates: {payload}")
    require(payload["replan_candidate_summary"]["total"] == 2, f"GET should return summary: {payload}")

    with patch.object(PlanExecutor, "execute_plan", side_effect=AssertionError("PlanExecutor must not be called by API status update")):
        with patch.object(HermesPlanner, "create_plan", side_effect=AssertionError("HermesPlanner must not create plans by API status update")):
            with patch("hermes.hermes_api.get_video_provider", side_effect=AssertionError("Provider must not be called by API status update")):
                with patch("hermes.hermes_api.get_reviewer_provider", side_effect=AssertionError("Reviewer/LLM provider must not be called by API status update")):
                    selected_response = client.post(
                        "/api/replan-candidates/status",
                        json={
                            "task_id": context.task_id,
                            "candidate_id": "candidate_api_a",
                            "status": "selected",
                            "reason": "select for future Phase 7",
                            "operator": "phase6_tester",
                        },
                    )
                    dismissed_response = client.post(
                        "/api/replan-candidates/status",
                        json={
                            "task_id": context.task_id,
                            "candidate_id": "candidate_api_b",
                            "status": "dismissed",
                            "reason": "not needed",
                            "operator": "phase6_tester",
                        },
                    )
    require(selected_response.status_code == 200, f"POST selected failed: {selected_response.text}")
    require(dismissed_response.status_code == 200, f"POST dismissed failed: {dismissed_response.text}")
    require(selected_response.json()["updated_candidate"]["status"] == "selected", "API proposed -> selected should succeed")
    require(dismissed_response.json()["updated_candidate"]["status"] == "dismissed", "API proposed -> dismissed should succeed")
    require(selected_response.json()["retry_executed"] is False, "API status update should not retry")
    require(selected_response.json()["replan_executed"] is False, "API status update should not replan")

    for status in ("executing", "executed"):
        rejected = client.post(
            "/api/replan-candidates/status",
            json={"task_id": context.task_id, "candidate_id": "candidate_api_a", "status": status},
        )
        require(rejected.status_code in {400, 409}, f"{status} should be rejected: {rejected.text}")

    task_response = client.get(f"/api/tasks/{context.task_id}")
    require(task_response.status_code == 200, f"task detail failed: {task_response.text}")
    task = task_response.json()["task"]
    require("replan_candidates" in task, "task detail should expose replan_candidates")
    require("replan_candidate_summary" in task, "task detail should expose replan_candidate_summary")


def verify_console_ui_static() -> None:
    index = (WORKSPACE_ROOT / "hermes_console" / "index.html").read_text(encoding="utf-8")
    app_js = (WORKSPACE_ROOT / "hermes_console" / "app.js").read_text(encoding="utf-8")
    css = (WORKSPACE_ROOT / "hermes_console" / "style.css").read_text(encoding="utf-8")
    for token in [
        "replanCandidatePanel",
        "replanCandidateSortSelect",
        "replanCandidateStatusFilter",
        "replanCandidateTypeFilter",
        "replanCandidateRiskFilter",
        "replanCandidateSearchInput",
        "Failure Reviews",
        "failureReviewPanel",
    ]:
        require(token in index, f"Console index missing token: {token}")
    for token in [
        "function renderReplanCandidates",
        "function submitReplanCandidateStatus",
        "/api/replan-candidates/status",
        "Mark Selected",
        "Dismiss",
        "function renderFailureReviews",
        "submitFailureReviewAction",
    ]:
        require(token in app_js, f"Console JS missing token: {token}")
    for token in [".replan-candidate-list", ".replan-candidate-controls", ".replan-candidate-row", ".failure-review-list"]:
        require(token in css, f"Console CSS missing token: {token}")

    completed = subprocess.run(
        ["node", "--check", "hermes_console\\app.js"],
        cwd=str(WORKSPACE_ROOT),
        capture_output=True,
        text=True,
    )
    require(completed.returncode == 0, f"node --check failed: {completed.stderr or completed.stdout}")


def verify_checklist_phase6() -> None:
    checklist_path = WORKSPACE_ROOT / "docs" / "hermes_v2_1_checklist.json"
    payload = json.loads(checklist_path.read_text(encoding="utf-8"))
    for phase in (1, 2, 3, 4, 5, 6, 7):
        item = next(entry for entry in payload["phases"] if entry["phase"] == phase)
        require(item["status"] == "completed", f"Phase {phase} should be completed")
    later_phases = [item for item in payload["phases"] if item["phase"] > 7]
    require(later_phases, "Phase 8+ entry should exist")
    require(all(item["status"] in {"pending", "completed"} for item in later_phases), "Phase 8+ should not regress")


def main() -> int:
    client = TestClient(app)
    verify_old_context_compatibility()
    verify_append_and_schema()
    verify_status_updates_and_no_execution()
    verify_source_relation_and_summary()
    verify_console_api(client)
    verify_console_ui_static()
    verify_checklist_phase6()
    print("[PASS] old context compatibility and old candidate normalization")
    print("[PASS] append_replan_candidate appends without overwrite and rejects duplicates")
    print("[PASS] candidate schema fields, type/status/risk, and timestamps")
    print("[PASS] proposed/selected/dismissed status transitions and execution statuses rejected")
    print("[PASS] no PlanExecutor, Provider, LLM, retry, replan, or new plan during status management")
    print("[PASS] source review/decision relation retained and missing sources marked")
    print("[PASS] replan candidate summary")
    print("[PASS] Console API GET/POST replan candidates")
    print("[PASS] Console UI Replan Candidates panel and Phase 4/5 UI tokens")
    print("[PASS] V2.1 checklist Phase 6 entry")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
