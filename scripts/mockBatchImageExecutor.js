const { validateBatchPreflight } = require("./batchPreflightValidator");
const rerunPolicy = require("./batchRerunPolicy");

const SCHEMA_VERSION = "14-5F";
const DEFAULT_LIMIT_SCOPE = "phase14_mvp_preview_mock_first_controlled_real_run";
const DEFAULT_SKILL_TYPE = "image_generation";
const DEFAULT_MOCK_PROVIDER = "mock_batch_image";

const PENDING_ITEM_STATUSES = new Set(["created", "preview_ready", "waiting_approval"]);
const RUNNING_ITEM_STATUSES = new Set(["running"]);
const SUCCESS_ITEM_STATUSES = new Set(["success", "succeeded", "completed", "done"]);
const FAILED_ITEM_STATUSES = new Set(["failed", "error", "timeout", "cancelled", "canceled"]);
const SKIPPED_ITEM_STATUSES = new Set(["skipped"]);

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

function compactObject(value) {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined));
}

function truncateText(value, limit = 180) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text.length > limit ? `${text.slice(0, limit - 3)}...` : text;
}

function referenceRoles(item) {
  const referenceAssets = Array.isArray(item && item.reference_assets) ? item.reference_assets : [];
  return Array.from(new Set(referenceAssets.map((asset) => asset && asset.standard_role).filter(Boolean)));
}

function flattenStringList(values) {
  const result = [];
  for (const value of values) {
    if (Array.isArray(value)) {
      for (const item of value) {
        const text = String(item || "").trim();
        if (text && !result.includes(text)) result.push(text);
      }
    }
  }
  return result;
}

function buildSemanticSummary(item, warnings = []) {
  const referenceAssets = Array.isArray(item && item.reference_assets) ? item.reference_assets : [];
  const existing = item && item.semantic_summary && typeof item.semantic_summary === "object" ? item.semantic_summary : {};
  return {
    intent_type: existing.intent_type || null,
    subject_count: Number.isFinite(Number(existing.subject_count)) ? Number(existing.subject_count) : null,
    product_count: Number.isFinite(Number(existing.product_count)) ? Number(existing.product_count) : null,
    layout: existing.layout || item?.layout_constraints?.composition || null,
    reference_roles: Array.isArray(existing.reference_roles) && existing.reference_roles.length
      ? existing.reference_roles
      : referenceRoles(item),
    locked_elements: Array.isArray(existing.locked_elements) && existing.locked_elements.length
      ? existing.locked_elements
      : flattenStringList(referenceAssets.map((asset) => asset && asset.preserve)),
    editable_elements: Array.isArray(existing.editable_elements) && existing.editable_elements.length
      ? existing.editable_elements
      : flattenStringList(referenceAssets.map((asset) => asset && asset.allow_change)),
    negative_constraints: Array.isArray(existing.negative_constraints) ? existing.negative_constraints : [],
    semantic_warnings: Array.from(new Set([
      ...(Array.isArray(existing.semantic_warnings) ? existing.semantic_warnings : []),
      ...warnings,
    ])),
  };
}

function buildItemInput(item, itemId, itemIndex) {
  const referenceAssets = Array.isArray(item && item.reference_assets) ? item.reference_assets : [];
  return {
    item_id: itemId,
    item_index: itemIndex,
    item_prompt: String(item?.prompt || ""),
    item_references: referenceAssets.map((asset) => compactObject({
      asset_id: asset && asset.asset_id,
      type: asset && asset.type,
      standard_role: asset && asset.standard_role,
      custom_role: asset && asset.custom_role,
      priority: asset && asset.priority,
      required: asset && asset.required,
    })),
    aspect_ratio: item?.aspect_ratio || null,
    output_count: Number(item?.output_count || 0),
    constraints: item && item.constraints && typeof item.constraints === "object" ? item.constraints : {},
  };
}

function buildContextIsolation(item, batchTask) {
  const warnings = [];
  if (!String(item?.prompt || "").trim()) warnings.push("possible_context_leak");
  if (!Array.isArray(item?.reference_assets) && Array.isArray(batchTask?.reference_assets)) {
    warnings.push("possible_reference_reuse");
  }
  return {
    isolated: warnings.length === 0,
    uses_item_prompt: Boolean(String(item?.prompt || "").trim()),
    uses_item_references: Array.isArray(item?.reference_assets),
    item_reference_count: Array.isArray(item?.reference_assets) ? item.reference_assets.length : 0,
    warnings,
  };
}

