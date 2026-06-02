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

from hermes.executor.plan_executor import PlanExecutor
from hermes.hermes_api import app
from hermes.planner.planner import HermesPlanner
from hermes.store.golden_memory_store import GoldenMemoryStore


GOLDEN_MEMORY_PATH = WORKSPACE_ROOT / "data" / "golden_memory.json"


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def source_ref(task_id: str, review_id: str, source_type: str = "failure_review") -> dict:
    return {
        "source_task_id": task_id,
        "source_review_id": review_id,
        "source_failure_memory_id": f"failure_memory_{task_id}_{review_id}",
        "source_type": source_type,
    }


def match_condition(step_id: str = "step_phase9b", error_type: str = "provider_error") -> dict:
    return {
        "logic": "all",
        "conditions": [
            {"field": "step_id", "operator": "equals", "value": step_id},
            {"field": "error_type", "operator": "in", "value": [error_type, "timeout"]},
        ],
    }


def draft_payload(
    title: str,
    *,
    task_id: str = "task_phase9b",
    review_id: str = "review_phase9b",
    source_type: str = "failure_review",
    pinned: bool = False,
) -> dict:
    return {
        "title": title,
        "problem_pattern": "A reviewed failure pattern that should become a manual best practice.",
        "root_cause": "The recovery path required human confirmation before reuse.",
        "recommended_practice": "Keep the practice as a Golden Memory reference only.",
        "avoid_next_time": "Do not trigger retry, replan, provider calls, or direct apply from Golden Memory.",
        "tags": ["phase9b", "console", "manual"],
        "scope": "console_management",
        "match_condition": match_condition(),
        "source_refs": [source_ref(task_id, review_id, source_type)],
        "pinned": pinned,
    }


class GoldenMemoryFileBackup:
    def __init__(self, path: Path) -> None:
        self.path = path
        self.original = path.read_bytes() if path.is_file() else None

    def reset(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps({"schema_version": "1.0", "entries": []}, indent=2), encoding="utf-8")

    def restore(self) -> None:
        if self.original is None:
            if self.path.is_file():
                self.path.unlink()
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_bytes(self.original)


def assert_no_execution_boundary(callback):
    with patch.object(PlanExecutor, "execute_plan", side_effect=AssertionError("PlanExecutor must not be called by Phase 9B Golden Memory API")):
        with patch.object(HermesPlanner, "create_plan", side_effect=AssertionError("LLM/new plan generation must not happen in Phase 9B Golden Memory API")):
            with patch("hermes.hermes_api.get_video_provider", side_effect=AssertionError("Provider must not be called by Phase 9B Golden Memory API")):
                with patch("hermes.hermes_api.get_reviewer_provider", side_effect=AssertionError("Reviewer/LLM provider must not be called by Phase 9B Golden Memory API")):
                    return callback()


