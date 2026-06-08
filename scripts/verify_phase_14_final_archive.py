from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]


REQUIRED_DOCS = [
    "docs/CREATIVE_WORKFLOW_EXTENSION_GUIDE.md",
    "docs/PHASE_14_5D_EXTENSION_READINESS_CHECK.md",
    "docs/PHASE_14_5E_BATCH_STABILITY.md",
    "docs/PHASE_14_5F_RERUN_POLICY.md",
    "docs/PHASE_14_5G_CONSOLE_BATCH_DISPLAY.md",
    "docs/PHASE_14_FINAL_REVIEW_AND_ARCHIVE.md",
]

REQUIRED_SCRIPTS = [
    "scripts/batchImageSafeOutputMapper.js",
    "scripts/batchRerunPolicy.js",
    "scripts/mockBatchImageExecutor.js",
    "scripts/run_phase14_batch_image_real_run.js",
    "scripts/verify_phase_14_5e_batch_stability.py",
    "scripts/verify_phase_14_5f_rerun_policy.py",
    "scripts/verify_phase_14_5g_console_batch_display.py",
    "scripts/verify_phase_14_final_archive.py",
]

REQUIRED_CONSOLE_FILES = [
    "hermes_console/workflowDataAdapter.js",
    "hermes_console/app.js",
    "hermes_console/style.css",
    "hermes_console/data/recent_tasks.json",
    "hermes_console/data/batch_image_stability_001.json",
    "hermes_console/data/batch_image_rerun_001.json",
]

REQUIRED_GITIGNORE_RULES = [
    ".env",
    ".env.local",
    "*.local.env",
    "config/secrets.local.json",
    "__pycache__/",
    "*.pyc",
    "_snapshots/",
    "output/",
    "outputs/",
    "node_modules/",
]

RESULTS: list[tuple[str, str, str]] = []


def record(status: str, label: str, detail: str) -> None:
    RESULTS.append((status, label, detail))


def pass_check(label: str, detail: str) -> None:
    record("PASS", label, detail)


def warn(label: str, detail: str) -> None:
    record("WARN", label, detail)


def fail(label: str, detail: str) -> None:
    record("FAIL", label, detail)


def historical(label: str, detail: str) -> None:
    record("BLOCKED - historical", label, detail)


def path(relative_path: str) -> Path:
    return ROOT / relative_path


def read_text(relative_path: str) -> str:
    return path(relative_path).read_text(encoding="utf-8")


def read_json(relative_path: str) -> Any:
    try:
        value = json.loads(read_text(relative_path))
    except Exception as exc:
        fail(relative_path, f"JSON read failed: {exc}")
        return None
    pass_check(relative_path, "valid JSON")
    return value


def is_object(value: Any) -> bool:
    return isinstance(value, dict)


def is_string_list(value: Any) -> bool:
    return isinstance(value, list) and all(isinstance(item, str) for item in value)


def first_list(source: dict[str, Any], *keys: str) -> list[Any]:
    for key in keys:
        value = source.get(key)
        if isinstance(value, list):
            return value
    return []


def item_id(item: Any) -> str:
    if isinstance(item, str):
        return item
    if isinstance(item, dict):
        return str(item.get("item_id") or item.get("itemId") or item.get("id") or "")
    return ""


def item_error(item: dict[str, Any]) -> dict[str, Any]:
    error = item.get("error")
    if isinstance(error, dict):
        return error
    last_error = item.get("last_error")
    if isinstance(last_error, dict):
        return last_error
    return {}


def get_fixture_items(result: dict[str, Any]) -> list[Any]:
    for key in ("items", "item_results", "item_statuses"):
        value = result.get(key)
        if isinstance(value, list):
            return value
    failed_items = result.get("failed_items")
    return failed_items if isinstance(failed_items, list) else []


def verify_required_files() -> None:
    for relative_path in REQUIRED_DOCS:
        if path(relative_path).is_file():
            pass_check("key doc exists", relative_path)
        else:
            fail("key doc missing", relative_path)

    for relative_path in REQUIRED_SCRIPTS:
        if path(relative_path).is_file():
            pass_check("key script exists", relative_path)
        else:
            fail("key script missing", relative_path)

    for relative_path in REQUIRED_CONSOLE_FILES:
        if path(relative_path).is_file():
            pass_check("key Console file exists", relative_path)
        else:
            fail("key Console file missing", relative_path)


