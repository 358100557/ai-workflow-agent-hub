from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]


REPORT: dict[str, list[dict[str, Any]]] = {
    "json_parse_result": [],
    "adapter_batch_display_result": [],
    "unknown_error_display_result": [],
    "app_render_result": [],
    "css_result": [],
    "recent_tasks_result": [],
    "legacy_compatibility_result": [],
    "unexpected_failure_result": [],
}


def push(group: str, file: str, ok: bool, detail: str) -> None:
    REPORT[group].append({"file": file, "ok": ok, "detail": detail})


def read_text(relative_path: str) -> str:
    return (ROOT / relative_path).read_text(encoding="utf-8")


def read_json(relative_path: str) -> Any:
    value = json.loads(read_text(relative_path))
    push("json_parse_result", relative_path, True, "valid JSON")
    return value


def assert_condition(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def run_node_json(code: str) -> Any:
    completed = subprocess.run(
        ["node", "-e", code],
        cwd=ROOT,
        text=True,
        encoding="utf-8",
        capture_output=True,
        check=False,
    )
    if completed.returncode != 0:
        raise RuntimeError((completed.stderr or completed.stdout or "node command failed").strip())
    return json.loads(completed.stdout)


def adapter_probe() -> dict[str, Any]:
    code = r"""
const fs = require("fs");
const vm = require("vm");
const source = fs.readFileSync("hermes_console/workflowDataAdapter.js", "utf8");
const context = {
  window: {},
  console: { warn() {}, info() {}, log() {}, error() {} },
};
vm.createContext(context);
vm.runInContext(source, context);
const adapter = context.window.HermesWorkflowDataAdapter;
const rerunFixture = JSON.parse(fs.readFileSync("hermes_console/data/batch_image_rerun_001.json", "utf8"));
const stabilityFixture = JSON.parse(fs.readFileSync("hermes_console/data/batch_image_stability_001.json", "utf8"));
const legacyFixture = JSON.parse(fs.readFileSync("hermes_console/data/mock_task_001.json", "utf8"));
const minimalBatch = {
  id: "phase14_5g_minimal_batch",
  task_type: "batch_image_generation",
  result: {
    batch_id: "phase14_5g_minimal_batch",
    batch_status: "partial_success",
    total_items: 2,
    items: [
      {
        item_id: "item_001",
        status: "success",
        safe_outputs: { images: ["safe://item_001.png"] },
      },
      {
        item_id: "item_002",
        status: "failed",
        error: {
          message: "unknown provider response",
          raw_status: "unknown",
          retry_decision: "manual_review_required",
          rerun_allowed_automatically: false,
        },
      },
    ],
  },
};
const failedIdsOnlyBatch = {
  id: "phase14_5g_failed_ids_only",
  task_type: "batch_image_generation",
  result: {
    batch_id: "phase14_5g_failed_ids_only",
    batch_status: "failed",
    failed_items: ["item_failed_001"],
  },
};
const rerun = adapter.normalizeToWorkflowViewModel(rerunFixture, { dataSource: "static_json" }).result.batchDisplay;
const stability = adapter.normalizeToWorkflowViewModel(stabilityFixture, { dataSource: "static_json" }).result.batchDisplay;
const legacy = adapter.normalizeToWorkflowViewModel(legacyFixture, { dataSource: "static_json" }).result.batchDisplay;
const minimal = adapter.normalizeToWorkflowViewModel(minimalBatch, { dataSource: "static_json" }).result.batchDisplay;
const idsOnly = adapter.normalizeToWorkflowViewModel(failedIdsOnlyBatch, { dataSource: "static_json" }).result.batchDisplay;
process.stdout.write(JSON.stringify({ rerun, stability, legacy, minimal, idsOnly }));
"""
    return run_node_json(code)


def verify_adapter_batch_display(probe: dict[str, Any]) -> None:
    rerun = probe["rerun"]
    assert_condition(rerun["isBatch"] is True, "rerun fixture must be detected as batch")
    assert_condition(rerun["batchStatus"] == "partial_success", "batch_status not normalized")
    assert_condition(rerun["totalItems"] == 4, "totalItems mismatch")
    assert_condition(rerun["successCount"] == 3, "successCount mismatch")
    assert_condition(rerun["failedCount"] == 1, "failedCount mismatch")
    assert_condition(rerun["runningCount"] == 0, "runningCount mismatch")
    assert_condition(rerun["retryableCount"] == 0, "retryableCount mismatch")
    assert_condition(rerun["manualReviewCount"] == 1, "manualReviewCount mismatch")
    assert_condition(isinstance(rerun["retryableItems"], list), "retryableItems must default to array")
    assert_condition(isinstance(rerun["manualReviewItems"], list), "manualReviewItems must default to array")
    assert_condition(rerun["hasRerunPolicy"] is True, "rerun policy hint should be available")
    assert_condition(rerun["safetyHint"].startswith("自动重跑仅适用于明确可重试项"), "safety hint missing")
    assert_condition(len(rerun["items"]) == 4, "item list not normalized")
    assert_condition(rerun["items"][1]["retryCount"] == 1, "retry_count not normalized")
    assert_condition(rerun["items"][1]["outputCount"] == 1, "output count not derived")
    push("adapter_batch_display_result", "hermes_console/workflowDataAdapter.js", True, "batch summary, counts, item list, and rerun policy normalized")


def verify_unknown_error_display(probe: dict[str, Any]) -> None:
    rerun_items = {item["itemId"]: item for item in probe["rerun"]["items"]}
    unknown_item = rerun_items["item_004"]
    assert_condition(unknown_item["manualReview"] is True, "unknown error must be manual review")
    assert_condition(unknown_item["retryable"] is False, "unknown error must not be retryable")
    assert_condition(unknown_item["retryDecision"] == "manual_review_required", "unknown retry decision mismatch")
    assert_condition("unknown provider response" in unknown_item["errorMessage"], "unknown error summary missing")

    minimal = probe["minimal"]
    minimal_items = {item["itemId"]: item for item in minimal["items"]}
    assert_condition(minimal["manualReviewItems"] == ["item_002"], "manual review ids should be derived from item decision")
    assert_condition(minimal["manualReviewCount"] == 1, "manual review count should be derived")
    assert_condition(minimal["retryableItems"] == [], "unknown error must not enter retryableItems")
    assert_condition(minimal_items["item_002"]["manualReview"] is True, "minimal unknown item must be manual review")
    push("unknown_error_display_result", "hermes_console/workflowDataAdapter.js", True, "unknown error displays manual review and not auto retry")


def verify_app_render_source() -> None:
    app = read_text("hermes_console/app.js")
    required_tokens = [
        "renderBatchLightweightDisplay",
        "renderBatchSummary",
        "renderBatchRerunHint",
        "renderBatchItemList",
        "renderBatchFailedItems",
        "renderBatchCollapsedDetails",
        "自动重跑仅适用于明确可重试项；未知错误需人工判断。",
        "需人工判断",
        "查看批量详情",
        "查看重跑策略",
        "查看语义摘要",
        "查看原始 adapter_result",
    ]
    for token in required_tokens:
        assert_condition(token in app, f"app render token missing: {token}")
    assert_condition("data-action=\"rerun\"" not in app, "Phase 14-5G must not add a rerun action")
    assert_condition("run-rerun" not in app, "Phase 14-5G must not add a rerun button action")
    push("app_render_result", "hermes_console/app.js", True, "batch display render helpers and collapsed detail labels present")


def verify_css() -> None:
    css = read_text("hermes_console/style.css")
    required_selectors = [
        ".batch-result-lite",
        ".batch-summary-panel",
        ".batch-metric-grid",
        ".batch-rerun-hint",
        ".batch-item-list",
        ".batch-item-row",
        ".batch-item-badge.manual-review",
        ".batch-failed-panel",
        ".batch-detail-stack",
        ".batch-json",
    ]
    for selector in required_selectors:
        assert_condition(selector in css, f"CSS selector missing: {selector}")
    push("css_result", "hermes_console/style.css", True, "lightweight batch styles present")


def verify_recent_tasks() -> None:
    tasks = read_json("hermes_console/data/recent_tasks.json")
    task = next((item for item in tasks if item.get("id") == "batch_image_rerun_001"), None)
    assert_condition(task is not None, "recent_tasks missing batch_image_rerun_001")
    assert_condition(task.get("batch_status") == "partial_success", "recent batch_status mismatch")
    assert_condition(task.get("manual_review_count") == 1, "recent manual_review_count mismatch")
    assert_condition(task.get("rerun_supported") is True, "recent rerun_supported mismatch")
    adapter = read_text("hermes_console/workflowDataAdapter.js")
    assert_condition("retryableCount" in adapter, "adapter retryableCount field missing")
    assert_condition("manualReviewCount" in adapter, "adapter manualReviewCount field missing")
    assert_condition("normalizeBatchDisplay" in adapter, "adapter normalizeBatchDisplay missing")
    push("recent_tasks_result", "hermes_console/data/recent_tasks.json", True, "recent batch task remains readable")


def verify_legacy_compatibility(probe: dict[str, Any]) -> None:
    legacy = probe["legacy"]
    stability = probe["stability"]
    ids_only = probe["idsOnly"]
    assert_condition(legacy["isBatch"] is False, "legacy non-batch task should not show batch summary")
    assert_condition(legacy["items"] == [], "legacy non-batch items should be empty")
    assert_condition(stability["isBatch"] is True, "14-5E fixture must remain batch-compatible")
    assert_condition(stability["batchStatus"] == "partial_success", "14-5E batch_status mismatch")
    assert_condition(isinstance(stability["manualReviewItems"], list), "14-5E manualReviewItems fallback must be array")
    assert_condition(ids_only["failedItemIds"] == ["item_failed_001"], "failed_items id-list fallback mismatch")
    assert_condition(ids_only["failedItems"][0]["itemId"] == "item_failed_001", "failed id-list item fallback mismatch")
    push("legacy_compatibility_result", "hermes_console/data/mock_task_001.json", True, "non-batch and 14-5E data remain compatible")


def main() -> int:
    try:
        probe = adapter_probe()
        verify_adapter_batch_display(probe)
        verify_unknown_error_display(probe)
        verify_app_render_source()
        verify_css()
        verify_recent_tasks()
        verify_legacy_compatibility(probe)
    except Exception as exc:  # pragma: no cover - script emits structured failure for shell usage.
        push("unexpected_failure_result", "verify_phase_14_5g_console_batch_display.py", False, str(exc))
        print(json.dumps(REPORT, ensure_ascii=False, indent=2))
        return 1

    print(json.dumps(REPORT, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
