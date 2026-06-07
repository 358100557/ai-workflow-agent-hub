const PHASE14_LIMIT_SCOPE = "phase14_mvp_preview_mock_first_controlled_real_run";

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

function buildSummary(batchTask, constraints, reasonCodes) {
  const items = Array.isArray(batchTask && batchTask.items) ? batchTask.items : [];
  return {
    task_type: batchTask && batchTask.task_type ? batchTask.task_type : "unknown",
    item_count: items.length,
    initial_max_batch_items: constraints.initial_max_batch_items,
    limit_scope: constraints.limit_scope,
    allowed_item_skill_type: "image_generation",
    rejected_reason_count: reasonCodes.length,
  };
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
  REASON_CODES,
  validateBatchPreflight,
};
