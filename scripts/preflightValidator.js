const REASON_CODES = Object.freeze({
  ACCEPTED: "ACCEPTED",
  MANUAL_GATE_NOT_CONFIRMED: "MANUAL_GATE_NOT_CONFIRMED",
  REAL_RUN_NOT_ALLOWED: "REAL_RUN_NOT_ALLOWED",
  SKILL_NOT_SUPPORTED: "SKILL_NOT_SUPPORTED",
  PROVIDER_NOT_CAPABLE: "PROVIDER_NOT_CAPABLE",
  OUTPUT_COUNT_EXCEEDED: "OUTPUT_COUNT_EXCEEDED",
  BATCH_REAL_RUN_BLOCKED: "BATCH_REAL_RUN_BLOCKED",
  VIDEO_REAL_RUN_BLOCKED: "VIDEO_REAL_RUN_BLOCKED",
  VIDEO_REAL_RUN_ACCEPTED: "VIDEO_REAL_RUN_ACCEPTED",
  VIDEO_DRY_RUN_ACCEPTED: "VIDEO_DRY_RUN_ACCEPTED",
  VIDEO_MANUAL_GATE_REQUIRED: "VIDEO_MANUAL_GATE_REQUIRED",
  VIDEO_DURATION_EXCEEDED: "VIDEO_DURATION_EXCEEDED",
  BATCH_VIDEO_BLOCKED: "BATCH_VIDEO_BLOCKED",
  VIDEO_TASK_TYPE_UNSUPPORTED: "VIDEO_TASK_TYPE_UNSUPPORTED",
  VIDEO_PROVIDER_NOT_CAPABLE: "VIDEO_PROVIDER_NOT_CAPABLE",
  VIDEO_SAFE_OUTPUT_REQUIRED: "VIDEO_SAFE_OUTPUT_REQUIRED",
  MULTI_PROMPT_BLOCKED: "MULTI_PROMPT_BLOCKED",
  MULTI_MODEL_BLOCKED: "MULTI_MODEL_BLOCKED",
  MULTI_PROVIDER_BLOCKED: "MULTI_PROVIDER_BLOCKED",
  SENSITIVE_FIELD_BLOCKED: "SENSITIVE_FIELD_BLOCKED",
  UI_DIRECT_PROVIDER_BLOCKED: "UI_DIRECT_PROVIDER_BLOCKED",
  INVALID_ASPECT_RATIO: "INVALID_ASPECT_RATIO",
  INVALID_TASK_SCHEMA: "INVALID_TASK_SCHEMA",
  UNKNOWN_ERROR: "UNKNOWN_ERROR",
});

const SENSITIVE_KEYS = new Set([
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

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeKey(key) {
  return String(key || "").trim().toLowerCase();
}

function addReason(reasons, code) {
  if (!reasons.includes(code)) reasons.push(code);
}

function findSensitiveKeys(value, path = "") {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => findSensitiveKeys(item, `${path}[${index}]`));
  }
  const hits = [];
  for (const [key, child] of Object.entries(value)) {
    const normalized = normalizeKey(key);
    const nextPath = path ? `${path}.${key}` : key;
    if (SENSITIVE_KEYS.has(normalized)) hits.push(nextPath);
    hits.push(...findSensitiveKeys(child, nextPath));
  }
  return hits;
}

function getRequestOutputCount(skillRequest, executionContext) {
  const value =
    executionContext?.requested_output_count ??
    skillRequest?.input?.output_count ??
    skillRequest?.constraints?.max_output_count ??
    null;
  return typeof value === "number" ? value : Number(value);
}

function getRequestAspectRatio(skillRequest, executionContext) {
  return executionContext?.requested_aspect_ratio ?? skillRequest?.input?.aspect_ratio ?? null;
}

function getRequestMode(skillRequest, executionContext) {
  return executionContext?.requested_mode ?? skillRequest?.mode ?? null;
}

function getRequestSkillType(skillRequest, executionContext) {
  return executionContext?.requested_skill_type ?? skillRequest?.skill_type ?? null;
}

function getVideoTaskType(skillRequest, executionContext) {
  return executionContext?.video_task_type ?? skillRequest?.video_task_type ?? null;
}

function getVideoDurationSeconds(skillRequest, executionContext) {
  const value = executionContext?.requested_duration_seconds ?? skillRequest?.input?.duration_seconds ?? null;
  return typeof value === "number" ? value : Number(value);
}

