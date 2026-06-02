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
FIXED_CREATED_AT = "2026-06-02T09:00:00+08:00"
FIXED_APPROVED_AT = "2026-06-02T09:01:00+08:00"


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def source_ref(gm_id: str, source_type: str = "failure_review") -> dict:
    return {
        "source_task_id": f"task_{gm_id}",
        "source_review_id": f"review_{gm_id}",
        "source_failure_memory_id": f"failure_memory_{gm_id}",
        "source_type": source_type,
    }


def condition(field: str, operator: str, value) -> dict:
    return {"field": field, "operator": operator, "value": value}


def match_condition(logic: str, conditions: list[dict]) -> dict:
    return {"logic": logic, "conditions": conditions}


def entry(
    gm_id: str,
    *,
    title: str | None = None,
    status: str = "approved",
    human_approved: bool = True,
    pinned: bool = False,
    scope: str = "video_generation",
    tags: list[str] | None = None,
    conditions: list[dict] | None = None,
    logic: str = "all",
    updated_at: str = "2026-06-02T10:00:00+08:00",
    recommended_practice: str = "Use this Golden Memory as a reference only during manual review.",
    avoid_next_time: str = "Do not apply it automatically.",
) -> dict:
    confidence = "human_confirmed" if status in {"approved", "deprecated"} else "draft"
    payload = {
        "id": gm_id,
        "title": title or gm_id,
        "status": status,
        "problem_pattern": "Manual review found a repeatable failure pattern.",
        "root_cause": "The failure handling needed human confirmation.",
        "recommended_practice": recommended_practice,
        "avoid_next_time": avoid_next_time,
        "tags": tags or ["phase9c", "provider"],
        "scope": scope,
        "match_condition": match_condition(logic, conditions or []),
        "source_refs": [source_ref(gm_id)],
        "pinned": pinned,
        "confidence": confidence,
        "human_approved": human_approved,
        "supersedes_approved_id": None,
        "created_at": FIXED_CREATED_AT,
        "updated_at": updated_at,
        "approved_at": FIXED_APPROVED_AT if status in {"approved", "deprecated"} else None,
        "deprecated_at": "2026-06-02T09:30:00+08:00" if status == "deprecated" else None,
        "deprecated_reason": "Phase 9C deprecated fixture" if status == "deprecated" else None,
    }
    return payload


def context(**overrides) -> dict:
    payload = {
        "source_type": "failure_review",
        "task_id": "task_phase9c",
        "review_id": "review_phase9c",
        "step_id": "step_provider",
        "error_type": "provider_timeout",
        "action_type": "retry_step",
        "candidate_action_type": "retry_step",
        "scope": "video_generation",
        "tags": ["phase9c", "provider"],
        "human_decision": "retry_requested",
    }
    payload.update(overrides)
    return payload


def test_store(name: str, entries: list[dict]) -> GoldenMemoryStore:
    path = WORKSPACE_ROOT / "data" / f"golden_memory_verify_relevant_{name}.json"
    if path.is_file():
        path.unlink()
    store = GoldenMemoryStore(path)
    store._write_entries(entries)
    return store


def cleanup_store(store: GoldenMemoryStore) -> None:
    if store.path.is_file():
        store.path.unlink()


class GoldenMemoryFileBackup:
    def __init__(self, path: Path) -> None:
        self.path = path
        self.original = path.read_bytes() if path.is_file() else None

    def write_entries(self, entries: list[dict]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps({"schema_version": "1.0", "entries": entries}, ensure_ascii=False, indent=2), encoding="utf-8")

    def restore(self) -> None:
        if self.original is None:
            if self.path.is_file():
                self.path.unlink()
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_bytes(self.original)


def assert_no_execution_boundary(callback):
    with patch.object(PlanExecutor, "execute_plan", side_effect=AssertionError("PlanExecutor must not be called by Phase 9C relevant API")):
        with patch.object(HermesPlanner, "create_plan", side_effect=AssertionError("LLM/PlanGenerator must not be called by Phase 9C relevant API")):
            with patch("hermes.hermes_api.get_video_provider", side_effect=AssertionError("Provider must not be called by Phase 9C relevant API")):
                with patch("hermes.hermes_api.get_reviewer_provider", side_effect=AssertionError("Reviewer/LLM provider must not be called by Phase 9C relevant API")):
                    return callback()


