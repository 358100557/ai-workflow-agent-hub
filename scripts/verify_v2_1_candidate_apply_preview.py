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
        "prompt": f"V2.1 Phase 7 candidate apply preview verification {prefix}",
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


def add_review_decision_candidate(
    store: TaskContextStore,
    task_dir: Path,
    context: TaskContext,
    *,
    candidate_id: str,
    status: str,
    candidate_type: str = "retry_step",
    step_id: str = "step_phase7",
    candidate_task_id: str | None = None,
) -> tuple[dict, dict, dict]:
    review = FailureReviewer().review_failure(
        task_id=context.task_id,
        trace_id=context.trace_id,
        plan_id="plan_phase7",
        step_id=step_id,
        error=f"provider failure at {step_id}",
        error_type="provider_error",
        metadata={"source": "verify_v2_1_candidate_apply_preview"},
    )
    store.append_failure_review(task_dir, review)
    decision = {
        "decision_id": f"decision_{candidate_id}",
        "review_id": review["review_id"],
        "task_id": context.task_id,
        "trace_id": context.trace_id,
        "plan_id": "plan_phase7",
        "step_id": step_id,
        "action": "request_retry" if candidate_type == "retry_step" else "request_replan",
        "reason": f"human selected {candidate_type}",
        "operator": "phase7_tester",
        "created_at": now_iso(),
        "metadata": {"review_snapshot": review, "source": "verify_v2_1_candidate_apply_preview"},
    }
    store.append_human_decision_log(task_dir, decision)
    candidate = {
        "candidate_id": candidate_id,
        "source_review_id": review["review_id"],
        "source_decision_id": decision["decision_id"],
        "task_id": candidate_task_id or context.task_id,
        "trace_id": context.trace_id,
        "plan_id": "plan_phase7",
        "step_id": step_id,
        "type": candidate_type,
        "status": status,
        "summary": f"{candidate_type} preview candidate",
        "reason": decision["reason"],
        "metadata": {"source": "verify_v2_1_candidate_apply_preview"},
    }
    store.append_replan_candidate(task_dir, candidate)
    return review, decision, candidate


def assert_no_execution_boundary(callback):
    with patch.object(PlanExecutor, "execute_plan", side_effect=AssertionError("PlanExecutor must not be called by Phase 7 preview")):
        with patch.object(HermesPlanner, "create_plan", side_effect=AssertionError("LLM/new plan generation must not happen in Phase 7 preview")):
            with patch("hermes.hermes_api.get_video_provider", side_effect=AssertionError("Provider must not be called by Phase 7 preview")):
                with patch("hermes.hermes_api.get_reviewer_provider", side_effect=AssertionError("LLM/reviewer provider must not be called by Phase 7 preview")):
                    return callback()


def verify_selected_candidate_can_generate_preview() -> tuple[TaskContextStore, Path, TaskContext, dict, dict, dict]:
    store, task_dir, context = create_console_context("verify_v21_phase7_selected")
    review, decision, candidate = add_review_decision_candidate(
        store,
        task_dir,
        context,
        candidate_id="candidate_phase7_selected",
        status="selected",
        candidate_type="retry_step",
    )
    before = store.load_context(task_dir)

    preview = assert_no_execution_boundary(
        lambda: store.create_candidate_apply_preview_for_candidate(
            task_dir,
            "candidate_phase7_selected",
            reason="preview selected candidate",
            operator="phase7_tester",
        )
    )
    after = store.load_context(task_dir)
    for field in CANDIDATE_APPLY_PREVIEW_REQUIRED_FIELDS:
        require(field in preview, f"preview missing field: {field}")
    require(preview["execution_allowed"] is False, "execution_allowed must always be false")
    require(preview["status"] == "preview_created", f"preview status mismatch: {preview}")
    require(preview["candidate_id"] == "candidate_phase7_selected", "preview candidate_id mismatch")
    require(preview["source_task_id"] == context.task_id, "preview source_task_id mismatch")
    require(preview["source_review_id"] == review["review_id"], "preview source_review_id mismatch")
    require(preview["source_decision_id"] == decision["decision_id"], "preview source_decision_id mismatch")
    require(preview["trace_id"] == context.trace_id, "preview trace_id mismatch")
    require(preview["plan_id"] == "plan_phase7", "preview plan_id mismatch")
    require(preview["step_id"] == "step_phase7", "preview step_id mismatch")
    require(after.retry_attempts == before.retry_attempts, "preview creation must not create retry attempts")
    require(after.execution_plan == before.execution_plan, "preview creation must not create or change execution_plan")
    preview_path = task_dir / "candidate_apply_previews" / preview["preview_id"] / "apply_preview.json"
    require(preview_path.is_file(), f"apply_preview.json artifact missing: {preview_path}")
    return store, task_dir, context, review, decision, preview


