const { validateBatchPreflight } = require("./batchPreflightValidator");

const SCHEMA_VERSION = "14-3A";
const DEFAULT_LIMIT_SCOPE = "phase14_mvp_preview_mock_first_controlled_real_run";

function getItems(batchTask) {
  return Array.isArray(batchTask && batchTask.items) ? batchTask.items : [];
}

function getConstraints(batchTask) {
  return (batchTask && (batchTask.batch_constraints || batchTask.constraints)) || {};
}

function safeId(value, fallback) {
  const raw = String(value || fallback || "item").toLowerCase();
  const clean = raw.replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  return clean || "item";
}

function buildReferenceSummary(item) {
  const referenceAssets = Array.isArray(item && item.reference_assets) ? item.reference_assets : [];
  const standardRoles = Array.from(
    new Set(referenceAssets.map((asset) => asset && asset.standard_role).filter(Boolean))
  );
  const customRolesCount = referenceAssets.filter((asset) => asset && asset.custom_role).length;

  return {
    reference_count: referenceAssets.length,
    standard_roles: standardRoles,
    custom_roles_count: customRolesCount,
    layout_constraints_present: Boolean(item && item.layout_constraints && Object.keys(item.layout_constraints).length),
    postprocess_policy_present: Boolean(item && item.postprocess_policy && Object.keys(item.postprocess_policy).length),
  };
}

function summarizePreflight(result) {
  return {
    schema_version: result.schema_version,
    ok: result.ok,
    status: result.status,
    safe_to_execute: result.safe_to_execute,
    reason_codes: Array.isArray(result.reason_codes) ? result.reason_codes : [],
  };
}

function createMockBatchExecutionPlan(batchTask) {
  const items = getItems(batchTask);
  const constraints = getConstraints(batchTask);

  return {
    schema_version: SCHEMA_VERSION,
    batch_id: batchTask && batchTask.batch_id ? batchTask.batch_id : "batch_mock_unknown",
    mode: "mock",
    total_items: items.length,
    planned_items: items.map((item, index) => ({
      item_id: item.item_id || `item_${String(index + 1).padStart(3, "0")}`,
      item_index: Number.isInteger(item.item_index) ? item.item_index : index,
      item_skill_type: item.item_skill_type || "image_generation",
      output_count: Number(item.output_count || 0),
      aspect_ratio: item.aspect_ratio || null,
      reference_summary: buildReferenceSummary(item),
    })),
    initial_max_batch_items: constraints.initial_max_batch_items || 4,
    limit_scope: constraints.limit_scope || DEFAULT_LIMIT_SCOPE,
    manual_gate_confirmed: Boolean(batchTask && batchTask.manual_gate && batchTask.manual_gate.confirmed),
    preflight_status: "pending",
    real_run_blocked: true,
    provider_called: false,
  };
}

function buildMockBatchFailureReview(item, reason) {
  const safeReason = reason || "Mock item failed by requested mock outcome.";

  return {
    schema_version: SCHEMA_VERSION,
    item_id: item && item.item_id ? item.item_id : "mock_item_unknown",
    item_index: Number.isInteger(item && item.item_index) ? item.item_index : 0,
    failure_review: {
      summary: "Mock batch item did not complete.",
      safe_reason: safeReason,
      next_action: "Review the item request before a future controlled execution.",
      retryable: false,
      error_codes: ["MOCK_BATCH_ITEM_FAILED"],
    },
  };
}

function buildMockBatchItemResult(item, outcome) {
  const isSuccess = outcome === "success";
  const itemId = item && item.item_id ? item.item_id : "mock_item_unknown";
  const itemIndex = Number.isInteger(item && item.item_index) ? item.item_index : 0;
  const aspectRatio = item && item.aspect_ratio ? item.aspect_ratio : "9:16";
  const failureReview = isSuccess ? null : buildMockBatchFailureReview(item, "Mock item marked failed for smoke coverage.").failure_review;

  return {
    schema_version: SCHEMA_VERSION,
    item_id: itemId,
    item_index: itemIndex,
    item_skill_type: "image_generation",
    status: isSuccess ? "success" : "failed",
    output_count: isSuccess ? 1 : 0,
    aspect_ratio: aspectRatio,
    safe_outputs: {
      images: isSuccess
        ? [
            {
              url: `safe://mock-batch-image/${safeId(itemId, `item_${itemIndex + 1}`)}.png`,
              type: "image_link",
              item_id: itemId,
              aspect_ratio: aspectRatio,
            },
          ]
        : [],
    },
    reference_summary: buildReferenceSummary(item),
    failure_review: failureReview,
    raw_blocked: true,
  };
}

