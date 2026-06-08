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


FIXTURE_PATH = WORKSPACE_ROOT / "data" / "demo" / "hermes_v2_1_demo_fixture.json"
SEED_SCRIPT = WORKSPACE_ROOT / "scripts" / "seed_v2_1_demo_fixture.py"
GOLDEN_MEMORY_PATH = WORKSPACE_ROOT / "data" / "golden_memory.json"
FAILURE_MEMORY_PATH = WORKSPACE_ROOT / "hermes_workspace" / "failure_memory.json"
OUTPUT_DIR = WORKSPACE_ROOT / "hermes_workspace" / "outputs" / "demo_task_001"
TASK_PATH = WORKSPACE_ROOT / "hermes_workspace" / "inbox" / "demo_task_001.json"
BACKUP_DIR = WORKSPACE_ROOT / "hermes_workspace" / "demo_backups"


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def load_json(path: Path) -> dict:
    payload = json.loads(path.read_text(encoding="utf-8"))
    require(isinstance(payload, dict), f"JSON must be an object: {path}")
    return payload


def run_command(command: list[str]) -> subprocess.CompletedProcess[str]:
    completed = subprocess.run(command, cwd=str(WORKSPACE_ROOT), capture_output=True, text=True)
    require(completed.returncode == 0, f"{' '.join(command)} failed:\n{completed.stdout}\n{completed.stderr}")
    return completed


def seed_demo_fixture() -> None:
    first = run_command([sys.executable, "scripts\\seed_v2_1_demo_fixture.py"])
    second = run_command([sys.executable, "scripts\\seed_v2_1_demo_fixture.py"])
    require("demo_task_001" in first.stdout and "demo_task_001" in second.stdout, "seed should print demo ids on repeated runs")


def fixture() -> dict:
    return load_json(FIXTURE_PATH)


def demo_ids() -> dict:
    ids = fixture().get("demo_ids")
    require(isinstance(ids, dict), "fixture demo_ids must be present")
    return ids


def verify_demo_task_plan_preview_review_memory() -> None:
    ids = demo_ids()
    require(TASK_PATH.is_file(), "demo task must exist in hermes_workspace/inbox")
    task = load_json(TASK_PATH)
    require(task["task_id"] == ids["task_id"], "demo task id should match fixture")
    require(task["dry_run"] is True and task["real_run"] is False, "demo task should be dry-run only")

    plan_path = OUTPUT_DIR / "execution_plan.json"
    context_path = OUTPUT_DIR / "context.json"
    preview_path = OUTPUT_DIR / "candidate_apply_previews" / ids["preview_id"] / "apply_preview.json"
    require(plan_path.is_file(), "demo plan must exist")
    require(context_path.is_file(), "demo context must exist")
    require(preview_path.is_file(), "demo apply preview must exist")
    plan = load_json(plan_path)
    context = load_json(context_path)
    preview = load_json(preview_path)
    require(plan["plan_id"] == ids["plan_id"], "demo plan id should match fixture")
    require(len(plan.get("steps", [])) >= 5, "demo plan should include at least five steps")
    require(preview["execution_allowed"] is False, "demo apply preview execution_allowed must be false")
    require(preview["preview_id"] == ids["preview_id"], "demo preview id should match fixture")

    human_reviews = context.get("human_decision_log") if isinstance(context.get("human_decision_log"), list) else []
    failure_reviews = context.get("failure_reviews") if isinstance(context.get("failure_reviews"), list) else []
    previews = context.get("candidate_apply_previews") if isinstance(context.get("candidate_apply_previews"), list) else []
    require(any(item.get("review_id") == ids["human_review_id"] for item in human_reviews), "demo human review must exist")
    require(any(item.get("review_id") == ids["failure_review_id"] for item in failure_reviews), "demo failure review must exist")
    require(any(item.get("preview_id") == ids["preview_id"] and item.get("execution_allowed") is False for item in previews), "demo preview should exist in context")

    client = TestClient(app)
    listed = client.get("/api/tasks")
    require(listed.status_code == 200, listed.text)
    require(any(item.get("task_id") == ids["task_id"] for item in listed.json().get("tasks", [])), "Console API should list demo task")
    detail = client.get(f"/api/tasks/{ids['task_id']}")
    require(detail.status_code == 200, detail.text)
    task_detail = detail.json()["task"]
    require(any(item.get("review_id") == ids["failure_review_id"] for item in task_detail.get("failure_reviews", [])), "Console API should expose demo failure review")
    require(any(item.get("preview_id") == ids["preview_id"] for item in task_detail.get("candidate_apply_previews", [])), "Console API should expose demo apply preview")

    failure_memory = load_json(FAILURE_MEMORY_PATH)
    entries = failure_memory.get("entries") if isinstance(failure_memory.get("entries"), list) else []
    require(any(item.get("memory_id") == ids["failure_memory_id"] for item in entries), "demo failure memory must exist")


