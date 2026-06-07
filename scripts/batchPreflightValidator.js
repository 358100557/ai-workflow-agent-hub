const PHASE14_LIMIT_SCOPE = "phase14_mvp_preview_mock_first_controlled_real_run";
const PHASE14_REFERENCE_LIMIT_SCOPE = "phase14_3b_reference_semantics_schema_preflight_mock";
const DEFAULT_INITIAL_MAX_REFERENCE_ASSETS_PER_ITEM = 4;

const REASON_CODES = {
  ACCEPTED: "BATCH_PREFLIGHT_ACCEPTED",
  MANUAL_GATE_NOT_CONFIRMED: "BATCH_MANUAL_GATE_NOT_CONFIRMED",
  ITEM_COUNT_EXCEEDED: "BATCH_ITEM_COUNT_EXCEEDED",
  VIDEO_ITEM_BLOCKED: "BATCH_VIDEO_ITEM_BLOCKED",
  OUTPUT_COUNT_EXCEEDED: "BATCH_OUTPUT_COUNT_EXCEEDED",
  VIDEO_REAL_RUN_BLOCKED: "BATCH_VIDEO_REAL_RUN_BLOCKED",
  AUTO_RETRY_BLOCKED: "BATCH_AUTO_RETRY_BLOCKED",
  UI_DIRECT_PROVIDER_BLOCKED: "BATCH_UI_DIRECT_PROVIDER_BLOCKED",
  RAW_RESULT_EXPOSURE_BLOCKED: "BATCH_RAW_RESULT_EXPOSURE_BLOCKED",
  SENSITIVE_FIELD_BLOCKED: "BATCH_SENSITIVE_FIELD_BLOCKED",
  INVALID_TASK_SCHEMA: "BATCH_INVALID_TASK_SCHEMA",
  EMPTY_ITEMS: "BATCH_EMPTY_ITEMS",
  UNSUPPORTED_ITEM_SKILL_TYPE: "BATCH_UNSUPPORTED_ITEM_SKILL_TYPE",
  REFERENCE_ROLE_INVALID: "BATCH_REFERENCE_ROLE_INVALID",
  REFERENCE_COUNT_EXCEEDED: "BATCH_REFERENCE_COUNT_EXCEEDED",
  REFERENCE_ASSET_INVALID: "BATCH_REFERENCE_ASSET_INVALID",
  REFERENCE_PLACEMENT_INVALID: "BATCH_REFERENCE_PLACEMENT_INVALID",
  REFERENCE_SENSITIVE_FIELD_BLOCKED: "BATCH_REFERENCE_SENSITIVE_FIELD_BLOCKED",
  CUSTOM_REFERENCE_ROLE_WARNING: "BATCH_CUSTOM_REFERENCE_ROLE_WARNING",
};

const BLOCKED_KEYS = new Set([
  "access_key",
  "token",
  "api_key",
  "secret",
  "cli",
  "command",
  "stdout",
  "stderr",
  "internal_path",
  "raw_payload",
  "request_body",
  "headers",
]);

const BRAND_TERMS = ["\u5c0f\u7c73", "S" + "U7", "xia" + "omi", "Xia" + "omi"];

const ALLOWED_REFERENCE_TYPES = new Set(["image", "video", "file", "unknown"]);
const ALLOWED_STANDARD_REFERENCE_ROLES = new Set([
  "style_reference",
  "composition_reference",
  "subject_reference",
  "product_reference",
  "scene_reference",
  "layout_reference",
  "material_reference",
  "pose_reference",
  "lighting_reference",
  "color_reference",
  "text_reference",
  "frame_reference",
  "other_reference",
]);
const ALLOWED_REFERENCE_PLACEMENTS = new Set([
  "left",
  "right",
  "top",
  "bottom",
  "center",
  "background",
  "foreground",
  "main_subject",
  "foreground_subject",
  "background_source",
  "full_frame",
  "reference_only",
  "none",
]);

function unique(values) {
  return Array.from(new Set(values));
}

function collectKeys(value, prefix = "") {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => collectKeys(item, `${prefix}[${index}]`));
  }
  const keys = [];
  for (const [key, child] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    keys.push({ key, path });
    keys.push(...collectKeys(child, path));
  }
  return keys;
}

function hasSensitiveKey(value) {
  return collectKeys(value).some((entry) => BLOCKED_KEYS.has(String(entry.key).toLowerCase()));
}

function hasBrandTerm(value) {
  const text = JSON.stringify(value);
  return BRAND_TERMS.some((term) => text.includes(term));
}

function getBatchTask(input) {
  return input && (input.batch_task || input.batchTask);
}

function getConstraints(batchTask) {
  return (batchTask && (batchTask.batch_constraints || batchTask.constraints)) || {};
}

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value || {}, key);
}

