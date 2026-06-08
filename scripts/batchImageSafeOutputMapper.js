const imageArrayPaths = [
  "safe_outputs.images",
  "adapter_result.safe_outputs.images",
  "outputs.images",
  "result.images",
  "artifacts.images",
  "file_outputs.images",
];

const rerunPolicy = require("./batchRerunPolicy");

const directImageFields = new Set(["image_url", "image_path"]);
const imageItemFields = new Set(["url", "path", "image_url", "image_path"]);
const DEFAULT_SKILL_TYPE = "image_generation";
const DEFAULT_PROVIDER = "safe_output_mapping";
const blockedPathTerms = [
  "raw_result",
  "raw_status",
  "raw_payload",
  "provider_response",
  "request_body",
  "headers",
  "stdout",
  "stderr",
  "internal_path",
  "access_key",
  "api_key",
  "token",
  "secret",
  "cli",
  "command",
];

function getImageOutputCandidateFields() {
  return [
    "safe_outputs.images",
    "outputs.images",
    "result.images",
    "artifacts.images",
    "file_outputs.images",
    "image_url",
    "image_path",
    "url",
    "path",
  ];
}

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function compactObject(value) {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined));
}

function truncateText(value, limit = 180) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text.length > limit ? `${text.slice(0, limit - 3)}...` : text;
}

function normalizeItemStatus(status) {
  const normalized = String(status || "").toLowerCase();
  if (["success", "succeeded", "completed", "done"].includes(normalized)) return "success";
  if (["failed", "error", "timeout", "cancelled", "canceled"].includes(normalized)) return "failed";
  if (["running", "processing", "queued", "pending"].includes(normalized)) return "running";
  if (["created", "preview_ready", "waiting_approval", "skipped"].includes(normalized)) return normalized;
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
    const status = normalizeItemStatus(item?.item_status || item?.status);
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
  if (counts.success_count > 0 && (counts.failed_count > 0 || counts.skipped_count > 0)) return "partial_success";
  return "failed";
}

function legacyStatusFromBatchStatus(batchStatus) {
  if (batchStatus === "all_success") return "success";
  return batchStatus;
}

function buildOutputAssets(images, itemId, batchId) {
  return (Array.isArray(images) ? images : []).map((image, index) => compactObject({
    asset_id: `${itemId || "item"}_asset_${String(index + 1).padStart(3, "0")}`,
    asset_type: "image",
    url: image && image.url,
    path: image && image.path,
    display_safe: true,
    created_by_skill: image?.created_by_skill || DEFAULT_SKILL_TYPE,
    source_task_id: batchId || null,
    source_item_id: itemId || image?.item_id || null,
    metadata: {
      aspect_ratio: image && image.aspect_ratio,
      source_path: image && image.source_path,
    },
  }));
}

function buildSemanticSummary(itemSafeResult) {
  const existing = itemSafeResult?.semantic_summary && typeof itemSafeResult.semantic_summary === "object"
    ? itemSafeResult.semantic_summary
    : {};
  const referenceSummary = itemSafeResult?.reference_summary && typeof itemSafeResult.reference_summary === "object"
    ? itemSafeResult.reference_summary
    : {};
  return {
    intent_type: existing.intent_type || null,
    subject_count: Number.isFinite(Number(existing.subject_count)) ? Number(existing.subject_count) : null,
    product_count: Number.isFinite(Number(existing.product_count)) ? Number(existing.product_count) : null,
    layout: existing.layout || null,
    reference_roles: Array.isArray(existing.reference_roles) && existing.reference_roles.length
      ? existing.reference_roles
      : Array.isArray(referenceSummary.standard_roles) ? referenceSummary.standard_roles : [],
    locked_elements: Array.isArray(existing.locked_elements) ? existing.locked_elements : [],
    editable_elements: Array.isArray(existing.editable_elements) ? existing.editable_elements : [],
    negative_constraints: Array.isArray(existing.negative_constraints) ? existing.negative_constraints : [],
    semantic_warnings: Array.isArray(existing.semantic_warnings) ? existing.semantic_warnings : [],
  };
}