function normalizeItemStatus(status) {
  const normalized = String(status || "").toLowerCase();
  if (SUCCESS_ITEM_STATUSES.has(normalized)) return "success";
  if (FAILED_ITEM_STATUSES.has(normalized)) return "failed";
  if (RUNNING_ITEM_STATUSES.has(normalized)) return "running";
  if (PENDING_ITEM_STATUSES.has(normalized)) return normalized;
  if (SKIPPED_ITEM_STATUSES.has(normalized)) return "skipped";
  return "created";
}

function summarizeItemStatuses(itemResults) {
  const counts = {
    total_items: itemResults.length,
    success_count: 0,
    failed_count: 0,
    running_count: 0,
    skipped_count: 0,
    pending_count: 0,
  };
  for (const item of itemResults) {
    const status = normalizeItemStatus(item && (item.item_status || item.status));
    if (status === "success") counts.success_count += 1;
    else if (status === "failed") counts.failed_count += 1;
    else if (status === "running") counts.running_count += 1;
    else if (status === "skipped") counts.skipped_count += 1;
    else counts.pending_count += 1;
  }
  return counts;
}

function batchStatusFromCounts(counts) {
  if (counts.total_items === 0) return "failed";
  if (counts.running_count > 0 || counts.pending_count > 0) return "running";
  if (counts.success_count === counts.total_items) return "all_success";
  if (counts.failed_count === counts.total_items) return "failed";
  if (counts.skipped_count === counts.total_items) return "skipped";
  if (counts.success_count > 0 && counts.failed_count > 0) return "partial_success";
  if (counts.success_count > 0 && counts.skipped_count > 0) return "partial_success";
  return "failed";
}

function legacyStatusFromBatchStatus(batchStatus) {
  if (batchStatus === "all_success") return "success";
  return batchStatus;
}

function buildOutputAssets(images, itemId, batchId) {
  return (Array.isArray(images) ? images : []).map((image, index) => compactObject({
    asset_id: `${itemId}_asset_${String(index + 1).padStart(3, "0")}`,
    asset_type: "image",
    url: image && image.url,
    path: image && image.path,
    display_safe: true,
    created_by_skill: DEFAULT_SKILL_TYPE,
    source_task_id: batchId || null,
    source_item_id: itemId,
    metadata: {
      aspect_ratio: image && image.aspect_ratio,
      type: image && image.type,
    },
  }));
}

function buildItemError(item, reason, createdAt, retryable = false) {
  return rerunPolicy.decorateBatchItemError({
    message: reason || "Mock batch item did not complete.",
    raw_status: reason || "mock_failed",
    retryable: Boolean(retryable),
    provider: DEFAULT_MOCK_PROVIDER,
    skill: item?.item_skill_type || DEFAULT_SKILL_TYPE,
    created_at: createdAt,
  });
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
  const createdAt = new Date().toISOString();
  const contextIsolation = buildContextIsolation(item);
  const images = isSuccess
    ? [
        {
          url: `safe://mock-batch-image/${safeId(itemId, `item_${itemIndex + 1}`)}.png`,
          type: "image_link",
          item_id: itemId,
          aspect_ratio: aspectRatio,
        },
      ]
    : [];
  const outputAssets = buildOutputAssets(images, itemId, "batch_mock_unknown");
  const error = isSuccess ? null : buildItemError(item, "mock_failed", createdAt, false);

  return rerunPolicy.ensureItemRetryMetadata({
    schema_version: SCHEMA_VERSION,
    item_id: itemId,
    item_index: itemIndex,
    item_skill_type: item?.item_skill_type || DEFAULT_SKILL_TYPE,
    item_status: isSuccess ? "success" : "failed",
    status: isSuccess ? "success" : "failed",
    input_summary: truncateText(item && item.prompt),
    item_input: buildItemInput(item, itemId, itemIndex),
    output_count: isSuccess ? 1 : 0,
    aspect_ratio: aspectRatio,
    safe_outputs: {
      images,
      assets: outputAssets,
    },
    output_assets: outputAssets,
    error,
    retryable: error ? error.retryable : false,
    reference_summary: buildReferenceSummary(item),
    semantic_summary: buildSemanticSummary(item, contextIsolation.warnings),
    context_isolation: contextIsolation,
    failure_review: failureReview,
    raw_blocked: true,
    updated_at: createdAt,
  }, {
    provider: DEFAULT_MOCK_PROVIDER,
    skill: item?.item_skill_type || DEFAULT_SKILL_TYPE,
    created_at: createdAt,
  });
}