def verify_golden_memory_and_relevant_lookup() -> None:
    ids = demo_ids()
    golden_ids = set(ids["golden_memory_ids"])
    store_payload = load_json(GOLDEN_MEMORY_PATH)
    entries = store_payload.get("entries") if isinstance(store_payload.get("entries"), list) else []
    entries_by_id = {item.get("id"): item for item in entries if isinstance(item, dict)}
    for gm_id in golden_ids:
        require(gm_id in entries_by_id, f"demo golden memory must exist: {gm_id}")
    require(entries_by_id["demo_golden_memory_001"]["status"] == "approved", "expected relevant Golden Memory should be approved")
    require(entries_by_id["demo_golden_memory_001"]["human_approved"] is True, "approved Golden Memory should be human_approved")

    context = fixture()["relevant_context"]
    store = GoldenMemoryStore(project_root=WORKSPACE_ROOT)
    items = store.find_relevant(context, limit=9)
    returned_ids = [item["id"] for item in items]
    require(len(items) <= 2, f"find_relevant should return top 2 max: {returned_ids}")
    require(context["expected_golden_memory_id"] in returned_ids, f"expected Golden Memory should match relevant lookup: {returned_ids}")
    require("demo_golden_memory_003" not in returned_ids, "draft Golden Memory should not enter relevant lookup")
    require("demo_golden_memory_004" not in returned_ids, "deprecated Golden Memory should not enter relevant lookup")

    client = TestClient(app)
    params = dict(context)
    tags = params.pop("tags")

    def call_relevant():
        return client.get("/api/golden-memory/relevant", params={**params, "tags": tags, "limit": 9})

    with patch.object(PlanExecutor, "execute_plan", side_effect=AssertionError("execution component must not be called")):
        with patch.object(HermesPlanner, "create_plan", side_effect=AssertionError("planner must not be called")):
            with patch("hermes.hermes_api.get_video_provider", side_effect=AssertionError("provider must not be called")):
                with patch("hermes.hermes_api.get_reviewer_provider", side_effect=AssertionError("reviewer provider must not be called")):
                    response = call_relevant()
    require(response.status_code == 200, response.text)
    payload = response.json()
    require(payload["memory_only"] is True, "relevant response should be memory_only")
    require(payload["execution_allowed"] is False, "relevant response should keep execution_allowed=false")
    require(payload["auto_applied"] is False, "relevant response should not auto apply")
    require(payload["rule_based"] is True, "relevant response should be rule-based")
    require(payload["match_method"] == "rule_based", "relevant response should declare rule_based method")
    require(len(payload["items"]) <= 2, "relevant API should cap top 2")
    require(context["expected_golden_memory_id"] in [item["id"] for item in payload["items"]], "relevant API should return expected Golden Memory")


def verify_no_execution_or_production_mutation() -> None:
    seed_source = SEED_SCRIPT.read_text(encoding="utf-8")
    forbidden = [
        "get_video_provider",
        "get_reviewer_provider",
        "execute_plan",
        "create_plan",
        "create_candidate_apply_preview_for_candidate",
        "update_candidate_apply_preview_status",
        "apply_human_review_action",
        "append_failure_memory(",
        "approve_draft",
        "deprecate_memory",
        "vector",
        "embedding",
    ]
    for token in forbidden:
        require(token not in seed_source, f"seed script must not call execution or auto-memory behavior: {token}")
    require((BACKUP_DIR / "golden_memory.before_demo.json").is_file(), "golden memory backup should exist before demo upsert")
    require((BACKUP_DIR / "failure_memory.before_demo.json").is_file(), "failure memory backup should exist before demo upsert")

    golden_entries = load_json(GOLDEN_MEMORY_PATH).get("entries", [])
    demo_count = len([item for item in golden_entries if isinstance(item, dict) and str(item.get("id") or "").startswith("demo_golden_memory_")])
    require(demo_count == 4, f"seed should be repeatable without duplicate demo Golden Memory entries: {demo_count}")
    failure_entries = load_json(FAILURE_MEMORY_PATH).get("entries", [])
    demo_failure_count = len([item for item in failure_entries if isinstance(item, dict) and item.get("memory_id") == "demo_failure_memory_001"])
    require(demo_failure_count == 1, f"seed should be repeatable without duplicate demo Failure Memory entries: {demo_failure_count}")


def verify_phase_7_9_regressions() -> None:
    commands = [
        [sys.executable, "scripts\\verify_v2_1_candidate_apply_preview.py"],
        [sys.executable, "scripts\\verify_v2_1_failure_memory.py"],
        [sys.executable, "scripts\\verify_v2_1_golden_memory.py"],
        [sys.executable, "scripts\\verify_v2_1_golden_memory_console.py"],
        [sys.executable, "scripts\\verify_v2_1_golden_memory_relevant.py"],
    ]
    for command in commands:
        run_command(command)


def main() -> int:
    seed_demo_fixture()
    verify_demo_task_plan_preview_review_memory()
    verify_golden_memory_and_relevant_lookup()
    verify_no_execution_or_production_mutation()
    verify_phase_7_9_regressions()
    print("[PASS] demo task, plan, apply preview, human review, failure review, and failure memory exist")
    print("[PASS] demo apply preview keeps execution_allowed=false")
    print("[PASS] demo Golden Memory entries exist with approved human-confirmed relevant item")
    print("[PASS] draft/deprecated Golden Memory entries do not enter relevant lookup")
    print("[PASS] relevant find/API return expected top 2 response and defensive flags")
    print("[PASS] demo seed is repeatable and avoids execution component calls")
    print("[PASS] Phase 7-9 regressions pass after demo fixture seed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
