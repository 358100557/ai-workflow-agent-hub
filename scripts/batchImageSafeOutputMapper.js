const imageArrayPaths = [
  "safe_outputs.images",
  "adapter_result.safe_outputs.images",
  "outputs.images",
  "result.images",
  "artifacts.images",
  "file_outputs.images",
];

const directImageFields = new Set(["image_url", "image_path"]);
const imageItemFields = new Set(["url", "path", "image_url", "image_path"]);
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
  const { failure_reason: _failureReason, ...safeBase } = isObject(itemSafeResult) ? itemSafeResult : {};
  const base = {
    ...safeBase,
    schema_version: options.schema_version || "14-5B",
    item_id: itemId,
    raw_blocked: true,
  };

  if (images.length > 0) {
    return {
      ...base,
      status: "success",
      output_count: images.length,
      safe_outputs: { images },
      failure_review: null,
      mapping_diagnostics: {
        previous_status: itemSafeResult?.status || null,
        previous_failure_review_preserved: Boolean(itemSafeResult?.failure_review),
        mapped_image_count: images.length,
      },
    };
  }

  return {
    ...base,
    status: "failed",
    output_count: 0,
    safe_outputs: { images: [] },
    failure_reason: "EMPTY_OUTPUT",
    failure_review: buildDefaultFailureReview(itemSafeResult),
  };
}

function buildMappedBatchSafeResult(batchSafeResult, itemMappedResults, options = {}) {
  const results = Array.isArray(itemMappedResults) ? itemMappedResults : [];
  const successItems = results.filter((item) => item.status === "success");
  const failedItems = results.filter((item) => item.status === "failed");
  const status = failedItems.length === 0 ? "success" : successItems.length === 0 ? "failed" : "partial_success";

  return {
    ...(isObject(batchSafeResult) ? batchSafeResult : {}),
    schema_version: options.schema_version || "14-5B",
    batch_id: batchSafeResult?.batch_id || options.batch_id || "batch_unknown",
    ok: status !== "failed",
    status,
    total_items: results.length,
    success_count: successItems.length,
    failed_count: failedItems.length,
    safe_outputs: {
      images: successItems.flatMap((item) => item.safe_outputs?.images || []),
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
};