def verify_api_list_detail_update_approve_deprecate(client: TestClient) -> None:
    store = GoldenMemoryStore(project_root=WORKSPACE_ROOT)
    draft = store.create_draft(draft_payload("Phase 9B Draft", pinned=True))["entry"]

    listed = assert_no_execution_boundary(lambda: client.get("/api/golden-memory"))
    require(listed.status_code == 200, listed.text)
    listed_payload = listed.json()
    require(listed_payload["count"] == 1, f"list should return one entry: {listed_payload}")
    require(listed_payload["entries"][0]["id"] == draft["id"], "list should include the created draft")
    require(listed_payload["entries"][0]["pinned"] is True, "list should return pinned")
    require(listed_payload["entries"][0]["source_refs"][0]["source_task_id"] == "task_phase9b", "list should return source_refs")
    require(listed_payload["entries"][0]["match_condition"]["logic"] == "all", "list should return match_condition")
    require(listed_payload["memory_only"] is True and listed_payload["execution_allowed"] is False, "list should be memory-only")

    pinned = client.get("/api/golden-memory?pinned=true")
    require(pinned.status_code == 200 and pinned.json()["count"] == 1, "pinned filter should return pinned entries")
    drafts = client.get("/api/golden-memory?status=draft")
    require(drafts.status_code == 200 and drafts.json()["count"] == 1, "draft filter should return draft entries")

    detail = assert_no_execution_boundary(lambda: client.get(f"/api/golden-memory/{draft['id']}"))
    require(detail.status_code == 200, detail.text)
    detail_entry = detail.json()["entry"]
    require(detail_entry["id"] == draft["id"], "detail should return requested entry")
    require(detail_entry["source_refs"][0]["source_review_id"] == "review_phase9b", "detail should return source_refs")
    require(detail_entry["match_condition"]["conditions"][0]["field"] == "step_id", "detail should return match_condition conditions")

    updated_response = assert_no_execution_boundary(
        lambda: client.patch(
            f"/api/golden-memory/{draft['id']}/draft",
            json={
                "title": "Phase 9B Draft Updated",
                "recommended_practice": "Updated by Console draft save.",
                "tags": ["phase9b", "updated"],
                "scope": "console_management_updated",
                "match_condition": match_condition(step_id="step_phase9b_updated"),
                "pinned": False,
            },
        )
    )
    require(updated_response.status_code == 200, updated_response.text)
    updated = updated_response.json()["entry"]
    require(updated["title"] == "Phase 9B Draft Updated", "update_draft should change editable title")
    require(updated["recommended_practice"] == "Updated by Console draft save.", "update_draft should change editable content")
    require(updated["pinned"] is False, "update_draft should update pinned")
    require(updated["source_refs"][0]["source_task_id"] == "task_phase9b", "update_draft should retain source_refs")

    approved_response = assert_no_execution_boundary(lambda: client.post(f"/api/golden-memory/{draft['id']}/approve"))
    require(approved_response.status_code == 200, approved_response.text)
    approved_payload = approved_response.json()
    approved = approved_payload["entry"]
    require(approved["status"] == "approved", "draft should approve")
    require(approved["human_approved"] is True, "approved should set human_approved")
    require(approved["confidence"] == "human_confirmed", "approved should set human_confirmed")
    require(bool(approved["approved_at"]), "approved_at should be set")
    require("limit_warning" in approved_payload, "approve should return limit_warning")
    require(approved_payload["execution_performed"] is False, "approve should not execute")

    approve_again = client.post(f"/api/golden-memory/{draft['id']}/approve")
    require(approve_again.status_code == 409, f"non-draft approve should fail: {approve_again.text}")

    empty_deprecate = client.post(f"/api/golden-memory/{draft['id']}/deprecate", json={"deprecated_reason": ""})
    require(empty_deprecate.status_code == 400, f"empty deprecated_reason should fail: {empty_deprecate.text}")

    deprecated_response = assert_no_execution_boundary(
        lambda: client.post(
            f"/api/golden-memory/{draft['id']}/deprecate",
            json={"deprecated_reason": "Phase 9B verification deprecate"},
        )
    )
    require(deprecated_response.status_code == 200, deprecated_response.text)
    deprecated = deprecated_response.json()["entry"]
    require(deprecated["status"] == "deprecated", "approved should deprecate")
    require(deprecated["deprecated_reason"] == "Phase 9B verification deprecate", "deprecated_reason should be retained")
    require(bool(deprecated["deprecated_at"]), "deprecated_at should be set")

    deprecated_approve = client.post(f"/api/golden-memory/{draft['id']}/approve")
    require(deprecated_approve.status_code == 409, f"deprecated cannot approve: {deprecated_approve.text}")


def verify_limit_warning_from_api(client: TestClient) -> None:
    store = GoldenMemoryStore(project_root=WORKSPACE_ROOT)
    for index in range(19):
        draft = store.create_draft(
            draft_payload(
                f"Limit approved {index}",
                task_id=f"task_phase9b_limit_{index}",
                review_id=f"review_phase9b_limit_{index}",
                source_type="manual",
            )
        )["entry"]
        store.approve_draft(draft["id"])

    twentieth = store.create_draft(
        draft_payload(
            "Limit approved 20",
            task_id="task_phase9b_limit_20",
            review_id="review_phase9b_limit_20",
            source_type="manual",
        )
    )["entry"]
    response = assert_no_execution_boundary(lambda: client.post(f"/api/golden-memory/{twentieth['id']}/approve"))
    require(response.status_code == 200, response.text)
    warning = response.json()["limit_warning"]
    require(warning["limit_reached"] is True, f"20 approved entries should return warning: {warning}")
    require(warning["approved_count"] == 20, f"approved_count should be 20: {warning}")
    require("Consider merging or deprecating" in warning["message"], "limit_warning should include message")
    require(len(store.list_memories(status="approved")) == 20, "limit_warning must not auto-delete memories")