def verify_recent_tasks() -> None:
    tasks = read_json("hermes_console/data/recent_tasks.json")
    if not isinstance(tasks, list):
        fail("recent_tasks", "recent_tasks.json must be an array")
        return

    batch_tasks = [
        task for task in tasks
        if isinstance(task, dict) and (
            "batch" in str(task.get("task_type") or task.get("taskType") or "").lower()
            or task.get("total_items") is not None
            or task.get("totalItems") is not None
        )
    ]
    if not batch_tasks:
        fail("recent_tasks", "no batch task found in recent_tasks.json")
        return

    for task in batch_tasks:
        if not (task.get("batch_status") or task.get("batchStatus") or task.get("status")):
            fail("recent_tasks", f"batch task missing status: {task.get('id')}")
            continue
        pass_check("recent_tasks batch entry", f"{task.get('id')} is readable")


def verify_batch_fixture(relative_path: str, expected_status: str) -> dict[str, Any]:
    fixture = read_json(relative_path)
    if not isinstance(fixture, dict):
        fail(relative_path, "fixture root must be an object")
        return {}

    result = fixture.get("result")
    if not isinstance(result, dict):
        fail(relative_path, "result must be an object")
        return {}

    for key in ("batch_id", "batch_status", "total_items", "success_count", "failed_count", "running_count"):
        if key not in result:
            fail(relative_path, f"result.{key} missing")
    if result.get("batch_status") != expected_status:
        fail(relative_path, f"unexpected batch_status: {result.get('batch_status')}")
    else:
        pass_check(relative_path, f"batch_status={expected_status}")

    items = get_fixture_items(result)
    if items:
        pass_check(relative_path, f"item-level entries present: {len(items)}")
    else:
        fail(relative_path, "no item-level entries found")

    adapter = fixture.get("safe_adapter_result") or fixture.get("adapter_result") or fixture.get("adapterResult")
    if isinstance(adapter, dict):
        pass_check(relative_path, "adapter_result / safe_adapter_result is present")
    else:
        fail(relative_path, "adapter_result / safe_adapter_result missing")

    return result


def verify_failed_item_structures(result: dict[str, Any], label: str) -> None:
    for key in ("retryable_items", "non_retryable_items", "manual_review_items"):
        value = result.get(key, [])
        if is_string_list(value):
            pass_check(label, f"{key} is a string array")
        else:
            fail(label, f"{key} must be a string array when present")

    failed_item_ids = result.get("failed_item_ids")
    if failed_item_ids is not None and not is_string_list(failed_item_ids):
        fail(label, "failed_item_ids must be a string array when present")
    elif failed_item_ids is not None:
        pass_check(label, "failed_item_ids is a string array")

    failed_items = result.get("failed_items")
    if failed_items is not None and not isinstance(failed_items, list):
        fail(label, "failed_items must be an array when present")
    elif failed_items is not None:
        pass_check(label, "failed_items is an array")


def verify_unknown_error_policy(rerun_result: dict[str, Any]) -> None:
    items = [item for item in get_fixture_items(rerun_result) if isinstance(item, dict)]
    manual_review_items = set(rerun_result.get("manual_review_items") or [])
    retryable_items = set(rerun_result.get("retryable_items") or [])
    unknown_items = []

    for item in items:
        error = item_error(item)
        raw_status = str(error.get("raw_status") or error.get("rawStatus") or "").lower()
        message = str(error.get("message") or "").lower()
        decision = str(error.get("retry_decision") or item.get("retry_decision") or "").lower()
        if raw_status == "unknown" or "unknown" in message or decision == "manual_review_required":
            unknown_items.append(item)

    if not unknown_items:
        fail("unknown error policy", "no unknown/manual-review item found in rerun fixture")
        return

    for item in unknown_items:
        iid = item_id(item)
        error = item_error(item)
        decision = error.get("retry_decision") or item.get("retry_decision")
        retryable = error.get("retryable", item.get("retryable"))
        auto_allowed = error.get("rerun_allowed_automatically", item.get("rerun_allowed_automatically"))
        if decision != "manual_review_required":
            fail("unknown error policy", f"{iid} retry_decision is not manual_review_required")
        elif iid not in manual_review_items:
            fail("unknown error policy", f"{iid} not listed in manual_review_items")
        elif iid in retryable_items:
            fail("unknown error policy", f"{iid} incorrectly listed in retryable_items")
        elif retryable is True or auto_allowed is True:
            fail("unknown error policy", f"{iid} incorrectly allows automatic rerun")
        else:
            pass_check("unknown error policy", f"{iid} requires manual review and is not auto-retryable")

    docs = read_text("docs/PHASE_14_5F_RERUN_POLICY.md") + "\n" + read_text("docs/PHASE_14_FINAL_REVIEW_AND_ARCHIVE.md")
    if "manual_review_required" in docs and "unknown" in docs.lower():
        pass_check("unknown error policy docs", "manual review default is documented")
    else:
        fail("unknown error policy docs", "manual review default is not documented")