function buildItemInput(itemSafeResult, itemId) {
  if (isObject(itemSafeResult?.item_input)) return itemSafeResult.item_input;
  return {
    item_id: itemId,
    item_index: itemSafeResult?.item_index ?? null,
    item_prompt: String(itemSafeResult?.prompt || itemSafeResult?.item_prompt || ""),
    item_references: Array.isArray(itemSafeResult?.reference_assets) ? itemSafeResult.reference_assets : [],
    aspect_ratio: itemSafeResult?.aspect_ratio || null,
    output_count: Number(itemSafeResult?.output_count || 0),
    constraints: isObject(itemSafeResult?.constraints) ? itemSafeResult.constraints : {},
  };
}

function buildMappedError(itemSafeResult, createdAt) {
  if (itemSafeResult?.error && typeof itemSafeResult.error === "object") {
    return rerunPolicy.decorateBatchItemError({
      message: itemSafeResult.error.message || "Safe output mapping failed.",
      raw_status: itemSafeResult.error.raw_status || itemSafeResult.error.rawStatus || itemSafeResult.status || "failed",
      retryable: typeof itemSafeResult.error.retryable === "boolean" ? itemSafeResult.error.retryable : undefined,
      provider: itemSafeResult.error.provider || DEFAULT_PROVIDER,
      skill: itemSafeResult.error.skill || itemSafeResult.item_skill_type || DEFAULT_SKILL_TYPE,
      created_at: itemSafeResult.error.created_at || itemSafeResult.error.createdAt || createdAt,
    });
  }
  return rerunPolicy.decorateBatchItemError({
    message: itemSafeResult?.failure_reason || "No safe image output was available for this item.",
    raw_status: itemSafeResult?.status || "empty_output",
    retryable: typeof itemSafeResult?.retryable === "boolean" ? itemSafeResult.retryable : undefined,
    provider: DEFAULT_PROVIDER,
    skill: itemSafeResult?.item_skill_type || DEFAULT_SKILL_TYPE,
    created_at: createdAt,
  });
}

function pathHasBlockedTerm(sourcePath) {
  const lower = String(sourcePath || "").toLowerCase();
  return blockedPathTerms.some((term) => lower.includes(term));
}

function getByPath(object, dottedPath) {
  return dottedPath.split(".").reduce((current, part) => {
    if (!current || typeof current !== "object") return undefined;
    return current[part];
  }, object);
}

function isSafeReference(value) {
  if (typeof value !== "string") return false;
  const text = value.trim();
  if (!text) return false;
  if (text.startsWith("safe://") || text.startsWith("placeholder://")) return true;
  if (/^[a-zA-Z]:[\\/]/.test(text)) return false;
  if (text.startsWith("/") || text.startsWith("\\")) return false;
  if (text.includes("..")) return false;
  if (/^https?:\/\//i.test(text)) return false;
  return /^(output|hermes_console\/data|docs\/examples)\//.test(text.replace(/\\/g, "/"));
}

function normalizeImageCandidate(rawImage, sourcePath, fallback = {}) {
  if (pathHasBlockedTerm(sourcePath)) return null;

  if (typeof rawImage === "string") {
    if (!isSafeReference(rawImage)) return null;
    return {
      url: rawImage,
      type: "image",
      aspect_ratio: fallback.aspect_ratio,
      item_id: fallback.item_id,
      source_path: sourcePath,
    };
  }

  if (!isObject(rawImage)) return null;
  const fieldName = [...imageItemFields].find((field) => isSafeReference(rawImage[field]));
  if (!fieldName) return null;

  const candidate = {
    type: rawImage.type || "image",
    aspect_ratio: rawImage.aspect_ratio || fallback.aspect_ratio,
    width: Number.isFinite(rawImage.width) ? rawImage.width : undefined,
    height: Number.isFinite(rawImage.height) ? rawImage.height : undefined,
    item_id: rawImage.item_id || fallback.item_id,
    source_path: `${sourcePath}.${fieldName}`,
  };
  if (fieldName.includes("path")) {
    candidate.path = rawImage[fieldName];
  } else {
    candidate.url = rawImage[fieldName];
  }
  return Object.fromEntries(Object.entries(candidate).filter(([, value]) => value !== undefined));
}

function collectDirectImageFields(value, sourcePath, fallback, results) {
  if (!isObject(value) && !Array.isArray(value)) return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectDirectImageFields(item, `${sourcePath}[${index}]`, fallback, results));
    return;
  }

  for (const [key, child] of Object.entries(value)) {
    const nextPath = sourcePath ? `${sourcePath}.${key}` : key;
    if (pathHasBlockedTerm(nextPath)) continue;
    if (directImageFields.has(key) && isSafeReference(child)) {
      const candidate = normalizeImageCandidate({ [key]: child, aspect_ratio: value.aspect_ratio, item_id: value.item_id }, sourcePath || key, fallback);
      if (candidate) results.push(candidate);
    }
    collectDirectImageFields(child, nextPath, fallback, results);
  }
}

