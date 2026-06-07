const fs = require("fs");
const path = require("path");

const rootDir = path.resolve(__dirname, "..");
const batchDir = path.join(rootDir, "hermes_console", "data", "batch_real_runs", "batch_image_demo_001");
const itemIds = ["item_001", "item_002", "item_003", "item_004"];
const possibleCauses = [
  "PROVIDER_RETURN_SCHEMA_MISMATCH",
  "ADAPTER_OUTPUT_MAPPING_MISSING",
  "SAFE_OUTPUT_COLLECTION_MISSING",
  "ITEM_EXECUTOR_RETURNED_EMPTY",
  "ARTIFACT_PATH_NOT_CAPTURED",
  "PROVIDER_EXECUTION_FAILED_WITHOUT_SAFE_OUTPUT",
  "UNKNOWN_EMPTY_OUTPUT",
];

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(batchDir, relativePath), "utf8"));
}

function writeJson(fileName, value) {
  fs.writeFileSync(path.join(batchDir, fileName), `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function firstFailureReason(itemResult, review) {
  const codes = itemResult?.failure_review?.error_codes || review?.failure_review?.error_codes || [];
  return codes[0] || itemResult?.failure_review?.safe_reason || review?.failure_review?.safe_reason || "EMPTY_OUTPUT";
}

function buildFailedItemReview(batchId, itemResults, failureReviews) {
  const items = itemResults.map((itemResult) => {
    const review = failureReviews[itemResult.item_id] || {};
    const failureReview = itemResult.failure_review || review.failure_review || {};
    return {
      item_id: itemResult.item_id,
      status: itemResult.status,
      failure_reason: firstFailureReason(itemResult, review),
      safe_reason: failureReview.safe_reason || "EMPTY_OUTPUT",
      next_action: failureReview.next_action || "Diagnose safe output mapping before any future item rerun.",
      reference_summary: itemResult.reference_summary || {},
      retryable: failureReview.retryable === true,
      error_codes: Array.isArray(failureReview.error_codes) && failureReview.error_codes.length
        ? failureReview.error_codes
        : ["EMPTY_OUTPUT"],
    };
  });

  return {
    schema_version: "14-5A",
    batch_id: batchId,
    total_items: itemResults.length,
    failed_count: items.filter((item) => item.status === "failed").length,
    failure_reason: "EMPTY_OUTPUT",
    items,
    raw_blocked: true,
  };
}

function buildResultReconciliation(batchId, safeResult, safeAdapterResult, statusJson, itemResults, failureReviews) {
  const totalItems = safeResult.total_items || itemResults.length;
  const successCount = safeResult.success_count || 0;
  const failedCount = safeResult.failed_count || 0;
  const safeOutputsImageCount = safeResult.safe_outputs?.images?.length || 0;
  const failedItemsCount = safeResult.failed_items?.length || 0;
  const allFailedItemsHaveFailureReview = itemResults
    .filter((item) => item.status === "failed")
    .every((item) => Boolean(item.failure_review || failureReviews[item.item_id]?.failure_review));

  return {
    schema_version: "14-5A",
    batch_id: batchId,
    total_items: totalItems,
    success_count: successCount,
    failed_count: failedCount,
    safe_outputs_image_count: safeOutputsImageCount,
    failed_items_count: failedItemsCount,
    counts_consistent: successCount + failedCount === totalItems
      && safeOutputsImageCount === successCount
      && failedItemsCount === failedCount
      && itemResults.length === totalItems,
    safe_result_status: safeResult.status,
    safe_adapter_result_status: safeAdapterResult.status,
    status_json_status: statusJson.status,
    status_consistent: safeResult.status === safeAdapterResult.status && safeResult.status === statusJson.status,
    all_failed_items_have_failure_review: allFailedItemsHaveFailureReview,
    raw_blocked: true,
  };
}

function buildProviderOutputDiagnosis(batchId) {
  return {
    schema_version: "14-5A",
    batch_id: batchId,
    diagnosis_type: "provider_output_empty",
    observed_failure_reason: "EMPTY_OUTPUT",
    likely_issue: "provider_or_adapter_returned_no_safe_image_outputs",
    possible_causes: possibleCauses,
    requires_raw_result: false,
    requires_retry: false,
    requires_provider_call: false,
    requires_mapping_fix: true,
    recommended_next_steps: [
      "Check existing single-image real-run safe output contract.",
      "Compare batch wrapper expected output shape with single-image executor safe result shape.",
      "Add safe output mapping test using existing safe artifacts only.",
      "Do not retry until output mapping is verified.",
    ],
    raw_blocked: true,
  };
}

function buildRerunPlan(batchId, failedItems) {
  return {
    schema_version: "14-5A",
    batch_id: batchId,
    rerun_allowed: false,
    rerun_scope: "item_only_after_mapping_fix",
    auto_retry: false,
    requires_provider_output_mapping_fix: true,
    failed_items: failedItems,
    next_action: "diagnose provider output mapping before any rerun",
    raw_blocked: true,
  };
}

function main() {
  const batchTask = readJson("batch_task.json");
  const safeResult = readJson("safe_result.json");
  const safeAdapterResult = readJson("safe_adapter_result.json");
  const statusJson = readJson("status.json");
  const itemResults = itemIds.map((itemId) => readJson(path.join("items", itemId, "safe_result.json")));
  const failureReviews = Object.fromEntries(
    itemIds.map((itemId) => [itemId, readJson(path.join("items", itemId, "failure_review.json"))])
  );

  const batchId = batchTask.batch_id || safeResult.batch_id || "batch_image_demo_001";
  const failedItemReview = buildFailedItemReview(batchId, itemResults, failureReviews);
  const resultReconciliation = buildResultReconciliation(
    batchId,
    safeResult,
    safeAdapterResult,
    statusJson,
    itemResults,
    failureReviews
  );
  const providerOutputDiagnosis = buildProviderOutputDiagnosis(batchId);
  const rerunPlan = buildRerunPlan(
    batchId,
    failedItemReview.items.filter((item) => item.status === "failed").map((item) => item.item_id)
  );

  writeJson("failed_item_review.json", failedItemReview);
  writeJson("result_reconciliation.json", resultReconciliation);
  writeJson("provider_output_diagnosis.json", providerOutputDiagnosis);
  writeJson("rerun_plan.json", rerunPlan);

  console.log(JSON.stringify({
    batch_id: batchId,
    total_items: failedItemReview.total_items,
    failed_count: failedItemReview.failed_count,
    failure_reason: failedItemReview.failure_reason,
    counts_consistent: resultReconciliation.counts_consistent,
    status_consistent: resultReconciliation.status_consistent,
    rerun_allowed: rerunPlan.rerun_allowed,
    raw_blocked: true,
  }, null, 2));
}

main();