function hasMultiplePrompts(skillRequest, executionContext) {
  if (executionContext?.has_multiple_prompts === true) return true;
  const prompt = skillRequest?.input?.prompt;
  return Array.isArray(prompt) && prompt.length > 1;
}

function hasMultipleModels(skillRequest, executionContext) {
  if (executionContext?.has_multiple_models === true) return true;
  const model = skillRequest?.input?.model;
  return Array.isArray(model) && model.length > 1;
}

function hasMultipleProviders(skillRequest, executionContext) {
  if (executionContext?.has_multiple_providers === true) return true;
  const providers = skillRequest?.provider_policy?.providers;
  return Array.isArray(providers) && providers.length > 1;
}

function validateVideoPreflight(context) {
  const {
    safeInput,
    skillRequest,
    providerCapability,
    executionContext,
    safetyPolicy,
    mode,
    skillType,
    aspectRatio,
    sensitiveHits,
  } = context;
  const reasons = [];
  const capabilities = isObject(providerCapability.capabilities) ? providerCapability.capabilities : {};
  const providerSafety = isObject(providerCapability.safety) ? providerCapability.safety : {};
  const videoTaskType = getVideoTaskType(skillRequest, executionContext);
  const durationSeconds = getVideoDurationSeconds(skillRequest, executionContext);
  const allowedVideoTaskTypes = new Set(["text_to_video", "image_to_video"]);
  const dryRunModes = new Set(["dry_run", "preview"]);
  const outputCount = getRequestOutputCount(skillRequest, executionContext);
  const controlledVideoRealRun =
    mode === "real_run" &&
    videoTaskType === "text_to_video" &&
    skillRequest.manual_gate?.required === true &&
    skillRequest.manual_gate?.confirmed === true &&
    Number.isFinite(durationSeconds) &&
    durationSeconds <= 5 &&
    aspectRatio === "9:16" &&
    Number.isFinite(outputCount) &&
    outputCount === 1 &&
    executionContext.is_batch_request !== true &&
    skillRequest.constraints?.allow_batch !== true &&
    skillRequest.constraints?.allow_video_batch !== true &&
    safetyPolicy.allow_batch_video !== true &&
    skillRequest.provider_policy?.ui_direct_provider !== true &&
    safetyPolicy.allow_ui_direct_provider !== true &&
    providerSafety.ui_direct_call_allowed !== true &&
    skillRequest.safety?.requires_safe_outputs === true &&
    skillRequest.safety?.expose_raw_result !== true &&
    safetyPolicy.allow_video_real_run === true &&
    capabilities.video_generation === true &&
    capabilities.text_to_video === true &&
    capabilities.real_run === true &&
    sensitiveHits.length === 0 &&
    !hasMultiplePrompts(skillRequest, executionContext) &&
    !hasMultipleModels(skillRequest, executionContext) &&
    !hasMultipleProviders(skillRequest, executionContext);

  if (sensitiveHits.length > 0) addReason(reasons, REASON_CODES.SENSITIVE_FIELD_BLOCKED);

  if (skillType !== "video_generation") addReason(reasons, REASON_CODES.SKILL_NOT_SUPPORTED);
  if (!allowedVideoTaskTypes.has(videoTaskType)) addReason(reasons, REASON_CODES.VIDEO_TASK_TYPE_UNSUPPORTED);

  if (mode === "real_run" && !controlledVideoRealRun) {
    addReason(reasons, REASON_CODES.VIDEO_REAL_RUN_BLOCKED);
  } else if (!dryRunModes.has(mode)) {
    if (!controlledVideoRealRun) addReason(reasons, REASON_CODES.REAL_RUN_NOT_ALLOWED);
  }

  if (skillRequest.manual_gate?.required !== true) {
    addReason(reasons, REASON_CODES.VIDEO_MANUAL_GATE_REQUIRED);
  }

  if (!Number.isFinite(durationSeconds)) {
    addReason(reasons, REASON_CODES.INVALID_TASK_SCHEMA);
  } else if (durationSeconds > (controlledVideoRealRun ? 5 : 7)) {
    addReason(reasons, REASON_CODES.VIDEO_DURATION_EXCEEDED);
  }

  if (!aspectRatio) addReason(reasons, REASON_CODES.INVALID_ASPECT_RATIO);
  if (controlledVideoRealRun && aspectRatio !== "9:16") addReason(reasons, REASON_CODES.INVALID_ASPECT_RATIO);
  if (mode === "real_run" && (!Number.isFinite(outputCount) || outputCount !== 1)) {
    addReason(reasons, REASON_CODES.OUTPUT_COUNT_EXCEEDED);
  }

  if (
    executionContext.is_batch_request === true ||
    skillRequest.constraints?.allow_batch === true ||
    skillRequest.constraints?.allow_video_batch === true ||
    safetyPolicy.allow_batch_video === true
  ) {
    addReason(reasons, REASON_CODES.BATCH_VIDEO_BLOCKED);
  }

  if (
    skillRequest.provider_policy?.ui_direct_provider === true ||
    safetyPolicy.allow_ui_direct_provider === true ||
    providerSafety.ui_direct_call_allowed === true
  ) {
    addReason(reasons, REASON_CODES.UI_DIRECT_PROVIDER_BLOCKED);
  }

  if (
    skillRequest.safety?.requires_safe_outputs !== true ||
    skillRequest.safety?.expose_raw_result === true
  ) {
    addReason(reasons, REASON_CODES.VIDEO_SAFE_OUTPUT_REQUIRED);
  }

  if (
    capabilities.video_generation !== true ||
    (videoTaskType === "text_to_video" && capabilities.text_to_video !== true) ||
    (videoTaskType === "image_to_video" && capabilities.image_to_video !== true) ||
    (mode === "real_run" && capabilities.real_run !== true)
  ) {
    addReason(reasons, REASON_CODES.VIDEO_PROVIDER_NOT_CAPABLE);
  }

  if (hasMultiplePrompts(skillRequest, executionContext)) addReason(reasons, REASON_CODES.MULTI_PROMPT_BLOCKED);
  if (hasMultipleModels(skillRequest, executionContext)) addReason(reasons, REASON_CODES.MULTI_MODEL_BLOCKED);
  if (hasMultipleProviders(skillRequest, executionContext)) addReason(reasons, REASON_CODES.MULTI_PROVIDER_BLOCKED);

  const accepted = reasons.length === 0;
  const acceptedRealRun = accepted && controlledVideoRealRun;
  return {
    schema_version: safeInput.schema_version || (acceptedRealRun ? "13V-6A" : "13V-2A"),
    ok: accepted,
    status: accepted ? "accepted" : "rejected",
    safe_to_execute: acceptedRealRun,
    reason_codes: accepted ? [acceptedRealRun ? REASON_CODES.VIDEO_REAL_RUN_ACCEPTED : REASON_CODES.VIDEO_DRY_RUN_ACCEPTED] : reasons,
    safe_message: accepted
      ? acceptedRealRun
        ? "Controlled single video real-run preflight accepted."
        : "Video dry-run preflight accepted; real-run remains blocked."
      : "Video preflight rejected by safety checks.",
    warnings: [],
    sanitized_summary: {
      task_id: safeInput.task_id || skillRequest.task_id || null,
      skill_type: skillType || null,
      video_task_type: videoTaskType || null,
      mode: mode || null,
      duration_seconds: Number.isFinite(durationSeconds) ? durationSeconds : null,
      aspect_ratio: aspectRatio || null,
      output_count: Number.isFinite(outputCount) ? outputCount : null,
      manual_gate_required: skillRequest.manual_gate?.required === true,
      manual_gate_confirmed: skillRequest.manual_gate?.confirmed === true,
      sensitive_field_count: sensitiveHits.length,
    },
  };
}