def verify_status_filters() -> None:
    matching = [condition("step_id", "equals", "step_provider")]
    store = test_store(
        "status",
        [
            entry("approved_match", conditions=matching),
            entry("draft_match", status="draft", human_approved=False, conditions=matching),
            entry("deprecated_match", status="deprecated", conditions=matching),
        ],
    )
    try:
        items = store.find_relevant(context(), limit=2)
        require([item["id"] for item in items] == ["approved_match"], f"only approved should return: {items}")
    finally:
        cleanup_store(store)

    invalid = entry("approved_human_false", conditions=matching, human_approved=False)
    valid = entry("approved_human_true", conditions=matching)
    memory_store = GoldenMemoryStore(WORKSPACE_ROOT / "data" / "golden_memory_verify_relevant_invalid.json")
    memory_store._read_entries = lambda: [invalid, valid]  # type: ignore[method-assign]
    items = memory_store.find_relevant(context(), limit=2)
    require([item["id"] for item in items] == ["approved_human_true"], f"human_approved=false should not return: {items}")


def verify_lower_bound_rules() -> None:
    store = test_store(
        "lower_bound",
        [
            entry(
                "condition_zero_hit",
                conditions=[condition("step_id", "equals", "other_step")],
                scope="video_generation",
                tags=["phase9c"],
            ),
            entry("fallback_scope_tag", conditions=[], scope="video_generation", tags=["phase9c"]),
            entry("fallback_scope_only", conditions=[], scope="video_generation", tags=["other_tag"]),
            entry("fallback_tag_only", conditions=[], scope="other_scope", tags=["phase9c"]),
        ],
    )
    try:
        ids = [item["id"] for item in store.find_relevant(context(), limit=2)]
        require("condition_zero_hit" not in ids, f"match_condition with zero hit must not return: {ids}")
        require("fallback_scope_tag" in ids, f"fallback scope+tag should return: {ids}")
        require("fallback_scope_only" not in ids, f"scope only fallback must not return: {ids}")
        require("fallback_tag_only" not in ids, f"tag only fallback must not return: {ids}")
    finally:
        cleanup_store(store)


def verify_operator_boundaries() -> None:
    require(GoldenMemoryStore._condition_matches("step_provider", "equals", "step_provider"), "equals single value should match")
    require(not GoldenMemoryStore._condition_matches("step_provider", "equals", "other"), "equals should require strict equality")
    require(GoldenMemoryStore._condition_matches("provider_timeout", "contains", "timeout"), "contains string substring should match")
    require(GoldenMemoryStore._condition_matches(["phase9c", "provider"], "contains", "provider"), "contains list + string should match")
    require(
        GoldenMemoryStore._condition_matches(["phase9c", "provider"], "contains", ["missing", "provider"]),
        "contains list + list should match on intersection",
    )
    require(
        GoldenMemoryStore._condition_matches(["phase9c"], "contains", ["missing", "phase9c", "provider"]),
        "contains list + list should require at least one intersection, not all values",
    )
    require(GoldenMemoryStore._condition_matches("retry_step", "in", ["retry_step", "replan_step"]), "in string + list should match")
    require(
        GoldenMemoryStore._condition_matches(["phase9c", "provider"], "in", ["manual", "provider"]),
        "in list + list should match on intersection",
    )


def ids_for(entries: list[dict], name: str, *, limit: int = 2) -> list[str]:
    store = test_store(name, entries)
    try:
        return [item["id"] for item in store.find_relevant(context(), limit=limit)]
    finally:
        cleanup_store(store)


