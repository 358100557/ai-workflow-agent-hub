const fs = require("fs");
const path = require("path");
const {
  mapItemSafeImageOutputs,
  buildMappedItemSafeResult,
  buildMappedBatchSafeResult,
} = require("./batchImageSafeOutputMapper");

const rootDir = path.resolve(__dirname, "..");
const batchDir = path.join(rootDir, "hermes_console", "data", "batch_real_runs", "batch_image_demo_001");
const itemIds = ["item_001", "item_002", "item_003", "item_004"];

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(batchDir, relativePath), "utf8"));
}

function writeJson(relativePath, value) {
  fs.writeFileSync(path.join(batchDir, relativePath), `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function readOptionalJson(relativePath) {
  const fullPath = path.join(batchDir, relativePath);
  if (!fs.existsSync(fullPath)) return null;
  return JSON.parse(fs.readFileSync(fullPath, "utf8"));
}

function uniqueImages(images) {
  const seen = new Set();
  const output = [];
  for (const image of images) {
    const ref = image.url || image.path;
    const key = `${image.item_id}|${ref}|${image.source_path || ""}`;
    if (!ref || seen.has(key)) continue;
    seen.add(key);
    output.push(image);
  }
  return output;
}

function itemFailureReview(itemId, itemSafeResult, failedItemReview) {
  const itemReview = readOptionalJson(`items/${itemId}/failure_review.json`);
  const reviewedItem = failedItemReview?.items?.find((item) => item.item_id === itemId);
  return itemSafeResult.failure_review || itemReview?.failure_review || {
    summary: reviewedItem?.safe_reason || "No safe image output was available for this item.",
    safe_reason: reviewedItem?.safe_reason || "EMPTY_OUTPUT",
    next_action: reviewedItem?.next_action || "Prepare a controlled item-only rerun plan before any new provider call.",
    retryable: false,
    error_codes: reviewedItem?.error_codes || ["EMPTY_OUTPUT"],
  };
}

function collectMappedImagesForItem(itemId, itemSafeResult, safeAdapterResult, safeResult) {
  const adapterItem = safeAdapterResult.items?.find((item) => item.item_id === itemId);
  const failedItem = safeResult.failed_items?.find((item) => item.item_id === itemId);
  const artifacts = [itemSafeResult, adapterItem, failedItem].filter(Boolean);
  const mapped = artifacts.flatMap((artifact) => mapItemSafeImageOutputs(itemId, artifact, {
    aspect_ratio: itemSafeResult.aspect_ratio,
  }));
  return uniqueImages(mapped);
}

function buildMappedFailedItem(itemId, itemSafeResult, failureReview) {
  return {
    item_id: itemId,
    mapping_status: "mapped_empty_output",
    failure_reason: "EMPTY_OUTPUT",
    safe_reason: failureReview.safe_reason || "EMPTY_OUTPUT",
    reference_summary: itemSafeResult.reference_summary || {},
  };
}

function buildMappedResultReconciliation(batchTask, safeResult, safeAdapterResult, failedItemReview) {
  const mappedItemResults = itemIds.map((itemId) => {
    const itemSafeResult = readJson(`items/${itemId}/safe_result.json`);
    const mappedImages = collectMappedImagesForItem(itemId, itemSafeResult, safeAdapterResult, safeResult);
    const failureReview = itemFailureReview(itemId, itemSafeResult, failedItemReview);
    const mappedResult = buildMappedItemSafeResult(
      { ...itemSafeResult, failure_review: failureReview },
      mappedImages,
      { item_id: itemId, schema_version: "14-5C" },
    );

    if (mappedImages.length > 0) {
      return {
        item_id: itemId,
        item_result: mappedResult,
        reconciliation_item: {
          item_id: itemId,
          mapping_status: "mapped_success",
          mapped_image_count: mappedImages.length,
          reference_summary: itemSafeResult.reference_summary || {},
        },
      };
    }

    return {
      item_id: itemId,
      item_result: mappedResult,
      reconciliation_item: buildMappedFailedItem(itemId, itemSafeResult, failureReview),
    };
  });

  const mappedBatch = buildMappedBatchSafeResult(safeResult, mappedItemResults.map((item) => item.item_result), {
    batch_id: batchTask.batch_id,
    schema_version: "14-5C",
  });

  return {
    schema_version: "14-5C",
    batch_id: batchTask.batch_id,
    source_phase: "14-4A",
    mapper_phase: "14-5B",
    total_items: mappedBatch.total_items,
    mapped_success_count: mappedBatch.success_count,
    mapped_failed_count: mappedBatch.failed_count,
    mapped_status: mappedBatch.status,
    mapped_safe_outputs: {
      images: mappedBatch.safe_outputs.images,
    },
    mapped_failed_items: mappedItemResults
      .filter((item) => item.item_result.status === "failed")
      .map((item) => item.reconciliation_item),
    counts_consistent: mappedBatch.success_count + mappedBatch.failed_count === mappedBatch.total_items,
    previous_safe_result_status: safeResult.status,
    previous_safe_adapter_result_status: safeAdapterResult.status,
    previous_failure_reason: failedItemReview.failure_reason || "EMPTY_OUTPUT",
    raw_blocked: true,
  };
}

function buildControlledRerunReadiness(batchId, reconciliation) {
  const allStillEmpty = reconciliation.mapped_success_count === 0 && reconciliation.mapped_failed_count === reconciliation.total_items;
  return {
    schema_version: "14-5C",
    batch_id: batchId,
    rerun_recommended: true,
    rerun_allowed_now: false,
    rerun_scope: "item_only_after_mapping_fix_and_operator_confirmation",
    auto_retry: false,
    requires_manual_confirmation: true,
    requires_provider_call: true,
    requires_new_real_run: true,
    requires_mapping_fix: false,
    reason: allStillEmpty
      ? "Existing safe artifacts still contain no mapped images after safe output mapper reconciliation."
      : "Existing safe artifacts mapped partially; remaining failed items still require controlled operator review before rerun.",
    blockers: [
      "manual_confirmation_required_before_rerun",
      "no_auto_retry_allowed",
      "new_provider_call_required_for_rerun",
    ],
    prerequisites: [
      "batch_preflight_accepted",
      "operator_confirms_item_only_scope",
      "safe_output_mapping_enabled",
      "raw_result_blocked",
    ],
    safety_checks_required: [
      "manual_gate_confirmed",
      "batch_video_blocked",
      "concurrency_limit_checked",
      "no_auto_retry",
      "safe_outputs_only",
    ],
    next_action: "Prepare a controlled item-only rerun plan, but do not execute automatically.",
    raw_blocked: true,
  };
}

function buildRerunRequirements(batchId, reconciliation) {
  return {
    schema_version: "14-5C",
    batch_id: batchId,
    allowed_rerun_type: "controlled_item_only_rerun",
    disallowed_rerun_types: [
      "auto_retry",
      "batch_video_rerun",
      "ui_direct_provider_rerun",
      "unbounded_batch_rerun",
    ],
    required_before_rerun: [
      "manual_confirmation",
      "batch_preflight_accepted",
      "initial_max_batch_items_or_configured_limit_checked",
      "provider_capability_checked",
      "safe_output_mapping_enabled",
      "raw_result_blocked",
    ],
    failed_items: reconciliation.mapped_failed_items.map((item) => item.item_id),
    raw_blocked: true,
  };
}

function main() {
  const batchTask = readJson("batch_task.json");
  const safeResult = readJson("safe_result.json");
  const safeAdapterResult = readJson("safe_adapter_result.json");
  readJson("status.json");
  readOptionalJson("result_reconciliation.json");
  readOptionalJson("provider_output_diagnosis.json");
  readOptionalJson("rerun_plan.json");
  const failedItemReview = readOptionalJson("failed_item_review.json") || { items: [] };

  const reconciliation = buildMappedResultReconciliation(batchTask, safeResult, safeAdapterResult, failedItemReview);
  const readiness = buildControlledRerunReadiness(batchTask.batch_id, reconciliation);
  const requirements = buildRerunRequirements(batchTask.batch_id, reconciliation);

  writeJson("mapped_result_reconciliation.json", reconciliation);
  writeJson("controlled_rerun_readiness.json", readiness);
  writeJson("rerun_requirements.json", requirements);

  console.log(JSON.stringify({
    batch_id: batchTask.batch_id,
    mapped_success_count: reconciliation.mapped_success_count,
    mapped_failed_count: reconciliation.mapped_failed_count,
    mapped_status: reconciliation.mapped_status,
    rerun_allowed_now: readiness.rerun_allowed_now,
    auto_retry: readiness.auto_retry,
    raw_blocked: true,
  }, null, 2));
}

if (require.main === module) {
  main();
}

module.exports = {
  buildMappedResultReconciliation,
  buildControlledRerunReadiness,
  buildRerunRequirements,
};