def verify_non_selected_candidates_rejected() -> None:
    store, task_dir, context = create_console_context("verify_v21_phase7_reject")
    add_review_decision_candidate(store, task_dir, context, candidate_id="candidate_phase7_proposed", status="proposed")
    add_review_decision_candidate(store, task_dir, context, candidate_id="candidate_phase7_dismissed", status="dismissed", step_id="step_phase7_dismissed")
    for candidate_id in ("candidate_phase7_proposed", "candidate_phase7_dismissed"):
        try:
            store.create_candidate_apply_preview_for_candidate(task_dir, candidate_id)
        except ValueError as exc:
            require("candidate_not_selected" in str(exc), f"non-selected rejection should be explicit: {exc}")
        else:
            raise AssertionError(f"{candidate_id} should not generate apply preview")


def verify_preview_status_updates_only() -> None:
    store, task_dir, context, _review, _decision, preview = verify_selected_candidate_can_generate_preview()
    before = store.load_context(task_dir)
    approved = assert_no_execution_boundary(
        lambda: store.update_candidate_apply_preview_status(
            task_dir,
            preview["preview_id"],
            "approved",
            reason="manual preview approval",
            operator="phase7_tester",
        )
    )
    after = store.load_context(task_dir)
    require(approved["status"] == "approved", "preview_created -> approved should succeed")
    require(approved["execution_allowed"] is False, "approved preview still must not allow execution")
    require(after.retry_attempts == before.retry_attempts, "approve must not create retry attempts")
    require(after.execution_plan == before.execution_plan, "approve must not create or change execution_plan")

    try:
        store.update_candidate_apply_preview_status(task_dir, preview["preview_id"], "canceled")
    except ValueError as exc:
        require("terminal" in str(exc), f"approved preview should be terminal: {exc}")
    else:
        raise AssertionError("approved preview should not be mutable")

    store2, task_dir2, context2 = create_console_context("verify_v21_phase7_cancel")
    add_review_decision_candidate(store2, task_dir2, context2, candidate_id="candidate_phase7_cancel", status="selected")
    cancel_preview = store2.create_candidate_apply_preview_for_candidate(task_dir2, "candidate_phase7_cancel")
    canceled = assert_no_execution_boundary(lambda: store2.update_candidate_apply_preview_status(task_dir2, cancel_preview["preview_id"], "canceled"))
    require(canceled["status"] == "canceled", "preview_created -> canceled should succeed")
    for status in ("running", "executed", "failed", "applied"):
        try:
            store2.update_candidate_apply_preview_status(task_dir2, cancel_preview["preview_id"], status)
        except ValueError as exc:
            require("not allowed" in str(exc) or "terminal" in str(exc), f"{status} rejection should be explicit: {exc}")
        else:
            raise AssertionError(f"{status} should be rejected")


def verify_console_api(client: TestClient) -> None:
    store, task_dir, context = create_console_context("verify_v21_phase7_api")
    add_review_decision_candidate(store, task_dir, context, candidate_id="candidate_phase7_api_selected", status="selected")
    add_review_decision_candidate(store, task_dir, context, candidate_id="candidate_phase7_api_proposed", status="proposed", step_id="step_phase7_api_proposed")

    created = assert_no_execution_boundary(
        lambda: client.post(
            "/api/candidate-apply-previews/create",
            json={
                "task_id": context.task_id,
                "candidate_id": "candidate_phase7_api_selected",
                "reason": "api preview",
                "operator": "phase7_tester",
            },
        )
    )
    require(created.status_code == 200, f"API create selected preview failed: {created.text}")
    payload = created.json()
    preview = payload["preview"]
    require(preview["execution_allowed"] is False, "API preview execution_allowed should be false")
    require(payload["retry_executed"] is False and payload["replan_executed"] is False, "API create should not execute")

    rejected = client.post(
        "/api/candidate-apply-previews/create",
        json={"task_id": context.task_id, "candidate_id": "candidate_phase7_api_proposed"},
    )
    require(rejected.status_code in {400, 409}, f"API proposed candidate should be rejected: {rejected.text}")

    listed = client.get(f"/api/candidate-apply-previews?task_id={context.task_id}&candidate_id=candidate_phase7_api_selected")
    require(listed.status_code == 200, f"API list previews failed: {listed.text}")
    require(len(listed.json()["previews"]) == 1, f"API list should return preview: {listed.json()}")

    approved = assert_no_execution_boundary(
        lambda: client.post(
            "/api/candidate-apply-previews/status",
            json={
                "task_id": context.task_id,
                "preview_id": preview["preview_id"],
                "status": "approved",
                "reason": "api approve",
                "operator": "phase7_tester",
            },
        )
    )
    require(approved.status_code == 200, f"API approve preview failed: {approved.text}")
    require(approved.json()["preview"]["status"] == "approved", "API approve status mismatch")
    require(approved.json()["execution_allowed"] is False, "API approve should not allow execution")