def verify_sorting_rules() -> None:
    ids = ids_for(
        [
            entry("partial", logic="all", conditions=[condition("step_id", "equals", "step_provider"), condition("error_type", "equals", "other")]),
            entry("full", logic="all", conditions=[condition("step_id", "equals", "step_provider"), condition("error_type", "equals", "provider_timeout")]),
        ],
        "sort_full",
    )
    require(ids[:2] == ["full", "partial"], f"full match should sort before partial: {ids}")

    ids = ids_for(
        [
            entry(
                "count_one",
                logic="all",
                conditions=[
                    condition("step_id", "equals", "step_provider"),
                    condition("error_type", "equals", "other"),
                    condition("action_type", "equals", "other"),
                ],
            ),
            entry(
                "count_two",
                logic="all",
                conditions=[
                    condition("step_id", "equals", "step_provider"),
                    condition("error_type", "equals", "provider_timeout"),
                    condition("action_type", "equals", "other"),
                ],
            ),
        ],
        "sort_count",
    )
    require(ids[:2] == ["count_two", "count_one"], f"higher matched_condition_count should sort first: {ids}")

    ids = ids_for(
        [
            entry("fallback_pinned", conditions=[], pinned=True, updated_at="2026-06-02T12:00:00+08:00"),
            entry("match_condition_old", conditions=[condition("step_id", "equals", "step_provider")], updated_at="2026-06-01T12:00:00+08:00"),
        ],
        "sort_type",
    )
    require(ids[:2] == ["match_condition_old", "fallback_pinned"], f"match_condition should sort before fallback and pinned must not override precision: {ids}")

    ids = ids_for(
        [
            entry("same_unpinned_new", conditions=[condition("step_id", "equals", "step_provider")], updated_at="2026-06-02T12:00:00+08:00"),
            entry("same_pinned_old", conditions=[condition("step_id", "equals", "step_provider")], pinned=True, updated_at="2026-06-01T12:00:00+08:00"),
        ],
        "sort_pinned",
    )
    require(ids[:2] == ["same_pinned_old", "same_unpinned_new"], f"pinned should sort first only at same relevance: {ids}")

    ids = ids_for(
        [
            entry("older", conditions=[condition("step_id", "equals", "step_provider")], updated_at="2026-06-01T12:00:00+08:00"),
            entry("newer", conditions=[condition("step_id", "equals", "step_provider")], updated_at="2026-06-02T12:00:00+08:00"),
        ],
        "sort_updated",
    )
    require(ids[:2] == ["newer", "older"], f"newer updated_at should sort first: {ids}")

    ids = ids_for(
        [
            entry("stable_b", conditions=[condition("step_id", "equals", "step_provider")], updated_at="2026-06-02T12:00:00+08:00"),
            entry("stable_a", conditions=[condition("step_id", "equals", "step_provider")], updated_at="2026-06-02T12:00:00+08:00"),
        ],
        "sort_id",
    )
    require(ids[:2] == ["stable_a", "stable_b"], f"id ascending should be final stable sort: {ids}")

    ids = ids_for(
        [
            entry("top_a", conditions=[condition("step_id", "equals", "step_provider")], updated_at="2026-06-02T12:00:00+08:00"),
            entry("top_b", conditions=[condition("step_id", "equals", "step_provider")], updated_at="2026-06-02T12:00:00+08:00"),
            entry("top_c", conditions=[condition("step_id", "equals", "step_provider")], updated_at="2026-06-02T12:00:00+08:00"),
        ],
        "sort_top2",
        limit=9,
    )
    require(ids == ["top_a", "top_b"], f"find_relevant should cap to top 2: {ids}")


def verify_return_shape_and_content_warning() -> None:
    store = test_store(
        "shape",
        [
            entry(
                "shape_match",
                conditions=[condition("step_id", "equals", "step_provider")],
                recommended_practice="建议只作为人工参考，不自动执行。",
                avoid_next_time="推荐优化措辞，但不作为阻断。",
            )
        ],
    )
    try:
        item = store.find_relevant(context(), limit=2)[0]
        for key in [
            "id",
            "title",
            "status",
            "pinned",
            "scope",
            "tags",
            "recommended_practice",
            "avoid_next_time",
            "match_reason",
            "matched_condition_count",
            "match_condition_full_match",
            "match_type",
            "updated_at",
        ]:
            require(key in item, f"find_relevant item missing key: {key}")
        if any(token in item.get(field, "") for field in ("title", "recommended_practice", "avoid_next_time") for token in ("建议", "推荐")):
            print("[WARN] Golden Memory content wording may be optimized.")
    finally:
        cleanup_store(store)


