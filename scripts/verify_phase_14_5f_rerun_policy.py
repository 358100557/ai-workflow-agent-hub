from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]


REPORT: dict[str, list[dict[str, Any]]] = {
    "json_parse_result": [],
    "retry_classification_result": [],
    "rerun_merge_result": [],
    "mapper_export_result": [],
    "console_fixture_result": [],
    "recent_tasks_result": [],
    "phase_14_5e_compatibility_result": [],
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


def verify_retry_classification() -> None:
    code = r"""
const policy = require("./scripts/batchRerunPolicy");
const retryable = policy.classifyBatchItemError({ message: "provider timed out", raw_status: "provider_timeout" });
const nonRetryable = policy.classifyBatchItemError({ message: "bad request", raw_status: "bad_request" });
const explicitFalseTimeout = policy.classifyBatchItemError({ message: "provider timed out", raw_status: "provider_timeout", retryable: false });
const unknown = policy.decorateBatchItemError({ message: "unknown provider response", raw_status: "unknown" });
const missing = policy.decorateBatchItemError({ message: "adapter returned no status" });
const runningFields = policy.buildBatchRerunFields([
  { item_id: "item_running", item_status: "processing", status: "processing" },
  { item_id: "item_failed", item_status: "failed", status: "failed", error: { raw_status: "provider_timeout", message: "timeout" } },
]);
console.log(JSON.stringify({ retryable, nonRetryable, explicitFalseTimeout, unknown, missing, runningFields }));
"""
    value = run_node_json(code)
    assert_condition(value["retryable"]["retryable"] is True, "provider_timeout must be retryable")
    assert_condition(value["retryable"]["retry_decision"] == "auto_retry_allowed", "provider_timeout decision mismatch")
    assert_condition(value["nonRetryable"]["retryable"] is False, "bad_request must not be retryable")
    assert_condition(value["nonRetryable"]["retry_decision"] == "non_retryable", "bad_request decision mismatch")
    assert_condition(value["explicitFalseTimeout"]["retryable"] is False, "explicit retryable=false must be respected")
    assert_condition(value["explicitFalseTimeout"]["retry_decision"] == "non_retryable", "explicit false decision mismatch")
    assert_condition(value["unknown"]["retryable"] is False, "unknown error must not be retryable")
    assert_condition(value["unknown"]["retry_decision"] == "manual_review_required", "unknown decision mismatch")
    assert_condition(value["unknown"]["rerun_allowed_automatically"] is False, "unknown auto rerun must be false")
    assert_condition(value["missing"]["retry_decision"] == "manual_review_required", "missing raw status must require review")
    assert_condition("item_running" not in value["runningFields"]["failed_item_ids"], "running-like item entered failed_items")
    assert_condition(value["runningFields"]["retryable_items"] == ["item_failed"], "retryable failed item mismatch")
    push("retry_classification_result", "scripts/batchRerunPolicy.js", True, "retryable, non-retryable, manual-review, and running-like rules valid")


def verify_rerun_merge() -> None:
    code = r"""
const policy = require("./scripts/batchRerunPolicy");
const originalBatch = {
  batch_id: "phase14_5f_merge_batch",
  items: [
    {
      item_id: "item_001",
      item_index: 0,
      item_skill_type: "image_generation",
      item_status: "success",
      status: "success",
      safe_outputs: { images: [{ item_id: "item_001", url: "safe://original/item_001.png" }], assets: [] },
      output_assets: [],
      semantic_summary: { reference_roles: ["style_reference"], semantic_warnings: [] },
    },
    {
      item_id: "item_002",
      item_index: 1,
      item_skill_type: "image_generation",
      item_status: "failed",
      status: "failed",
      error: {
        message: "Provider timeout while generating item_002.",
        raw_status: "provider_timeout",
        provider: "mock_batch_image",
        skill: "image_generation",
        created_at: "2026-06-08T11:10:00.000Z",
      },
      safe_outputs: { images: [], assets: [] },
      semantic_summary: {
        layout: "single_product_vertical_ad",
        reference_roles: ["product_identity"],
        locked_elements: ["product_structure"],
        editable_elements: ["background"],
        negative_constraints: ["do_not_change_product_color"],
        semantic_warnings: [],
      },
    },
    {
      item_id: "item_003",
      item_index: 2,
      item_skill_type: "image_generation",
      item_status: "success",
      status: "success",
      safe_outputs: { images: [{ item_id: "item_003", url: "safe://original/item_003.png" }], assets: [] },
      output_assets: [],
      semantic_summary: { reference_roles: ["layout_reference"], semantic_warnings: [] },
    },
    {
      item_id: "item_004",
      item_index: 3,
      item_skill_type: "image_generation",
      item_status: "failed",
      status: "failed",
      error: {
        message: "unknown provider response",
        raw_status: "unknown",
        provider: "mock_batch_image",
        skill: "image_generation",
        created_at: "2026-06-08T11:10:00.000Z",
      },
      safe_outputs: { images: [], assets: [] },
      semantic_summary: { reference_roles: ["lighting_reference"], semantic_warnings: [] },
    },
  ],
};
const rerunBatch = {
  batch_id: "phase14_5f_merge_batch",
  items: [
    {
      item_id: "item_002",
      item_index: 1,
      item_skill_type: "image_generation",
      item_status: "success",
      status: "success",
      safe_outputs: { images: [{ item_id: "item_002", url: "safe://rerun/item_002.png" }], assets: [] },
      output_assets: [],
    },
    {
      item_id: "item_004",
      item_index: 3,
      item_skill_type: "image_generation",
      item_status: "success",
      status: "success",
      safe_outputs: { images: [{ item_id: "item_004", url: "safe://rerun/item_004.png" }], assets: [] },
      output_assets: [],
    },
  ],
};
const merged = policy.mergeRerunBatchResults(originalBatch, rerunBatch, {
  mode: "failed_only",
  rerun_at: "2026-06-08T11:20:00.000Z",
});
console.log(JSON.stringify(merged));
"""
    merged = run_node_json(code)
    items = {item["item_id"]: item for item in merged["items"]}
    assert_condition(merged["batch_status"] == "partial_success", "merged batch_status must remain partial_success")
    assert_condition(merged["success_count"] == 3, "merged success_count mismatch")
    assert_condition(merged["failed_count"] == 1, "merged failed_count mismatch")
    assert_condition(merged["running_count"] == 0, "merged running_count mismatch")
    assert_condition(merged["failed_item_ids"] == ["item_004"], "merged failed_item_ids mismatch")
    assert_condition(merged["retryable_items"] == [], "merged retryable_items should be empty after retryable item success")
    assert_condition(merged["manual_review_items"] == ["item_004"], "manual_review item must remain")
    assert_condition(items["item_001"]["safe_outputs"]["images"][0]["url"] == "safe://original/item_001.png", "success item_001 was overwritten")
    assert_condition(items["item_003"]["safe_outputs"]["images"][0]["url"] == "safe://original/item_003.png", "success item_003 was overwritten")
    assert_condition(items["item_002"]["status"] == "success", "item_002 rerun did not succeed")
    assert_condition(items["item_002"]["retry_count"] == 1, "item_002 retry_count mismatch")
    assert_condition(items["item_002"]["last_error"]["raw_status"] == "provider_timeout", "item_002 last_error lost")
    assert_condition(len(items["item_002"]["retry_history"]) == 2, "item_002 retry_history mismatch")
    assert_condition(items["item_002"]["semantic_summary"]["reference_roles"] == ["product_identity"], "item_002 semantic_summary lost")
    assert_condition(items["item_004"]["status"] == "failed", "manual-review item_004 was auto-rerun")
    assert_condition(items["item_004"]["error"]["retry_decision"] == "manual_review_required", "item_004 unknown decision mismatch")
    assert_condition("item_004" not in merged["rerun_merge"]["applied_item_ids"], "manual-review item applied during failed_only")
    assert_condition(set(merged["rerun_merge"]["preserved_success_item_ids"]) == {"item_001", "item_003"}, "preserved success ids mismatch")
    push("rerun_merge_result", "scripts/batchRerunPolicy.js", True, "failed_only merge preserved successes and skipped manual-review item")


def verify_mapper_exports() -> None:
    code = r"""
const mapper = require("./scripts/batchImageSafeOutputMapper");
const timeout = mapper.classifyBatchItemError({ raw_status: "timeout", message: "timeout" });
const unknown = mapper.classifyBatchItemError({ raw_status: "unknown", message: "unknown" });
console.log(JSON.stringify({
  hasMerge: typeof mapper.mergeRerunBatchResults === "function",
  timeout,
  unknown,
}));
"""
    value = run_node_json(code)
    assert_condition(value["hasMerge"] is True, "mapper must export mergeRerunBatchResults")
    assert_condition(value["timeout"]["rerun_allowed_automatically"] is True, "mapper timeout classification mismatch")
    assert_condition(value["unknown"]["retry_decision"] == "manual_review_required", "mapper unknown classification mismatch")
    push("mapper_export_result", "scripts/batchImageSafeOutputMapper.js", True, "mapper exports retry classification and merge helper")


def verify_console_fixture() -> None:
    fixture = read_json("hermes_console/data/batch_image_rerun_001.json")
    result = fixture["result"]
    items = {item["item_id"]: item for item in result["items"]}
    assert_condition(result["batch_status"] == "partial_success", "fixture result batch_status mismatch")
    assert_condition(result["success_count"] == 3, "fixture success_count mismatch")
    assert_condition(result["failed_count"] == 1, "fixture failed_count mismatch")
    assert_condition(result["manual_review_items"] == ["item_004"], "fixture manual_review_items mismatch")
    assert_condition(result["retryable_items"] == [], "fixture retryable_items should be empty after merge")
    assert_condition(result["rerun_policy"]["supported"] is True, "fixture rerun_policy missing")
    assert_condition("failed_only" in result["rerun_policy"]["modes"], "fixture failed_only mode missing")
    assert_condition("selected_items" in result["rerun_policy"]["modes"], "fixture selected_items mode missing")
    assert_condition(items["item_002"]["retry_count"] == 1, "fixture item_002 retry_count mismatch")
    assert_condition(items["item_002"]["last_error"]["raw_status"] == "provider_timeout", "fixture item_002 last_error mismatch")
    assert_condition(items["item_004"]["error"]["retry_decision"] == "manual_review_required", "fixture unknown decision mismatch")
    assert_condition(items["item_004"]["retryable"] is False, "fixture unknown retryable mismatch")
    assert_condition(items["item_004"]["rerun_allowed_automatically"] is False, "fixture unknown auto rerun mismatch")
    assert_condition(items["item_002"]["semantic_summary"]["reference_roles"] == ["product_identity"], "fixture semantic_summary lost")
    assert_condition(fixture["safe_adapter_result"]["rerun_policy"]["supported"] is True, "safe_adapter_result rerun_policy missing")
    push("console_fixture_result", "hermes_console/data/batch_image_rerun_001.json", True, "rerun Console fixture valid")


def verify_recent_tasks() -> None:
    tasks = read_json("hermes_console/data/recent_tasks.json")
    task = next((item for item in tasks if item.get("id") == "batch_image_rerun_001"), None)
    assert_condition(task is not None, "recent_tasks missing batch_image_rerun_001")
    assert_condition(task.get("batch_status") == "partial_success", "recent rerun batch_status mismatch")
    assert_condition(task.get("manual_review_count") == 1, "recent manual_review_count mismatch")
    assert_condition(task.get("rerun_supported") is True, "recent rerun_supported mismatch")
    adapter = read_text("hermes_console/workflowDataAdapter.js")
    assert_condition("retryableCount" in adapter, "Console adapter retryableCount normalization missing")
    assert_condition("manualReviewCount" in adapter, "Console adapter manualReviewCount normalization missing")
    assert_condition("rerunSupported" in adapter, "Console adapter rerunSupported normalization missing")
    push("recent_tasks_result", "hermes_console/data/recent_tasks.json", True, "recent_tasks carries rerun summary fields")


def verify_phase_14_5e_compatibility() -> None:
    fixture = read_json("hermes_console/data/batch_image_stability_001.json")
    assert_condition(fixture["result"]["schema_version"] == "14-5E", "14-5E fixture schema should remain 14-5E")
    assert_condition(fixture["result"]["batch_status"] == "partial_success", "14-5E fixture batch_status mismatch")
    assert_condition(isinstance(fixture["safe_adapter_result"].get("items"), list), "14-5E adapter items missing")
    assert_condition(isinstance(fixture["result"].get("semantic_summary"), dict), "14-5E semantic_summary missing")
    push("phase_14_5e_compatibility_result", "hermes_console/data/batch_image_stability_001.json", True, "14-5E fixture remains compatible")


def main() -> int:
    ok = True
    checks = [
        verify_retry_classification,
        verify_rerun_merge,
        verify_mapper_exports,
        verify_console_fixture,
        verify_recent_tasks,
        verify_phase_14_5e_compatibility,
    ]
    for check in checks:
        try:
            check()
        except Exception as exc:  # noqa: BLE001 - verifier reports all failures.
            ok = False
            push("unexpected_failure_result", check.__name__, False, str(exc))

    print(json.dumps(REPORT, indent=2, ensure_ascii=False))
    if not ok:
        print("final FAIL", file=sys.stderr)
        return 1
    print("final PASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