def verify_semantic_summary_optional(*results: dict[str, Any]) -> None:
    seen = False
    for result in results:
        for item in get_fixture_items(result):
            if not isinstance(item, dict):
                continue
            if "semantic_summary" not in item:
                continue
            seen = True
            if not isinstance(item["semantic_summary"], dict):
                fail("semantic_summary", f"{item_id(item)} semantic_summary must be an object")
    if seen:
        pass_check("semantic_summary", "present semantic_summary fields are parseable objects")
    else:
        warn("semantic_summary", "no semantic_summary fields found; field remains optional")


def verify_console_adapter_tokens() -> None:
    adapter = read_text("hermes_console/workflowDataAdapter.js")
    app = read_text("hermes_console/app.js")
    required_adapter_tokens = [
        "normalizeBatchDisplay",
        "batchDisplay",
        "retryableItems",
        "manualReviewItems",
    ]
    for token in required_adapter_tokens:
        if token in adapter:
            pass_check("Console adapter", f"{token} present")
        else:
            fail("Console adapter", f"{token} missing")

    required_app_tokens = [
        "renderBatchLightweightDisplay",
        "renderBatchSummary",
        "renderBatchItemList",
        "renderBatchFailedItems",
        "自动重跑仅适用于明确可重试项；未知错误需人工判断。",
    ]
    for token in required_app_tokens:
        if token in app:
            pass_check("Console display", f"{token} present")
        else:
            fail("Console display", f"{token} missing")


def verify_gitignore() -> None:
    gitignore = read_text(".gitignore")
    rules = {line.strip() for line in gitignore.splitlines() if line.strip() and not line.strip().startswith("#")}
    for rule in REQUIRED_GITIGNORE_RULES:
        if rule in rules:
            pass_check(".gitignore", f"{rule} covered")
        else:
            fail(".gitignore", f"{rule} missing")

    completed = subprocess.run(
        ["git", "ls-files"],
        cwd=ROOT,
        text=True,
        encoding="utf-8",
        capture_output=True,
        check=False,
    )
    if completed.returncode != 0:
        warn("git hygiene", "git ls-files unavailable; tracked sensitive path scan skipped")
        return

    tracked = completed.stdout.splitlines()
    blocked = []
    for tracked_path in tracked:
        normalized = tracked_path.replace("\\", "/")
        if normalized in {".env", ".env.local", "config/secrets.local.json"}:
            blocked.append(normalized)
        if "__pycache__/" in normalized or normalized.endswith(".pyc"):
            blocked.append(normalized)
        if "_snapshots/" in normalized or normalized.startswith("output/") or normalized.startswith("outputs/"):
            blocked.append(normalized)
        if "node_modules/" in normalized:
            blocked.append(normalized)

    if blocked:
        fail("git hygiene", f"tracked generated/sensitive paths found: {blocked[:8]}")
    else:
        pass_check("git hygiene", "no tracked sensitive/cache/output paths found")


def verify_historical_blockers() -> None:
    if path("scripts/verify_v2_1_business_pilot_1.py").is_file() and not path("data/business_pilot/business_pilot_1/assets").is_dir():
        historical(
            "business pilot fixture assets",
            "verify_v2_1_business_pilot_1.py expects data/business_pilot/business_pilot_1/assets; real/reference assets are intentionally not committed",
        )
    else:
        pass_check("business pilot fixture assets", "historical asset blocker not present")

    app = read_text("hermes_console/app.js")
    if path("scripts/verify_v2_1_demo_fixture.py").is_file() and "Generate Apply Preview" not in app:
        historical(
            "legacy UI token",
            "verify_v2_1_demo_fixture.py still expects legacy token Generate Apply Preview; current Console batch workflow is not blocked",
        )
    else:
        pass_check("legacy UI token", "historical UI token blocker not present")


def print_results() -> int:
    failures = [item for item in RESULTS if item[0] == "FAIL"]
    for status, label, detail in RESULTS:
        print(f"[{status}] {label}: {detail}")
    if failures:
        print(f"final FAIL: {len(failures)} current Phase 14 archive check(s) failed")
        return 1
    print("final PASS: Phase 14 archive baseline is valid; historical blockers, if any, are non-blocking")
    return 0


def main() -> int:
    verify_required_files()
    verify_recent_tasks()
    stability_result = verify_batch_fixture("hermes_console/data/batch_image_stability_001.json", "partial_success")
    rerun_result = verify_batch_fixture("hermes_console/data/batch_image_rerun_001.json", "partial_success")
    if stability_result:
        verify_failed_item_structures(stability_result, "batch_image_stability_001")
    if rerun_result:
        verify_failed_item_structures(rerun_result, "batch_image_rerun_001")
        verify_unknown_error_policy(rerun_result)
    verify_semantic_summary_optional(stability_result, rerun_result)
    verify_console_adapter_tokens()
    verify_gitignore()
    verify_historical_blockers()
    return print_results()


if __name__ == "__main__":
    sys.exit(main())
