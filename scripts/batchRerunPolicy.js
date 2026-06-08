const DEFAULT_RERUN_POLICY_NOTE = "Phase 14-5F supports data-level rerun policy and mock rerun validation. Full UI rerun action is not implemented in this phase.";

const RUNNING_ITEM_STATUSES = new Set(["running", "processing", "queued", "pending"]);
const SUCCESS_ITEM_STATUSES = new Set(["success", "succeeded", "completed", "done"]);
const FAILED_ITEM_STATUSES = new Set(["failed", "error", "timeout", "cancelled", "canceled"]);
const PENDING_ITEM_STATUSES = new Set(["created", "preview_ready", "waiting_approval"]);

const RETRYABLE_ERROR_TOKENS = new Set([
  "timeout",
  "provider_timeout",
  "provider_running_timeout",
  "temporary_network_error",
  "network_error",
  "queued_too_long",
  "processing_timeout",
  "rate_limited",
  "server_error",
  "safe_batch_item_timeout",
]);

const NON_RETRYABLE_ERROR_TOKENS = new Set([
  "invalid_prompt",
  "missing_reference",
  "invalid_api_key",
  "unauthorized",
  "unsupported_size",
  "empty_input",
  "bad_request",
  "content_policy_rejected",
  "safe_batch_preflight_rejected",
]);

const MANUAL_REVIEW_ERROR_TOKENS = new Set([
  "unknown",
  "unexpected_response",
  "unclassified_error",
  "missing_raw_status",
  "empty_error",
  "empty_output",
  "schema_mismatch",
  "adapter_unexpected_state",
]);

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function compactObject(value) {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined));
}

