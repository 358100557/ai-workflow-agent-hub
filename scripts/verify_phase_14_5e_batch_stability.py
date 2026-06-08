from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]


REPORT: dict[str, list[dict[str, Any]]] = {
    "json_parse_result": [],
    "mock_batch_result": [],
    "mapper_result": [],
    "console_fixture_result": [],
    "recent_tasks_result": [],
    "console_normalizer_result": [],
    "provider_async_status_result": [],
    "raw_file_absence_result": [],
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


def verify_mock_batch() -> None:
    code = r"""
const executor = require("./scripts/mockBatchImageExecutor");
const input = require("./docs/examples/batch_preflight.accepted.json");
const batchTask = {
  ...input.batch_task,
  batch_id: "phase14_5e_mock_batch",
  items: input.batch_task.items.map((item, index) => ({
    ...item,
    item_id: `item_${String(index + 1).padStart(3, "0")}`,
    item_index: index,
  })),
};
const result = executor.runMockBatchImageExecution(batchTask, { outcome: "partial_success" });
console.log(JSON.stringify(result));
"""
    result = run_node_json(code)
    assert_condition(result["batch_id"] == "phase14_5e_mock_batch", "mock batch_id missing")
    assert_condition(result["batch_status"] == "partial_success", "mock batch_status must be partial_success")
    assert_condition(result["status"] == "partial_success", "mock legacy status must remain partial_success")
    assert_condition(result["total_items"] == 4, "mock total_items mismatch")
    assert_condition(result["success_count"] == 3, "mock success_count mismatch")
    assert_condition(result["failed_count"] == 1, "mock failed_count mismatch")
    assert_condition(result["running_count"] == 0, "mock running_count mismatch")
    assert_condition(len(result["item_results"]) == 4, "mock item_results length mismatch")
    for item in result["item_results"]:
        assert_condition(item.get("item_id"), "item_id missing")
        assert_condition(item.get("item_status") in {"success", "failed"}, "item_status invalid")
        assert_condition(isinstance(item.get("item_input"), dict), "item_input missing")
        assert_condition(isinstance(item.get("semantic_summary"), dict), "semantic_summary missing")
        assert_condition("reference_roles" in item["semantic_summary"], "semantic_summary.reference_roles missing")
        assert_condition("output_assets" in item, "output_assets missing")
    failed = result["failed_items"][0]
    error = failed.get("error")
    assert_condition(isinstance(error, dict), "failed item error missing")
    for key in ("message", "raw_status", "retryable", "provider", "skill", "created_at"):
        assert_condition(key in error, f"failed item error.{key} missing")
    assert_condition(result["batch_safe_result"]["batch_status"] == "partial_success", "batch_safe_result batch_status mismatch")
    assert_condition("assets" in result["safe_outputs"], "safe_outputs.assets missing")
    push("mock_batch_result", "scripts/mockBatchImageExecutor.js", True, "partial_success and item stability fields valid")


def verify_mapper() -> None:
    code = r"""
const mapper = require("./scripts/batchImageSafeOutputMapper");
const single = require("./docs/examples/batch_output_mapping.single_image_safe_result.json");
const noImages = require("./docs/examples/batch_output_mapping.no_images.json");
const images = mapper.mapItemSafeImageOutputs("item_001", single, { aspect_ratio: "9:16" });
const successItem = mapper.buildMappedItemSafeResult({ item_id: "item_001", item_index: 0 }, images, {
  item_id: "item_001",
  batch_id: "phase14_5e_mapped_batch",
});
const failedItem = mapper.buildMappedItemSafeResult({ item_id: "item_002", item_index: 1, retryable: true }, [], {
  item_id: "item_002",
  batch_id: "phase14_5e_mapped_batch",
});
const batch = mapper.buildMappedBatchSafeResult({ batch_id: "phase14_5e_mapped_batch" }, [successItem, failedItem]);
console.log(JSON.stringify({ successItem, failedItem, batch }));
"""
    value = run_node_json(code)
    success_item = value["successItem"]
    failed_item = value["failedItem"]
    batch = value["batch"]
    assert_condition(success_item["item_status"] == "success", "mapped success item_status mismatch")
    assert_condition(failed_item["item_status"] == "failed", "mapped failed item_status mismatch")
    assert_condition(isinstance(failed_item.get("error"), dict), "mapped failed error missing")
    assert_condition(isinstance(failed_item.get("semantic_summary"), dict), "mapped semantic_summary missing")
    assert_condition(batch["batch_status"] == "partial_success", "mapped batch_status mismatch")
    assert_condition(batch["success_count"] == 1 and batch["failed_count"] == 1, "mapped batch counts mismatch")
    assert_condition(batch["running_count"] == 0, "mapped running_count mismatch")
    assert_condition("assets" in batch["safe_outputs"], "mapped safe_outputs.assets missing")
    push("mapper_result", "scripts/batchImageSafeOutputMapper.js", True, "mapped batch stability fields valid")


def verify_console_fixture() -> None:
    fixture = read_json("hermes_console/data/batch_image_stability_001.json")
    result = fixture["result"]
    adapter = fixture["safe_adapter_result"]
    assert_condition(fixture["task_type"] == "batch_image_generation", "fixture task_type mismatch")
    assert_condition(result["batch_status"] == "partial_success", "fixture result batch_status mismatch")
    assert_condition(result["total_items"] == 4, "fixture total_items mismatch")
    assert_condition(result["success_count"] == 3, "fixture success_count mismatch")
    assert_condition(result["failed_count"] == 1, "fixture failed_count mismatch")
    assert_condition(result["running_count"] == 0, "fixture running_count mismatch")
    assert_condition(len(result["failed_items"]) == 1, "fixture failed_items mismatch")
    assert_condition(isinstance(result["failed_items"][0].get("error"), dict), "fixture failed item error missing")
    assert_condition(isinstance(result.get("semantic_summary"), dict), "fixture semantic_summary missing")
    assert_condition(adapter["batch_status"] == "partial_success", "fixture safe_adapter_result batch_status mismatch")
    assert_condition(len(adapter["items"]) == 4, "fixture safe_adapter_result items missing")
    for item in adapter["items"]:
        assert_condition(isinstance(item.get("item_input"), dict), "adapter item_input missing")
        assert_condition(isinstance(item.get("semantic_summary"), dict), "adapter semantic_summary missing")
    push("console_fixture_result", "hermes_console/data/batch_image_stability_001.json", True, "batch Console fixture valid")


def verify_recent_tasks() -> None:
    tasks = read_json("hermes_console/data/recent_tasks.json")
    batch_tasks = [task for task in tasks if task.get("task_type") == "batch_image_generation"]
    assert_condition(batch_tasks, "recent_tasks does not include a batch task")
    batch = next(task for task in batch_tasks if task.get("id") == "batch_image_stability_001")
    assert_condition(batch.get("total_items") == 4, "recent batch total_items mismatch")
    assert_condition(batch.get("success_count") == 3, "recent batch success_count mismatch")
    assert_condition(batch.get("failed_count") == 1, "recent batch failed_count mismatch")
    push("recent_tasks_result", "hermes_console/data/recent_tasks.json", True, "recent_tasks includes batch task")


def verify_console_normalizer_source() -> None:
    adapter = read_text("hermes_console/workflowDataAdapter.js")
    assert_condition('"assets"' in adapter, "Console output allowlist must include assets")
    assert_condition('rawStatus === "queued"' in adapter, "queued status mapping missing")
    assert_condition('rawStatus === "processing"' in adapter, "processing status mapping missing")
    assert_condition('rawStatus === "partial_success"' in adapter, "partial_success status mapping missing")
    assert_condition("raw.total_items" in adapter, "recent task total_items fallback missing")
    push("console_normalizer_result", "hermes_console/workflowDataAdapter.js", True, "Console normalizer accepts batch and async statuses")


def verify_provider_async_status_source() -> None:
    adapter = read_text("scripts/xiaoyunqueVideoRealRunAdapter.js")
    assert_condition('"queued", "pending", "created"' in adapter, "provider queued/pending states missing")
    assert_condition('"running", "processing", "generating", "in_progress"' in adapter, "provider running states missing")
    assert_condition('"failed", "error", "canceled", "cancelled"' in adapter, "provider failure states missing")
    push("provider_async_status_result", "scripts/xiaoyunqueVideoRealRunAdapter.js", True, "provider async states are classified")


def verify_no_raw_batch_files() -> None:
    roots = [
        ROOT / "hermes_console" / "data" / "batch_real_runs" / "batch_image_demo_001",
        ROOT / "hermes_console" / "data",
    ]
    raw_names = {"raw_result.json", "raw_status.json", "raw_payload.json"}
    hits: list[str] = []
    for root in roots:
        if not root.exists():
            continue
        for path in root.rglob("*"):
            if path.is_file() and path.name in raw_names:
                hits.append(path.relative_to(ROOT).as_posix())
    assert_condition(not hits, f"raw files found: {', '.join(hits)}")
    push("raw_file_absence_result", "hermes_console/data", True, "no raw batch display files found")


def main() -> int:
    ok = True
    checks = [
        verify_mock_batch,
        verify_mapper,
        verify_console_fixture,
        verify_recent_tasks,
        verify_console_normalizer_source,
        verify_provider_async_status_source,
        verify_no_raw_batch_files,
    ]
    for check in checks:
        try:
            check()
        except Exception as exc:  # noqa: BLE001 - verifier reports all failures.
            ok = False
            push("mock_batch_result", check.__name__, False, str(exc))

    print(json.dumps(REPORT, indent=2, ensure_ascii=False))
    if not ok:
        print("final FAIL", file=sys.stderr)
        return 1
    print("final PASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