def verify_api_relevant() -> None:
    backup = GoldenMemoryFileBackup(GOLDEN_MEMORY_PATH)
    entries = [
        entry("api_match_a", conditions=[condition("step_id", "equals", "step_provider")], updated_at="2026-06-02T12:00:00+08:00"),
        entry("api_match_b", conditions=[condition("error_type", "contains", "timeout")], updated_at="2026-06-02T11:00:00+08:00"),
        entry("api_match_c", conditions=[condition("action_type", "equals", "retry_step")], updated_at="2026-06-02T10:00:00+08:00"),
    ]
    try:
        backup.write_entries(entries)
        before = GOLDEN_MEMORY_PATH.read_text(encoding="utf-8")
        client = TestClient(app)
        response = assert_no_execution_boundary(
            lambda: client.get(
                "/api/golden-memory/relevant",
                params={
                    "source_type": "failure_review",
                    "task_id": "task_phase9c",
                    "review_id": "review_phase9c",
                    "step_id": "step_provider",
                    "error_type": "provider_timeout",
                    "action_type": "retry_step",
                    "scope": "video_generation",
                    "tags": ["phase9c", "provider"],
                    "human_decision": "retry_requested",
                    "limit": "99",
                },
            )
        )
        after = GOLDEN_MEMORY_PATH.read_text(encoding="utf-8")
        require(response.status_code == 200, response.text)
        payload = response.json()
        require(payload["memory_only"] is True, "relevant API should return memory_only=true")
        require(payload["execution_allowed"] is False, "relevant API should return execution_allowed=false")
        require(payload["auto_applied"] is False, "relevant API should return auto_applied=false")
        require(payload["rule_based"] is True, "relevant API should return rule_based=true")
        require(payload["match_method"] == "rule_based", "relevant API should return match_method=rule_based")
        require(len(payload["items"]) == 2, f"relevant API should cap to top 2: {payload}")
        require(before == after, "relevant API should not modify Golden Memory storage")
    finally:
        backup.restore()


def verify_api_source_isolation() -> None:
    api_source = (WORKSPACE_ROOT / "hermes" / "hermes_api.py").read_text(encoding="utf-8")
    start = api_source.index('@app.get("/api/golden-memory/relevant")')
    end = api_source.index('@app.get("/api/golden-memory/{memory_id}")')
    relevant_source = api_source[start:end]
    forbidden = [
        "get_video_provider(",
        "get_reviewer_provider(",
        "PlanExecutor",
        "ProviderExecutor",
        "SkillExecutor",
        "ApplyPreviewGenerator",
        "StepExecutor",
        "PlanGenerator",
        "build_candidate_apply_preview",
        "create_candidate_apply_preview_for_candidate",
        "execute_plan(",
        "create_plan(",
        "append_failure_memory",
        "update_failure_review",
        "update_candidate_apply_preview_status",
        "save_task_json",
        "Direct Apply",
        "retryTask",
        "replan",
    ]
    for token in forbidden:
        require(token not in relevant_source, f"Relevant Golden Memory API must not call execution or mutation component: {token}")
    require("store.find_relevant" in relevant_source, "Relevant API should call only GoldenMemoryStore.find_relevant for lookup")

    store_source = (WORKSPACE_ROOT / "hermes" / "store" / "golden_memory_store.py").read_text(encoding="utf-8")
    require("Reference-only lookup for Console/API display." in store_source, "find_relevant docstring should mark reference-only lookup")
    require("Do not call from execution path." in store_source, "find_relevant docstring should forbid execution path")
    require("Must not modify task/plan/execution state." in store_source, "find_relevant docstring should forbid state mutation")

    execution_paths = [
        WORKSPACE_ROOT / "hermes" / "executor",
        WORKSPACE_ROOT / "hermes" / "executors",
        WORKSPACE_ROOT / "hermes" / "planner",
        WORKSPACE_ROOT / "hermes" / "workflow",
        WORKSPACE_ROOT / "hermes" / "adapters",
        WORKSPACE_ROOT / "hermes" / "task_runner.py",
        WORKSPACE_ROOT / "hermes" / "cli.py",
    ]
    for path in execution_paths:
        files = [path] if path.is_file() else list(path.rglob("*.py"))
        for file_path in files:
            source = file_path.read_text(encoding="utf-8")
            require("find_relevant" not in source, f"execution component must not call find_relevant: {file_path}")

    preview_schema = (WORKSPACE_ROOT / "hermes" / "schemas" / "candidate_apply_preview.py").read_text(encoding="utf-8")
    require('"execution_allowed": False' in preview_schema, "Apply Preview execution_allowed=false boundary should remain in schema")