def verify_api_lookup_uses_current_context_candidates(client: TestClient) -> None:
    store, task_dir, context = create_console_context("verify_v21_phase7_lookup")
    review, decision, _candidate = add_review_decision_candidate(
        store,
        task_dir,
        context,
        candidate_id="candidate_phase7_lookup_selected",
        status="selected",
        candidate_task_id="source_task_id_that_is_not_the_context_dir",
        step_id="step_phase7_lookup",
    )
    created = assert_no_execution_boundary(
        lambda: client.post(
            "/api/candidate-apply-previews/create",
            json={
                "task_id": context.task_id,
                "candidate_id": "candidate_phase7_lookup_selected",
                "trace_id": context.trace_id,
                "source_review_id": review["review_id"],
                "source_decision_id": decision["decision_id"],
                "plan_id": "plan_phase7",
                "step_id": "step_phase7_lookup",
                "reason": "api lookup should use current TaskContext replan_candidates",
                "operator": "phase7_tester",
            },
        )
    )
    require(created.status_code == 200, f"API create should not return Not Found for real context candidate: {created.text}")
    created_payload = created.json()
    preview = created_payload["preview"]
    require(preview["candidate_id"] == "candidate_phase7_lookup_selected", "lookup preview candidate_id mismatch")
    require(preview["source_task_id"] == "source_task_id_that_is_not_the_context_dir", "preview should preserve candidate source task_id")
    require(preview["execution_allowed"] is False, "lookup preview execution_allowed should be false")

    after = store.load_context(task_dir)
    require(len(after.candidate_apply_previews) == 1, "preview should be written into candidate_apply_previews")
    preview_path = task_dir / "candidate_apply_previews" / preview["preview_id"] / "apply_preview.json"
    require(preview_path.is_file(), f"apply_preview.json should exist: {preview_path}")

    fallback = assert_no_execution_boundary(
        lambda: client.post(
            "/api/candidate-apply-previews/create",
            json={
                "task_id": "missing_context_for_phase7_lookup",
                "candidate_id": "candidate_phase7_lookup_selected",
                "trace_id": context.trace_id,
                "source_review_id": review["review_id"],
                "source_decision_id": decision["decision_id"],
                "plan_id": "plan_phase7",
                "step_id": "step_phase7_lookup",
                "reason": "fallback lookup should find existing TaskContext candidate",
                "operator": "phase7_tester",
            },
        )
    )
    require(fallback.status_code == 200, f"fallback lookup should not return vague Not Found: {fallback.text}")
    require(fallback.json()["preview"]["execution_allowed"] is False, "fallback preview execution_allowed should be false")

    missing_candidate = client.post(
        "/api/candidate-apply-previews/create",
        json={
            "task_id": context.task_id,
            "candidate_id": "candidate_phase7_lookup_missing",
            "trace_id": context.trace_id,
            "source_review_id": review["review_id"],
            "source_decision_id": decision["decision_id"],
        },
    )
    require(missing_candidate.status_code == 404, f"missing candidate should be a diagnostic 404: {missing_candidate.text}")
    require("candidate_not_found" in missing_candidate.text, f"missing candidate error should be diagnostic: {missing_candidate.text}")
    require(missing_candidate.text.strip() != '{"detail":"Not Found"}', "missing candidate must not return vague Not Found")