function dedupeCandidates(candidates) {
  const seen = new Set();
  const unique = [];
  for (const candidate of candidates) {
    const ref = candidate.url || candidate.path;
    const key = `${ref}|${candidate.source_path}`;
    if (!ref || seen.has(key)) continue;
    seen.add(key);
    unique.push(candidate);
  }
  return unique;
}

function findSafeImageOutputs(safeArtifact, options = {}) {
  const fallback = {
    item_id: options.item_id || safeArtifact?.item_id,
    aspect_ratio: options.aspect_ratio || safeArtifact?.aspect_ratio,
  };
  const results = [];

  for (const arrayPath of imageArrayPaths) {
    const images = getByPath(safeArtifact, arrayPath);
    if (!Array.isArray(images)) continue;
    images.forEach((image, index) => {
      const candidate = normalizeImageCandidate(image, `${arrayPath}[${index}]`, fallback);
      if (candidate) results.push(candidate);
    });
  }

  collectDirectImageFields(safeArtifact, "", fallback, results);
  return dedupeCandidates(results);
}

function mapItemSafeImageOutputs(itemId, safeArtifact, options = {}) {
  return findSafeImageOutputs(safeArtifact, { ...options, item_id: itemId }).map((candidate) => {
    const url = candidate.url || candidate.path;
    return {
      item_id: itemId,
      url,
      type: candidate.type || "image",
      aspect_ratio: candidate.aspect_ratio || options.aspect_ratio || safeArtifact?.aspect_ratio || null,
      width: candidate.width,
      height: candidate.height,
      source: "safe_output_mapping",
      source_path: candidate.source_path,
    };
  }).map((image) => Object.fromEntries(Object.entries(image).filter(([, value]) => value !== undefined)));
}

function buildDefaultFailureReview(itemSafeResult) {
  return itemSafeResult?.failure_review || {
    summary: "No safe image output was available for this item.",
    safe_reason: "EMPTY_OUTPUT",
    next_action: "Verify safe output mapping before any rerun.",
    retryable: false,
    error_codes: ["EMPTY_OUTPUT"],
  };
}

function buildMappedItemSafeResult(itemSafeResult, mappedImages, options = {}) {
  const images = Array.isArray(mappedImages) ? mappedImages : [];
  const itemId = itemSafeResult?.item_id || options.item_id || "item_unknown";
  const createdAt = options.created_at || new Date().toISOString();
  const outputAssets = buildOutputAssets(images, itemId, options.batch_id);
  const { failure_reason: _failureReason, ...safeBase } = isObject(itemSafeResult) ? itemSafeResult : {};
  const base = {
    ...safeBase,
    schema_version: options.schema_version || "14-5B",
    item_id: itemId,
    item_status: images.length > 0 ? "success" : "failed",
    input_summary: truncateText(itemSafeResult?.input_summary || itemSafeResult?.prompt || itemSafeResult?.item_prompt),
    item_input: buildItemInput(itemSafeResult, itemId),
    semantic_summary: buildSemanticSummary(itemSafeResult),
    raw_blocked: true,
  };

  if (images.length > 0) {
    return rerunPolicy.ensureItemRetryMetadata({
      ...base,
      status: "success",
      output_count: images.length,
      safe_outputs: { images, assets: outputAssets },
      output_assets: outputAssets,
      error: null,
      retryable: false,
      failure_review: null,
      mapping_diagnostics: {
        previous_status: itemSafeResult?.status || null,
        previous_failure_review_preserved: Boolean(itemSafeResult?.failure_review),
        mapped_image_count: images.length,
      },
    }, {
      provider: DEFAULT_PROVIDER,
      skill: itemSafeResult?.item_skill_type || DEFAULT_SKILL_TYPE,
      created_at: createdAt,
    });
  }
  const error = buildMappedError({ ...itemSafeResult, failure_reason: "EMPTY_OUTPUT" }, createdAt);

  return rerunPolicy.ensureItemRetryMetadata({
    ...base,
    status: "failed",
    output_count: 0,
    safe_outputs: { images: [], assets: [] },
    output_assets: [],
    failure_reason: "EMPTY_OUTPUT",
    error,
    retryable: error.retryable,
    retry_decision: error.retry_decision,
    rerun_allowed_automatically: error.rerun_allowed_automatically,
    failure_review: buildDefaultFailureReview(itemSafeResult),
  }, {
    provider: DEFAULT_PROVIDER,
    skill: itemSafeResult?.item_skill_type || DEFAULT_SKILL_TYPE,
    created_at: createdAt,
  });
}