def verify_console_static_surface() -> None:
    index_html = (WORKSPACE_ROOT / "hermes_console" / "index.html").read_text(encoding="utf-8")
    app_js = (WORKSPACE_ROOT / "hermes_console" / "app.js").read_text(encoding="utf-8")
    css = (WORKSPACE_ROOT / "hermes_console" / "style.css").read_text(encoding="utf-8")
    for token in [
        "applyPreviewGoldenMemoryPanel",
        "Relevant Golden Memory",
        "Reference only",
        "仅供人工复盘参考",
        "No relevant Golden Memory",
        "View Detail",
        "曾记录避免",
        "recommended_practice",
        "loadRelevantGoldenMemory",
        "relevantGoldenMemoryContextFromReview",
        "relevantGoldenMemoryContextFromPreview",
        "/api/golden-memory/relevant",
    ]:
        require(token in index_html or token in app_js, f"Console missing Relevant Golden Memory UI token: {token}")
    for token in [
        ".relevant-golden-memory-panel",
        ".relevant-golden-memory-card",
        ".relevant-golden-memory-avoid",
    ]:
        require(token in css, f"Console CSS missing Relevant Golden Memory style: {token}")
    fixed_ui_source = "\n".join([index_html, app_js])
    for token in ["建议", "推荐", "符合", "不符合", "应该执行", "必须按此修改"]:
        require(token not in fixed_ui_source, f"system UI fixed wording must not contain decision-like token: {token}")


def verify_regressions() -> None:
    commands = [
        ["python", "scripts\\verify_v2_1_golden_memory.py"],
        ["python", "scripts\\verify_v2_1_golden_memory_console.py"],
        ["python", "scripts\\verify_v2_1_failure_memory.py"],
        ["python", "scripts\\verify_v2_1_candidate_apply_preview.py"],
    ]
    for command in commands:
        completed = subprocess.run(command, cwd=str(WORKSPACE_ROOT), capture_output=True, text=True)
        require(completed.returncode == 0, f"{' '.join(command)} failed:\n{completed.stdout}\n{completed.stderr}")


def main() -> int:
    verify_status_filters()
    verify_lower_bound_rules()
    verify_operator_boundaries()
    verify_sorting_rules()
    verify_return_shape_and_content_warning()
    verify_api_relevant()
    verify_api_source_isolation()
    verify_console_static_surface()
    verify_regressions()
    print("[PASS] relevant lookup returns only approved and excludes draft/deprecated/human_approved=false")
    print("[PASS] match_condition lower bound and fallback scope+tag lower bound are enforced")
    print("[PASS] equals, contains, and in operator boundary cases pass")
    print("[PASS] relevance sorting, pinned precedence boundary, updated_at, id stability, and top 2 cap pass")
    print("[PASS] relevant API returns defensive read-only fields and does not mutate storage")
    print("[PASS] relevant API/store source avoids execution components and find_relevant is isolated from execution paths")
    print("[PASS] Console Failure Review and Apply Preview relevant reference card tokens are present")
    print("[PASS] system UI fixed wording avoids prohibited decision-like Chinese tokens")
    print("[PASS] Golden Memory content wording warning is non-blocking")
    print("[PASS] Phase 9A, Phase 9B, Phase 8, and Phase 7 regressions pass")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