def verify_console_static_surface() -> None:
    index_html = (WORKSPACE_ROOT / "hermes_console" / "index.html").read_text(encoding="utf-8")
    app_js = (WORKSPACE_ROOT / "hermes_console" / "app.js").read_text(encoding="utf-8")
    css = (WORKSPACE_ROOT / "hermes_console" / "style.css").read_text(encoding="utf-8")
    for token in [
        "Golden Memory",
        "goldenMemoryPanel",
        "goldenMemoryDetailPanel",
        "goldenMemoryStatusFilter",
        "Human-approved best practice library",
        "Phase 9B management only, no execution",
    ]:
        require(token in index_html or token in app_js, f"Console missing Golden Memory token: {token}")
    for token in [
        "loadGoldenMemoryList",
        "renderGoldenMemoryDetail",
        "saveGoldenMemoryDraft",
        "submitGoldenMemoryApprove",
        "submitGoldenMemoryDeprecate",
        "/api/golden-memory",
        "Source link pending",
        "Source archived",
    ]:
        require(token in app_js, f"app.js missing Golden Memory behavior: {token}")
    for token in [".golden-memory-list", ".golden-memory-row", ".golden-memory-detail", ".golden-memory-row.deprecated"]:
        require(token in css, f"style.css missing Golden Memory style: {token}")


def verify_api_source_isolation() -> None:
    api_source = (WORKSPACE_ROOT / "hermes" / "hermes_api.py").read_text(encoding="utf-8")
    start = api_source.index('@app.get("/api/golden-memory")')
    end = api_source.index('@app.get("/api/providers/video")')
    golden_api_source = api_source[start:end]
    forbidden = [
        "get_video_provider(",
        "get_reviewer_provider(",
        "PlanExecutor",
        "ProviderExecutor",
        "ApplyPreviewGenerator",
        "build_candidate_apply_preview",
        "create_candidate_apply_preview_for_candidate",
        "execute_plan(",
        "retryTask",
        "Direct Apply",
    ]
    for token in forbidden:
        require(token not in golden_api_source, f"Golden Memory API must not call execution component: {token}")
    require("_golden_memory_store()" in golden_api_source, "Golden Memory API should call the GoldenMemoryStore helper")


def verify_regressions() -> None:
    commands = [
        ["python", "scripts\\verify_v2_1_golden_memory.py"],
        ["python", "scripts\\verify_v2_1_failure_memory.py"],
        ["python", "scripts\\verify_v2_1_candidate_apply_preview.py"],
    ]
    for command in commands:
        completed = subprocess.run(command, cwd=str(WORKSPACE_ROOT), capture_output=True, text=True)
        require(completed.returncode == 0, f"{' '.join(command)} failed:\n{completed.stdout}\n{completed.stderr}")


def main() -> int:
    backup = GoldenMemoryFileBackup(GOLDEN_MEMORY_PATH)
    try:
        backup.reset()
        client = TestClient(app)
        verify_api_list_detail_update_approve_deprecate(client)
        backup.reset()
        verify_limit_warning_from_api(client)
    finally:
        backup.restore()

    verify_console_static_surface()
    verify_api_source_isolation()
    verify_regressions()
    print("[PASS] Golden Memory API lists entries and returns pinned/source_refs/match_condition")
    print("[PASS] Golden Memory API gets detail and updates draft through update_draft")
    print("[PASS] Draft approve, non-draft approve rejection, deprecate reason validation, and deprecated lockout pass")
    print("[PASS] approve returns limit_warning at 20 approved without auto-delete")
    print("[PASS] Console includes Golden Memory entry, list, detail, edit, approve, deprecate, and source placeholders")
    print("[PASS] Golden Memory API source and guarded calls avoid LLM/Provider/PlanExecutor/ApplyPreviewGenerator")
    print("[PASS] Phase 9A, Phase 8 Failure Memory, and Phase 7 Apply Preview regressions pass")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