function buildMappedBatchSafeResult(batchSafeResult, itemMappedResults, options = {}) {
  const results = (Array.isArray(itemMappedResults) ? itemMappedResults : []).map((item) => rerunPolicy.ensureItemRetryMetadata(item, {
    provider: DEFAULT_PROVIDER,
    skill: item?.item_skill_type || DEFAULT_SKILL_TYPE,
    created_at: options.created_at,
  }));
  const successItems = results.filter((item) => normalizeItemStatus(item.item_status || item.status) === "success");
  const failedItems = results.filter((item) => normalizeItemStatus(item.item_status || item.status) === "failed");
  const statusCounts = summarizeItemStatuses(results);
  const batchStatus = batchStatusFromCounts(statusCounts);
  const status = legacyStatusFromBatchStatus(batchStatus);
  const outputAssets = buildOutputAssets(
    successItems.flatMap((item) => item.safe_outputs?.images || []),
    "batch",
    batchSafeResult?.batch_id || options.batch_id || "batch_unknown"
  );

  return {
    ...(isObject(batchSafeResult) ? batchSafeResult : {}),
    schema_version: options.schema_version || "14-5B",
    batch_id: batchSafeResult?.batch_id || options.batch_id || "batch_unknown",
    ok: status !== "failed",
    batch_status: batchStatus,
    status,
    total_items: statusCounts.total_items,
    success_count: statusCounts.success_count,
    failed_count: statusCounts.failed_count,
    running_count: statusCounts.running_count,
    safe_outputs: {
      images: successItems.flatMap((item) => item.safe_outputs?.images || []),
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

function hasArrayAtPath(object, dottedPath) {
  const value = getByPath(object, dottedPath);
  return Array.isArray(value) && value.length > 0;
}

function diagnoseEmptyOutputMapping(itemSafeResult, safeArtifact, options = {}) {
  const mappedImages = mapItemSafeImageOutputs(itemSafeResult?.item_id || options.item_id, safeArtifact, options);
  return {
    schema_version: "14-5B",
    item_id: itemSafeResult?.item_id || options.item_id || "item_unknown",
    had_safe_outputs_images: hasArrayAtPath(safeArtifact, "safe_outputs.images"),
    had_outputs_images: hasArrayAtPath(safeArtifact, "outputs.images"),
    had_artifacts_images: hasArrayAtPath(safeArtifact, "artifacts.images") || hasArrayAtPath(safeArtifact, "file_outputs.images"),
    mapped_image_count: mappedImages.length,
    mapping_status: mappedImages.length > 0 ? "mapped" : "empty_output",
    possible_issue: mappedImages.length > 0 ? "safe_output_mapping_available" : "EMPTY_OUTPUT",
    raw_blocked: true,
  };
}

module.exports = {
  getImageOutputCandidateFields,
  findSafeImageOutputs,
  mapItemSafeImageOutputs,
  buildMappedItemSafeResult,
  buildMappedBatchSafeResult,
  diagnoseEmptyOutputMapping,
  classifyBatchItemError: rerunPolicy.classifyBatchItemError,
  isRetryableBatchItemError: rerunPolicy.isRetryableBatchItemError,
  mergeRerunBatchResults: rerunPolicy.mergeRerunBatchResults,
  buildBatchRerunFields: rerunPolicy.buildBatchRerunFields,
  buildRerunPolicy: rerunPolicy.buildRerunPolicy,
};