function getReferenceLimit(item, batchConstraints) {
  const itemConstraints = (item && item.constraints) || {};
  const rawLimit = hasOwn(itemConstraints, "initial_max_reference_assets_per_item")
    ? itemConstraints.initial_max_reference_assets_per_item
    : batchConstraints.initial_max_reference_assets_per_item;
  const limit = Number(rawLimit || DEFAULT_INITIAL_MAX_REFERENCE_ASSETS_PER_ITEM);
  return Number.isFinite(limit) && limit > 0 ? limit : DEFAULT_INITIAL_MAX_REFERENCE_ASSETS_PER_ITEM;
}

function getReferenceLimitScope(item, batchConstraints) {
  const itemConstraints = (item && item.constraints) || {};
  return itemConstraints.reference_limit_scope || batchConstraints.reference_limit_scope || PHASE14_REFERENCE_LIMIT_SCOPE;
}

function hasSensitiveReferenceField(referenceAssets) {
  return hasSensitiveKey({ reference_assets: referenceAssets });
}

function buildSummary(batchTask, constraints, reasonCodes) {
  const items = Array.isArray(batchTask && batchTask.items) ? batchTask.items : [];
  const referenceCounts = items.map((item) => (Array.isArray(item.reference_assets) ? item.reference_assets.length : 0));
  return {
    task_type: batchTask && batchTask.task_type ? batchTask.task_type : "unknown",
    item_count: items.length,
    initial_max_batch_items: constraints.initial_max_batch_items,
    limit_scope: constraints.limit_scope,
    max_reference_assets_in_item: referenceCounts.length ? Math.max(...referenceCounts) : 0,
    allowed_item_skill_type: "image_generation",
    rejected_reason_count: reasonCodes.length,
  };
}

function validateReferenceAssets(item, batchConstraints, reasonCodes, warnings) {
  if (!hasOwn(item, "reference_assets")) return;

  if (!Array.isArray(item.reference_assets)) {
    reasonCodes.push(REASON_CODES.REFERENCE_ASSET_INVALID);
    return;
  }

  const referenceAssets = item.reference_assets;
  const limit = getReferenceLimit(item, batchConstraints);

  if (referenceAssets.length > limit) {
    reasonCodes.push(REASON_CODES.REFERENCE_COUNT_EXCEEDED);
  }

  if (getReferenceLimitScope(item, batchConstraints) !== PHASE14_REFERENCE_LIMIT_SCOPE) {
    warnings.push({
      code: "BATCH_REFERENCE_LIMIT_SCOPE_UNSPECIFIED",
      safe_message: "Reference asset limit scope should identify the current Phase 14-3B safety threshold.",
    });
  }

  if (hasSensitiveReferenceField(referenceAssets)) {
    reasonCodes.push(REASON_CODES.REFERENCE_SENSITIVE_FIELD_BLOCKED);
  }

  for (const asset of referenceAssets) {
    if (!asset || typeof asset !== "object") {
      reasonCodes.push(REASON_CODES.REFERENCE_ASSET_INVALID);
      continue;
    }

    if (!asset.asset_id || !asset.type || !asset.standard_role) {
      reasonCodes.push(REASON_CODES.REFERENCE_ASSET_INVALID);
    }

    if (asset.type && !ALLOWED_REFERENCE_TYPES.has(asset.type)) {
      reasonCodes.push(REASON_CODES.REFERENCE_ASSET_INVALID);
    }

    if (asset.standard_role && !ALLOWED_STANDARD_REFERENCE_ROLES.has(asset.standard_role)) {
      reasonCodes.push(REASON_CODES.REFERENCE_ROLE_INVALID);
    }

    if (asset.custom_role && typeof asset.custom_role === "string") {
      warnings.push({
        code: REASON_CODES.CUSTOM_REFERENCE_ROLE_WARNING,
        asset_id: asset.asset_id || "unknown_reference_asset",
        safe_message: "Custom reference role accepted as free semantic text.",
      });
    }

    if (hasOwn(asset, "required") && typeof asset.required !== "boolean") {
      reasonCodes.push(REASON_CODES.REFERENCE_ASSET_INVALID);
    }

    if (asset.required === true && !asset.description) {
      warnings.push({
        code: "BATCH_REFERENCE_DESCRIPTION_WARNING",
        asset_id: asset.asset_id || "unknown_reference_asset",
        safe_message: "Required reference asset should include a safe description.",
      });
    }

    if (asset.placement && !ALLOWED_REFERENCE_PLACEMENTS.has(asset.placement)) {
      reasonCodes.push(REASON_CODES.REFERENCE_PLACEMENT_INVALID);
    }

    if (hasOwn(asset, "preserve") && !Array.isArray(asset.preserve)) {
      reasonCodes.push(REASON_CODES.REFERENCE_ASSET_INVALID);
    }

    if (hasOwn(asset, "allow_change") && !Array.isArray(asset.allow_change)) {
      reasonCodes.push(REASON_CODES.REFERENCE_ASSET_INVALID);
    }
  }
}