function buildMockBatchSafeResult(batchTask, itemResults) {
  const results = (Array.isArray(itemResults) ? itemResults : []).map((item) => rerunPolicy.ensureItemRetryMetadata(item, {
    provider: DEFAULT_MOCK_PROVIDER,
    skill: item?.item_skill_type || DEFAULT_SKILL_TYPE,
    created_at: item?.updated_at,
  }));
  const successItems = results.filter((item) => normalizeItemStatus(item.item_status || item.status) === "success");
  const failedItems = results.filter((item) => normalizeItemStatus(item.item_status || item.status) === "failed");
  const safeImages = successItems.flatMap((item) => item.safe_outputs && Array.isArray(item.safe_outputs.images) ? item.safe_outputs.images : []);
  const statusCounts = summarizeItemStatuses(results);
  const batchStatus = batchStatusFromCounts(statusCounts);
  const status = legacyStatusFromBatchStatus(batchStatus);
  const outputAssets = buildOutputAssets(safeImages, "batch", batchTask && batchTask.batch_id ? batchTask.batch_id : "batch_mock_unknown");

  return {
    schema_version: SCHEMA_VERSION,
    batch_id: batchTask && batchTask.batch_id ? batchTask.batch_id : "batch_mock_unknown",
    ok: status !== "failed",
    batch_status: batchStatus,
    status,
    total_items: statusCounts.total_items,
    success_count: statusCounts.success_count,
    failed_count: statusCounts.failed_count,
    running_count: statusCounts.running_count,
    safe_outputs: {
      images: safeImages,
      assets: outputAssets,
    },
    output_assets: outputAssets,
    item_statuses: results.map((item) => ({
      item_id: item.item_id,
      item_index: item.item_index,
      item_status: normalizeItemStatus(item.item_status || item.status),
      status: normalizeItemStatus(item.item_status || item.status),
      retryable: Boolean(item.retryable),
      retry_decision: item.retry_decision || null,
      rerun_allowed_automatically: Boolean(item.rerun_allowed_automatically),
      retry_count: Number(item.retry_count || 0),
    })),
    semantic_summary: {
      semantic_warnings: Array.from(new Set(results.flatMap((item) => item.semantic_summary?.semantic_warnings || []))),
    },
    failed_items: rerunPolicy.buildFailedItemSummaries(failedItems),
    ...rerunPolicy.buildBatchRerunFields(results),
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
    const items = getItems(batchTask);
    const rejectedItems = items.map((item, index) => {
      const itemId = item.item_id || `item_${String(index + 1).padStart(3, "0")}`;
      return buildMockBatchItemResult({ ...item, item_id: itemId, item_index: index }, "failed");
    });
    const rejectedSafeResult = buildMockBatchSafeResult(batchTask, rejectedItems);
    const rejectedResult = {
      schema_version: SCHEMA_VERSION,
      batch_id: batchTask && batchTask.batch_id ? batchTask.batch_id : "batch_mock_unknown",
      mode: "mock",
      ok: false,
      status: "failed",
      batch_status: "failed",
      preflight_result: summarizePreflight(preflight),
      execution_plan: executionPlan,
      total_items: rejectedSafeResult.total_items,
      item_results: rejectedItems,
      success_count: 0,
      failed_count: rejectedSafeResult.failed_count,
      running_count: 0,
      safe_outputs: rejectedSafeResult.safe_outputs,
      output_assets: rejectedSafeResult.output_assets,
      failed_items: rejectedSafeResult.failed_items,
      failed_item_ids: rejectedSafeResult.failed_item_ids,
      retryable_items: rejectedSafeResult.retryable_items,
      non_retryable_items: rejectedSafeResult.non_retryable_items,
      manual_review_items: rejectedSafeResult.manual_review_items,
      rerun_policy: rejectedSafeResult.rerun_policy,
      batch_safe_result: rejectedSafeResult,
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
    batch_status: batchSafeResult.batch_status,
    preflight_result: summarizePreflight(preflight),
    execution_plan: executionPlan,
    total_items: itemResults.length,
    item_results: itemResults,
    success_count: batchSafeResult.success_count,
    failed_count: batchSafeResult.failed_count,
    running_count: batchSafeResult.running_count,
    safe_outputs: batchSafeResult.safe_outputs,
    output_assets: batchSafeResult.output_assets,
    failed_items: batchSafeResult.failed_items,
    failed_item_ids: batchSafeResult.failed_item_ids,
    retryable_items: batchSafeResult.retryable_items,
    non_retryable_items: batchSafeResult.non_retryable_items,
    manual_review_items: batchSafeResult.manual_review_items,
    rerun_policy: batchSafeResult.rerun_policy,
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
  classifyBatchItemError: rerunPolicy.classifyBatchItemError,
  mergeRerunBatchResults: rerunPolicy.mergeRerunBatchResults,
};