function normalizeToken(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function normalizeItemStatus(status) {
  const normalized = normalizeToken(status);
  if (SUCCESS_ITEM_STATUSES.has(normalized)) return "success";
  if (FAILED_ITEM_STATUSES.has(normalized)) return "failed";
  if (RUNNING_ITEM_STATUSES.has(normalized)) return "running";
  if (PENDING_ITEM_STATUSES.has(normalized)) return normalized;
  if (normalized === "skipped") return "skipped";
  return "created";
}

function summarizeItemStatuses(itemResults) {
  const counts = {
    total_items: Array.isArray(itemResults) ? itemResults.length : 0,
    success_count: 0,
    failed_count: 0,
    running_count: 0,
    skipped_count: 0,
    pending_count: 0,
  };
  for (const item of Array.isArray(itemResults) ? itemResults : []) {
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
  if (!counts || counts.total_items === 0) return "failed";
  if (counts.running_count > 0 || counts.pending_count > 0) return "running";
  if (counts.success_count === counts.total_items) return "all_success";
  if (counts.failed_count === counts.total_items) return "failed";
  if (counts.skipped_count === counts.total_items) return "skipped";
  if (counts.success_count > 0 && (counts.failed_count > 0 || counts.skipped_count > 0)) return "partial_success";
  return "failed";
}

function legacyStatusFromBatchStatus(batchStatus) {
  return batchStatus === "all_success" ? "success" : batchStatus;
}

function hasExplicitRetryable(error) {
  return isObject(error) && typeof error.retryable === "boolean";
}

function errorText(error) {
  if (!isObject(error)) return "";
  return [
    error.raw_status,
    error.rawStatus,
    error.status,
    error.error_type,
    error.errorType,
    error.code,
    error.message,
  ].map((value) => normalizeToken(value)).filter(Boolean).join(" ");
}

function hasAnyToken(text, tokens) {
  return [...tokens].some((token) => text.split(/\s+/).includes(token) || text.includes(token));
}

function classifyBatchItemError(error) {
  if (!isObject(error) || Object.keys(error).length === 0) {
    return {
      retryable: false,
      retry_decision: "manual_review_required",
      rerun_allowed_automatically: false,
      reason: "empty_error",
    };
  }

  const rawStatus = normalizeToken(error.raw_status || error.rawStatus || error.status || error.error_type || error.errorType);
  const text = errorText(error);
  const explicitRetryable = hasExplicitRetryable(error);

  if (error.retry_decision === "auto_retry_allowed" || error.rerun_allowed_automatically === true) {
    return {
      retryable: true,
      retry_decision: "auto_retry_allowed",
      rerun_allowed_automatically: true,
      reason: error.retry_reason || rawStatus || "explicit_auto_retry",
    };
  }

  if (explicitRetryable && error.retryable === true) {
    return {
      retryable: true,
      retry_decision: "auto_retry_allowed",
      rerun_allowed_automatically: true,
      reason: rawStatus || "explicit_retryable_true",
    };
  }

  if (explicitRetryable && error.retryable === false) {
    if (!rawStatus || MANUAL_REVIEW_ERROR_TOKENS.has(rawStatus) || hasAnyToken(text, MANUAL_REVIEW_ERROR_TOKENS)) {
      return {
        retryable: false,
        retry_decision: "manual_review_required",
        rerun_allowed_automatically: false,
        reason: rawStatus || "explicit_retryable_false_manual_review",
      };
    }
    return {
      retryable: false,
      retry_decision: "non_retryable",
      rerun_allowed_automatically: false,
      reason: rawStatus || "explicit_retryable_false",
    };
  }

  if (rawStatus && (RETRYABLE_ERROR_TOKENS.has(rawStatus) || hasAnyToken(text, RETRYABLE_ERROR_TOKENS))) {
    return {
      retryable: true,
      retry_decision: "auto_retry_allowed",
      rerun_allowed_automatically: true,
      reason: rawStatus || "retryable_error",
    };
  }

  if (!rawStatus && !text) {
    return {
      retryable: false,
      retry_decision: "manual_review_required",
      rerun_allowed_automatically: false,
      reason: "empty_error",
    };
  }

  if (!rawStatus) {
    return {
      retryable: false,
      retry_decision: "manual_review_required",
      rerun_allowed_automatically: false,
      reason: "missing_raw_status",
    };
  }

  if (MANUAL_REVIEW_ERROR_TOKENS.has(rawStatus) || hasAnyToken(text, MANUAL_REVIEW_ERROR_TOKENS)) {
    return {
      retryable: false,
      retry_decision: "manual_review_required",
      rerun_allowed_automatically: false,
      reason: rawStatus || "unknown_error",
    };
  }

  if (NON_RETRYABLE_ERROR_TOKENS.has(rawStatus) || hasAnyToken(text, NON_RETRYABLE_ERROR_TOKENS)) {
    return {
      retryable: false,
      retry_decision: "non_retryable",
      rerun_allowed_automatically: false,
      reason: rawStatus || "non_retryable_error",
    };
  }

  return {
    retryable: false,
    retry_decision: "manual_review_required",
    rerun_allowed_automatically: false,
    reason: rawStatus || "unknown_error",
  };
}

function isRetryableBatchItemError(error) {
  return classifyBatchItemError(error).rerun_allowed_automatically === true;
}

function decorateBatchItemError(error, defaults = {}) {
  const base = isObject(error) ? error : {};
  const rawStatus = base.raw_status || base.rawStatus || base.status || defaults.raw_status || "unknown";
  const decoratedBase = {
    message: base.message || defaults.message || "unknown provider response",
    raw_status: rawStatus,
    retryable: typeof base.retryable === "boolean" ? base.retryable : undefined,
    provider: base.provider || defaults.provider || null,
    skill: base.skill || defaults.skill || null,
    created_at: base.created_at || base.createdAt || defaults.created_at || null,
  };
  const decision = classifyBatchItemError(decoratedBase);
  return compactObject({
    ...decoratedBase,
    retryable: decision.retryable,
    retry_decision: decision.retry_decision,
    rerun_allowed_automatically: decision.rerun_allowed_automatically,
    retry_reason: decision.reason,
  });
}

function buildRerunPolicy(options = {}) {
  return {
    supported: true,
    modes: ["failed_only", "selected_items"],
    default_mode: "failed_only",
    selected_item_ids: Array.isArray(options.selected_item_ids) ? options.selected_item_ids : [],
    auto_rerun_allowed_for: ["retryable_items"],
    manual_review_required_for: ["manual_review_items"],
    notes: options.notes || DEFAULT_RERUN_POLICY_NOTE,
  };
}

function retryHistoryEntryFromError(error, attempt, status = "failed") {
  const decorated = decorateBatchItemError(error);
  return compactObject({
    attempt,
    status,
    message: decorated.message,
    raw_status: decorated.raw_status,
    retryable: decorated.retryable,
    retry_decision: decorated.retry_decision,
    rerun_allowed_automatically: decorated.rerun_allowed_automatically,
    created_at: decorated.created_at,
  });
}

function buildRetryHistory(item, decoratedError, status) {
  const existing = Array.isArray(item && item.retry_history) ? item.retry_history : [];
  if (existing.length > 0) return existing;
  if (status !== "failed" || !decoratedError) return [];
  return [retryHistoryEntryFromError(decoratedError, 1, "failed")];
}

function ensureItemRetryMetadata(item, defaults = {}) {
  const base = isObject(item) ? item : {};
  const status = normalizeItemStatus(base.item_status || base.status);
  const retryCount = Number.isFinite(Number(base.retry_count)) ? Number(base.retry_count) : 0;
  const decoratedError = status === "failed"
    ? decorateBatchItemError(base.error || {
        message: base.failure_reason || defaults.message,
        raw_status: base.failure_reason || base.status,
        retryable: base.retryable,
      }, {
        provider: defaults.provider,
        skill: base.item_skill_type || defaults.skill,
        created_at: base.updated_at || defaults.created_at,
      })
    : null;
  const lastError = base.last_error
    ? decorateBatchItemError(base.last_error, defaults)
    : decoratedError;

  return {
    ...base,
    item_status: status,
    status,
    error: decoratedError,
    retryable: decoratedError ? decoratedError.retryable : false,
    retry_decision: decoratedError ? decoratedError.retry_decision : null,
    rerun_allowed_automatically: decoratedError ? decoratedError.rerun_allowed_automatically : false,
    retry_count: retryCount,
    last_error: lastError || null,
    retry_history: buildRetryHistory(base, decoratedError, status),
  };
}

function buildFailedItemSummaries(items) {
  return (Array.isArray(items) ? items : [])
    .filter((item) => normalizeItemStatus(item && (item.item_status || item.status)) === "failed")
    .map((item) => {
      const withRetry = ensureItemRetryMetadata(item);
      return {
        item_id: withRetry.item_id,
        item_index: withRetry.item_index,
        item_skill_type: withRetry.item_skill_type,
        item_status: "failed",
        status: "failed",
        error: withRetry.error,
        retryable: withRetry.retryable,
        retry_decision: withRetry.retry_decision,
        rerun_allowed_automatically: withRetry.rerun_allowed_automatically,
        retry_count: withRetry.retry_count,
        last_error: withRetry.last_error,
        failure_review: withRetry.failure_review || null,
      };
    });
}

function buildBatchRerunFields(items, options = {}) {
  const failedSummaries = buildFailedItemSummaries(items);
  const retryableItems = failedSummaries
    .filter((item) => item.rerun_allowed_automatically === true)
    .map((item) => item.item_id);
  const nonRetryableItems = failedSummaries
    .filter((item) => item.retry_decision === "non_retryable")
    .map((item) => item.item_id);
  const manualReviewItems = failedSummaries
    .filter((item) => item.retry_decision === "manual_review_required")
    .map((item) => item.item_id);

  return {
    failed_item_ids: failedSummaries.map((item) => item.item_id),
    retryable_items: retryableItems,
    non_retryable_items: nonRetryableItems,
    manual_review_items: manualReviewItems,
    retryable_count: retryableItems.length,
    non_retryable_count: nonRetryableItems.length,
    manual_review_count: manualReviewItems.length,
    rerun_policy: buildRerunPolicy(options),
  };
}

function getBatchItems(batch) {
  if (Array.isArray(batch && batch.items)) return batch.items;
  if (Array.isArray(batch && batch.item_results)) return batch.item_results;
  return [];
}

function statusEntryForItem(item) {
  return {
    item_id: item.item_id,
    item_index: item.item_index,
    item_status: normalizeItemStatus(item.item_status || item.status),
    status: normalizeItemStatus(item.item_status || item.status),
    retryable: Boolean(item.retryable),
    retry_decision: item.retry_decision || null,
    rerun_allowed_automatically: Boolean(item.rerun_allowed_automatically),
    retry_count: Number.isFinite(Number(item.retry_count)) ? Number(item.retry_count) : 0,
  };
}

function rebuildBatchResult(baseBatch, items, options = {}) {
  const batchId = baseBatch?.batch_id || options.batch_id || "batch_unknown";
  const normalizedItems = (Array.isArray(items) ? items : []).map((item) => ensureItemRetryMetadata(item));
  const statusCounts = summarizeItemStatuses(normalizedItems);
  const batchStatus = batchStatusFromCounts(statusCounts);
  const status = legacyStatusFromBatchStatus(batchStatus);
  const successItems = normalizedItems.filter((item) => normalizeItemStatus(item.item_status || item.status) === "success");
  const safeImages = successItems.flatMap((item) => item.safe_outputs?.images || []);
  const outputAssets = successItems.flatMap((item) => item.output_assets || item.safe_outputs?.assets || []);
  const semanticWarnings = Array.from(new Set(normalizedItems.flatMap((item) => item.semantic_summary?.semantic_warnings || [])));
  const rerunFields = buildBatchRerunFields(normalizedItems, {
    selected_item_ids: Array.isArray(options.selected_item_ids) ? options.selected_item_ids : [],
  });

  return {
    ...(isObject(baseBatch) ? baseBatch : {}),
    batch_id: batchId,
    ok: status !== "failed",
    batch_status: batchStatus,
    status,
    total_items: statusCounts.total_items,
    success_count: statusCounts.success_count,
    failed_count: statusCounts.failed_count,
    running_count: statusCounts.running_count,
    items: normalizedItems,
    item_results: Array.isArray(baseBatch?.item_results) ? normalizedItems : baseBatch?.item_results,
    safe_outputs: {
      ...(isObject(baseBatch?.safe_outputs) ? baseBatch.safe_outputs : {}),
      images: safeImages,
      assets: outputAssets,
    },
    output_assets: outputAssets,
    item_statuses: normalizedItems.map(statusEntryForItem),
    semantic_summary: {
      ...(isObject(baseBatch?.semantic_summary) ? baseBatch.semantic_summary : {}),
      semantic_warnings: semanticWarnings,
    },
    failed_items: buildFailedItemSummaries(normalizedItems),
    ...rerunFields,
  };
}

function rerunHistoryEntryFromItem(item, attempt) {
  const status = normalizeItemStatus(item.item_status || item.status);
  if (status === "failed" && item.error) {
    return retryHistoryEntryFromError(item.error, attempt, "failed");
  }
  return compactObject({
    attempt,
    status,
    created_at: item.updated_at || item.last_rerun_at || new Date().toISOString(),
  });
}

function mergeRerunItem(originalItem, rerunItem, options = {}) {
  const original = ensureItemRetryMetadata(originalItem);
  const rerun = ensureItemRetryMetadata({
    ...original,
    ...rerunItem,
    semantic_summary: rerunItem?.semantic_summary || original.semantic_summary,
    item_input: rerunItem?.item_input || original.item_input,
  });
  const retryCount = Number(original.retry_count || 0) + 1;
  const previousHistory = Array.isArray(original.retry_history) && original.retry_history.length
    ? original.retry_history
    : buildRetryHistory(original, original.error || original.last_error, "failed");
  const attempt = previousHistory.length + 1;
  const lastError = normalizeItemStatus(rerun.item_status || rerun.status) === "failed"
    ? rerun.error
    : original.error || original.last_error;

  return ensureItemRetryMetadata({
    ...rerun,
    retry_count: retryCount,
    last_error: lastError || null,
    last_rerun_at: options.rerun_at || new Date().toISOString(),
    retry_history: previousHistory.concat(rerunHistoryEntryFromItem(rerun, attempt)),
  });
}

function mergeRerunBatchResults(originalBatch, rerunBatch, options = {}) {
  const mode = options.mode || "failed_only";
  const manualReviewConfirmed = options.manual_review_confirmed === true || options.allow_manual_review_items === true;
  const originalItems = getBatchItems(originalBatch).map((item) => ensureItemRetryMetadata(item));
  const rerunItemsById = new Map(getBatchItems(rerunBatch).map((item) => [item.item_id, item]));
  const originalBuckets = buildBatchRerunFields(originalItems);
  const selectedItemIds = mode === "selected_items"
    ? (Array.isArray(options.selected_item_ids) ? options.selected_item_ids : [])
    : originalBuckets.retryable_items;
  const selectedSet = new Set(selectedItemIds);
  const manualReviewSet = new Set(originalBuckets.manual_review_items);
  const retryableSet = new Set(originalBuckets.retryable_items);
  const allowedRerunIds = new Set();

  for (const itemId of selectedSet) {
    if (!rerunItemsById.has(itemId)) continue;
    if (manualReviewSet.has(itemId) && !manualReviewConfirmed) continue;
    if (mode === "failed_only" && !retryableSet.has(itemId)) continue;
    const originalItem = originalItems.find((item) => item.item_id === itemId);
    if (!originalItem || normalizeItemStatus(originalItem.item_status || originalItem.status) !== "failed") continue;
    allowedRerunIds.add(itemId);
  }

  const mergedItems = originalItems.map((item) => {
    if (!allowedRerunIds.has(item.item_id)) return item;
    return mergeRerunItem(item, rerunItemsById.get(item.item_id), {
      rerun_at: options.rerun_at,
    });
  });

  const merged = rebuildBatchResult(originalBatch, mergedItems, {
    batch_id: originalBatch?.batch_id || rerunBatch?.batch_id,
    selected_item_ids: Array.from(allowedRerunIds),
  });
  return {
    ...merged,
    rerun_policy: buildRerunPolicy({
      selected_item_ids: Array.from(allowedRerunIds),
    }),
    rerun_merge: {
      mode,
      selected_item_ids: selectedItemIds,
      applied_item_ids: Array.from(allowedRerunIds),
      skipped_manual_review_item_ids: selectedItemIds.filter((itemId) => manualReviewSet.has(itemId) && !manualReviewConfirmed),
      preserved_success_item_ids: originalItems
        .filter((item) => normalizeItemStatus(item.item_status || item.status) === "success")
        .map((item) => item.item_id),
      merged_at: options.rerun_at || new Date().toISOString(),
    },
  };
}

module.exports = {
  classifyBatchItemError,
  isRetryableBatchItemError,
  decorateBatchItemError,
  ensureItemRetryMetadata,
  buildFailedItemSummaries,
  buildBatchRerunFields,
  buildRerunPolicy,
  mergeRerunBatchResults,
  rebuildBatchResult,
  normalizeItemStatus,
  summarizeItemStatuses,
  batchStatusFromCounts,
  legacyStatusFromBatchStatus,
};