function validateBatchPreflight(input) {
  const reasonCodes = [];
  const warnings = [];
  const batchTask = getBatchTask(input);
  const constraints = getConstraints(batchTask);
  const items = batchTask && Array.isArray(batchTask.items) ? batchTask.items : [];
  const manualGate = (batchTask && batchTask.manual_gate) || {};
  const initialMax = Number(constraints.initial_max_batch_items);

  if (!batchTask || typeof batchTask !== "object") {
    reasonCodes.push(REASON_CODES.INVALID_TASK_SCHEMA);
  }

  if (batchTask && batchTask.task_type !== "batch_image_generation") {
    reasonCodes.push(REASON_CODES.INVALID_TASK_SCHEMA);
  }

  if (!manualGate.required || !manualGate.confirmed) {
    reasonCodes.push(REASON_CODES.MANUAL_GATE_NOT_CONFIRMED);
  }

  if (!Array.isArray(items) || items.length === 0) {
    reasonCodes.push(REASON_CODES.EMPTY_ITEMS);
  }

  if (!Number.isFinite(initialMax) || initialMax <= 0 || constraints.limit_scope !== PHASE14_LIMIT_SCOPE) {
    reasonCodes.push(REASON_CODES.INVALID_TASK_SCHEMA);
  } else if (items.length > initialMax) {
    reasonCodes.push(REASON_CODES.ITEM_COUNT_EXCEEDED);
  }

  if (constraints.allow_batch_video !== false) {
    reasonCodes.push(REASON_CODES.VIDEO_REAL_RUN_BLOCKED);
  }

  if (constraints.allow_auto_retry !== false) {
    reasonCodes.push(REASON_CODES.AUTO_RETRY_BLOCKED);
  }

  if (constraints.ui_direct_provider !== false) {
    reasonCodes.push(REASON_CODES.UI_DIRECT_PROVIDER_BLOCKED);
  }

  if (constraints.expose_raw_result !== false) {
    reasonCodes.push(REASON_CODES.RAW_RESULT_EXPOSURE_BLOCKED);
  }

  if (constraints.allow_multi_provider !== false) {
    reasonCodes.push(REASON_CODES.INVALID_TASK_SCHEMA);
  }

  for (const item of items) {
    if (item.item_skill_type === "video_generation") {
      reasonCodes.push(REASON_CODES.VIDEO_ITEM_BLOCKED);
      reasonCodes.push(REASON_CODES.UNSUPPORTED_ITEM_SKILL_TYPE);
    } else if (item.item_skill_type !== "image_generation") {
      reasonCodes.push(REASON_CODES.UNSUPPORTED_ITEM_SKILL_TYPE);
    }

    if (Number(item.output_count) !== 1) {
      reasonCodes.push(REASON_CODES.OUTPUT_COUNT_EXCEEDED);
    }

    if (!item.aspect_ratio) {
      reasonCodes.push(REASON_CODES.INVALID_TASK_SCHEMA);
    }

    validateReferenceAssets(item, constraints, reasonCodes, warnings);
  }

  if (hasSensitiveKey(input) || hasBrandTerm(input)) {
    reasonCodes.push(REASON_CODES.SENSITIVE_FIELD_BLOCKED);
  }

  const finalReasonCodes = unique(reasonCodes);
  const accepted = finalReasonCodes.length === 0;
  const acceptedReasonCodes = [REASON_CODES.ACCEPTED];

  if (accepted) {
    return {
      schema_version: "14-2A",
      ok: true,
      status: "accepted",
      safe_to_execute: true,
      reason_codes: acceptedReasonCodes,
      safe_message: "Batch preflight accepted for the next controlled stage.",
      warnings,
      sanitized_summary: buildSummary(batchTask, constraints, acceptedReasonCodes),
    };
  }

  return {
    schema_version: "14-2A",
    ok: false,
    status: "rejected",
    safe_to_execute: false,
    reason_codes: finalReasonCodes,
    safe_message: "Batch preflight rejected by safe validation.",
    warnings,
    sanitized_summary: buildSummary(batchTask || {}, constraints, finalReasonCodes),
  };
}

module.exports = {
  PHASE14_LIMIT_SCOPE,
  PHASE14_REFERENCE_LIMIT_SCOPE,
  DEFAULT_INITIAL_MAX_REFERENCE_ASSETS_PER_ITEM,
  REASON_CODES,
  ALLOWED_STANDARD_REFERENCE_ROLES,
  ALLOWED_REFERENCE_PLACEMENTS,
  validateBatchPreflight,
};