def verify_phase6_candidate_logic_still_valid() -> None:
    store, task_dir, context = create_console_context("verify_v21_phase7_phase6")
    add_review_decision_candidate(store, task_dir, context, candidate_id="candidate_phase7_phase6", status="proposed")
    selected = store.update_replan_candidate_status(task_dir, "candidate_phase7_phase6", "selected")
    require(selected["status"] == "selected", "Phase 6 proposed -> selected should still work")
    dismissed = store.update_replan_candidate_status(task_dir, "candidate_phase7_phase6", "dismissed")
    require(dismissed["status"] == "dismissed", "Phase 6 selected -> dismissed should still work")
    try:
        store.update_replan_candidate_status(task_dir, "candidate_phase7_phase6", "executed")
    except ValueError as exc:
        require("not allowed" in str(exc) or "unsupported" in str(exc), f"executed rejection should remain explicit: {exc}")
    else:
        raise AssertionError("Phase 6 must still reject execution candidate statuses")


def verify_console_ui_static() -> None:
    app_js = (WORKSPACE_ROOT / "hermes_console" / "app.js").read_text(encoding="utf-8")
    for token in [
        "Generate Apply Preview",
        "View Apply Preview",
        "Approve Preview",
        "Cancel Preview",
        "Phase 7 preview only, no execution.",
        "apply_preview.json:",
        "upsertCandidateApplyPreview",
        "refreshCandidateApplyPreviewsForCandidate",
        "Apply preview create failed",
        "Apply preview status update failed",
        "contextIdForCandidate",
        "source_review_id: candidate.source_review_id",
        "source_decision_id: candidate.source_decision_id",
        "/api/candidate-apply-previews/create",
        "/api/candidate-apply-previews/status",
        "function renderFailureReviews",
        "submitFailureReviewAction",
        "function renderReplanCandidates",
    ]:
        require(token in app_js, f"Console UI token missing: {token}")


def verify_checklist_phase7() -> None:
    checklist_path = WORKSPACE_ROOT / "docs" / "hermes_v2_1_checklist.json"
    payload = json.loads(checklist_path.read_text(encoding="utf-8"))
    for phase in (1, 2, 3, 4, 5, 6, 7):
        item = next(entry for entry in payload["phases"] if entry["phase"] == phase)
        require(item["status"] == "completed", f"Phase {phase} should be completed")
    phase7 = next(entry for entry in payload["phases"] if entry["phase"] == 7)
    require("No retry execution" in phase7.get("non_goals", []), "Phase 7 non-goals should record no retry execution")
    later_phases = [item for item in payload["phases"] if item["phase"] > 7]
    require(later_phases and all(item["status"] in {"pending", "completed"} for item in later_phases), "Phase 8+ should not regress")


def verify_phase4_phase5_regressions() -> None:
    commands = [
        ["python", "scripts\\verify_v2_1_console_ui_failure_review.py"],
        ["python", "scripts\\verify_v2_1_human_review_action.py"],
    ]
    for command in commands:
        completed = subprocess.run(command, cwd=str(WORKSPACE_ROOT), capture_output=True, text=True)
        require(completed.returncode == 0, f"{' '.join(command)} failed:\n{completed.stdout}\n{completed.stderr}")


def main() -> int:
    client = TestClient(app)
    verify_selected_candidate_can_generate_preview()
    verify_non_selected_candidates_rejected()
    verify_preview_status_updates_only()
    verify_console_api(client)
    verify_api_lookup_uses_current_context_candidates(client)
    verify_phase6_candidate_logic_still_valid()
    verify_console_ui_static()
    verify_checklist_phase7()
    verify_phase4_phase5_regressions()
    print("[PASS] selected candidate can generate apply preview")
    print("[PASS] proposed/dismissed candidates cannot generate apply preview")
    print("[PASS] preview generation preserves source relationship and execution_allowed false")
    print("[PASS] approve/cancel update preview status only without execution")
    print("[PASS] API list/create/status candidate apply previews")
    print("[PASS] API create lookup uses real TaskContext replan_candidates and diagnostic errors")
    print("[PASS] Phase 6 candidate status logic remains intact")
    print("[PASS] Console minimal preview controls and no-execution notice")
    print("[PASS] Phase 4/5 regressions invoked from Phase 7 verification")
    print("[PASS] V2.1 checklist Phase 7 entry")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