function validatePreflight(input) {
  const reasons = [];
  const safeInput = isObject(input) ? input : {};
  const skillRequest = isObject(safeInput.skill_request) ? safeInput.skill_request : {};
  const providerCapability = isObject(safeInput.provider_capability) ? safeInput.provider_capability : {};
  const executionContext = isObject(safeInput.execution_context) ? safeInput.execution_context : {};
  const safetyPolicy = isObject(safeInput.safety_policy) ? safeInput.safety_policy : {};

  const mode = getRequestMode(skillRequest, executionContext);
  const skillType = getRequestSkillType(skillRequest, executionContext);
  const outputCount = getRequestOutputCount(skillRequest, executionContext);
  const aspectRatio = getRequestAspectRatio(skillRequest, executionContext);
  const capabilities = isObject(providerCapability.capabilities) ? providerCapability.capabilities : {};
  const limits = isObject(providerCapability.limits) ? providerCapability.limits : {};
  const providerSafety = isObject(providerCapability.safety) ? providerCapability.safety : {};
  const maxOutputCount = Number(safetyPolicy.max_output_count ?? limits.max_output_count ?? 1);

  const sensitiveHits = safetyPolicy.block_sensitive_fields === false ? [] : findSensitiveKeys(safeInput);
  if (sensitiveHits.length > 0) addReason(reasons, REASON_CODES.SENSITIVE_FIELD_BLOCKED);

  if (!isObject(input)) addReason(reasons, REASON_CODES.INVALID_TASK_SCHEMA);

  if (skillType === "video_generation" || executionContext.is_video_request === true || skillRequest.video_task_type) {
    return validateVideoPreflight({
      safeInput,
      skillRequest,
      providerCapability,
      executionContext,
      safetyPolicy,
      mode,
      skillType,
      aspectRatio,
      sensitiveHits,
    });
  }

  if (mode !== "real_run" && mode !== "dry_run") addReason(reasons, REASON_CODES.REAL_RUN_NOT_ALLOWED);
  if (mode !== "real_run") addReason(reasons, REASON_CODES.REAL_RUN_NOT_ALLOWED);

  if (skillType === "video_generation" || executionContext.is_video_request === true || skillRequest.constraints?.allow_video === true) {
    addReason(reasons, REASON_CODES.VIDEO_REAL_RUN_BLOCKED);
  } else if (skillType !== "image_generation") {
    addReason(reasons, REASON_CODES.SKILL_NOT_SUPPORTED);
  }

  const requireManualGate = safetyPolicy.require_manual_gate !== false;
  if (requireManualGate && (skillRequest.manual_gate?.required !== true || skillRequest.manual_gate?.confirmed !== true)) {
    addReason(reasons, REASON_CODES.MANUAL_GATE_NOT_CONFIRMED);
  }

  if (
    capabilities.image_generation !== true ||
    capabilities.real_run !== true ||
    capabilities.output_count !== true
  ) {
    addReason(reasons, REASON_CODES.PROVIDER_NOT_CAPABLE);
  }

  if (!Number.isFinite(outputCount) || outputCount !== 1 || outputCount > maxOutputCount) {
    addReason(reasons, REASON_CODES.OUTPUT_COUNT_EXCEEDED);
  }

  if (executionContext.is_batch_request === true || skillRequest.constraints?.allow_batch === true || safetyPolicy.allow_batch_real_run === true) {
    addReason(reasons, REASON_CODES.BATCH_REAL_RUN_BLOCKED);
  }

  if (safetyPolicy.allow_video_real_run === true) {
    addReason(reasons, REASON_CODES.VIDEO_REAL_RUN_BLOCKED);
  }

  if (hasMultiplePrompts(skillRequest, executionContext)) addReason(reasons, REASON_CODES.MULTI_PROMPT_BLOCKED);
  if (hasMultipleModels(skillRequest, executionContext)) addReason(reasons, REASON_CODES.MULTI_MODEL_BLOCKED);
  if (hasMultipleProviders(skillRequest, executionContext)) addReason(reasons, REASON_CODES.MULTI_PROVIDER_BLOCKED);

  if (
    skillRequest.provider_policy?.ui_direct_provider === true ||
    safetyPolicy.allow_ui_direct_provider === true ||
    providerSafety.ui_direct_call_allowed === true
  ) {
    addReason(reasons, REASON_CODES.UI_DIRECT_PROVIDER_BLOCKED);
  }

  if (skillRequest.safety?.requires_safe_outputs !== true || skillRequest.safety?.expose_raw_result === true) {
    addReason(reasons, REASON_CODES.REAL_RUN_NOT_ALLOWED);
  }

  if (Array.isArray(limits.allowed_aspect_ratios) && aspectRatio && !limits.allowed_aspect_ratios.includes(aspectRatio)) {
    addReason(reasons, REASON_CODES.INVALID_ASPECT_RATIO);
  }

  const accepted = reasons.length === 0;
  return {
    schema_version: safeInput.schema_version || "13-4A",
    ok: accepted,
    status: accepted ? "accepted" : "rejected",
    safe_to_execute: accepted,
    reason_codes: accepted ? [REASON_CODES.ACCEPTED] : reasons,
    safe_message: accepted ? "Preflight accepted." : "Preflight rejected by safety checks.",
    warnings: [],
    sanitized_summary: {
      task_id: safeInput.task_id || skillRequest.task_id || null,
      skill_type: skillType || null,
      mode: mode || null,
      output_count: Number.isFinite(outputCount) ? outputCount : null,
      aspect_ratio: aspectRatio || null,
      manual_gate_confirmed: skillRequest.manual_gate?.confirmed === true,
      sensitive_field_count: sensitiveHits.length,
    },
  };
}

module.exports = {
  REASON_CODES,
  validatePreflight,
};