function buildMockBatchSafeResult(batchTask, itemResults) {
  const results = Array.isArray(itemResults) ? itemResults : [];
  const successItems = results.filter((item) => item.status === "success");
  const failedItems = results.filter((item) => item.status === "failed");
  const safeImages = successItems.flatMap((item) => item.safe_outputs && Array.isArray(item.safe_outputs.images) ? item.safe_outputs.images : []);
  const status = failedItems.length === 0 ? "success" : successItems.length === 0 ? "failed" : "partial_success";

  return {
    schema_version: SCHEMA_VERSION,
    batch_id: batchTask && batchTask.batch_id ? batchTask.batch_id : "batch_mock_unknown",
    ok: status !== "failed",
    status,
    total_items: results.length,
    success_count: successItems.length,
    failed_count: failedItems.length,
    safe_outputs: {
      images: safeImages,
    },
    failed_items: failedItems.map((item) => ({
      item_id: item.item_id,
      item_index: item.item_index,
      item_skill_type: item.item_skill_type,
      status: item.status,
      failure_review: item.failure_review,
    })),
    raw_blocked: true,
  };
}

function chooseItemOutcome(index, totalItems, outcome) {
  if (outcome === "all_success") return "success";
  if (outcome === "all_failed") return "failed";
  if (outcome === "partial_success") return index < Math.max(0, totalItems - 1) ? "success" : "failed";
  return "failed";
}

function runMockBatchImageExecution(batchTask, options = {}) {
  const requestedOutcome = options.outcome || "partial_success";
  const preflight = validateBatchPreflight({
    schema_version: "14-2A",
    batch_task: batchTask,
    provider_capability: {
      capability_id: "mock_batch_image",
      supports_batch_image: true,
    },
    execution_context: {
      requested_mode: "mock",
      is_batch_request: true,
    },
    safety_policy: {
      requires_safe_outputs: true,
      allow_sensitive_fields: false,
    },
  });
  const executionPlan = createMockBatchExecutionPlan(batchTask);
  executionPlan.preflight_status = preflight.status;

  if (!preflight.ok) {
    const rejectedResult = {
      schema_version: SCHEMA_VERSION,
      batch_id: batchTask && batchTask.batch_id ? batchTask.batch_id : "batch_mock_unknown",
      mode: "mock",
      ok: false,
      status: "failed",
      preflight_result: summarizePreflight(preflight),
      execution_plan: executionPlan,
      total_items: 0,
      item_results: [],
      success_count: 0,
      failed_count: 0,
      safe_outputs: { images: [] },
      failed_items: [],
      batch_safe_result: {
        schema_version: SCHEMA_VERSION,
        batch_id: batchTask && batchTask.batch_id ? batchTask.batch_id : "batch_mock_unknown",
        ok: false,
        status: "failed",
        total_items: 0,
        success_count: 0,
        failed_count: 0,
        safe_outputs: { images: [] },
        failed_items: [],
        raw_blocked: true,
      },
      raw_blocked: true,
    };
    return rejectedResult;
  }

  const items = getItems(batchTask);
  const itemResults = items.map((item, index) => buildMockBatchItemResult(item, chooseItemOutcome(index, items.length, requestedOutcome)));
  const batchSafeResult = buildMockBatchSafeResult(batchTask, itemResults);

  return {
    schema_version: SCHEMA_VERSION,
    batch_id: batchTask.batch_id,
    mode: "mock",
    ok: batchSafeResult.ok,
    status: batchSafeResult.status,
    preflight_result: summarizePreflight(preflight),
    execution_plan: executionPlan,
    total_items: itemResults.length,
    item_results: itemResults,
    success_count: batchSafeResult.success_count,
    failed_count: batchSafeResult.failed_count,
    safe_outputs: batchSafeResult.safe_outputs,
    failed_items: batchSafeResult.failed_items,
    batch_safe_result: batchSafeResult,
    raw_blocked: true,
  };
}

module.exports = {
  createMockBatchExecutionPlan,
  runMockBatchImageExecution,
  buildMockBatchItemResult,
  buildMockBatchSafeResult,
  buildMockBatchFailureReview,
};
