const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { validateBatchPreflight } = require("./batchPreflightValidator");
const { mapItemSafeImageOutputs } = require("./batchImageSafeOutputMapper");
const rerunPolicy = require("./batchRerunPolicy");

const WORKSPACE_ROOT = path.resolve(__dirname, "..");
const BATCH_ID = "batch_image_demo_001";
const SCHEMA_VERSION = "14-5F";
const LIMIT_SCOPE = "phase14_mvp_preview_mock_first_controlled_real_run";
const REFERENCE_LIMIT_SCOPE = "phase14_3b_reference_semantics_schema_preflight_mock";
const BATCH_DATA_ROOT = path.resolve(WORKSPACE_ROOT, "hermes_console", "data", "batch_real_runs", BATCH_ID);
const SAFE_IMAGE_ROOT = path.resolve(WORKSPACE_ROOT, "output", "hermes_phase14_batch_safe_images", BATCH_ID);
const RUNTIME_ROOT = path.resolve(WORKSPACE_ROOT, "output", "hermes_phase14_batch_runtime", BATCH_ID);
const SINGLE_IMAGE_BRIDGE = path.resolve(WORKSPACE_ROOT, "hermes_console", "singleImageRealRunBridge.py");
const LOCAL_PROVIDER_ALIAS = "local_batch_image_tool_adapter";
const DEFAULT_SKILL_TYPE = "image_generation";

const PENDING_ITEM_STATUSES = new Set(["created", "preview_ready", "waiting_approval"]);
const RUNNING_ITEM_STATUSES = new Set(["running", "processing"]);
const SUCCESS_ITEM_STATUSES = new Set(["success", "succeeded", "completed", "done"]);
const FAILED_ITEM_STATUSES = new Set(["failed", "error", "timeout", "cancelled", "canceled"]);

function nowIso() {
  return new Date().toISOString();
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), "utf8");
}

function safeRelative(filePath) {
  return path.relative(WORKSPACE_ROOT, filePath).replace(/\\/g, "/");
}

function isInsideRoot(targetPath, rootPath) {
  const target = path.resolve(targetPath);
  const root = path.resolve(rootPath);
  return target === root || target.startsWith(root + path.sep);
}

function safeItemId(index) {
  return `item_${String(index + 1).padStart(3, "0")}`;
}

function compactObject(value) {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined));
}

function truncateText(value, limit = 180) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text.length > limit ? `${text.slice(0, limit - 3)}...` : text;
}

function flattenStringList(values) {
  const result = [];
  for (const value of values) {
    if (!Array.isArray(value)) continue;
    for (const item of value) {
      const text = String(item || "").trim();
      if (text && !result.includes(text)) result.push(text);
    }
  }
  return result;
}

function referenceRoles(item) {
  const referenceAssets = Array.isArray(item && item.reference_assets) ? item.reference_assets : [];
  return Array.from(new Set(referenceAssets.map((asset) => asset && asset.standard_role).filter(Boolean)));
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

function buildItemInput(item) {
  const referenceAssets = Array.isArray(item && item.reference_assets) ? item.reference_assets : [];
  return {
    item_id: item.item_id,
    item_index: item.item_index,
    item_prompt: String(item.prompt || ""),
    item_references: referenceAssets.map((asset) => compactObject({
      asset_id: asset && asset.asset_id,
      type: asset && asset.type,
      standard_role: asset && asset.standard_role,
      custom_role: asset && asset.custom_role,
      priority: asset && asset.priority,
      required: asset && asset.required,
    })),
    aspect_ratio: item.aspect_ratio || null,
    output_count: Number(item.output_count || 0),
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
  if (normalized === "skipped") return "skipped";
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
    const status = normalizeItemStatus(item.item_status || item.status);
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
    created_by_skill: DEFAULT_SKILL_TYPE,
    source_task_id: batchId || BATCH_ID,
    source_item_id: itemId || image?.item_id || null,
    metadata: {
      aspect_ratio: image && image.aspect_ratio,
      type: image && image.type,
    },
  }));
}

function buildItemError(item, reason, createdAt, retryable) {
  return rerunPolicy.decorateBatchItemError({
    message: reason || "Controlled batch item did not complete.",
    raw_status: reason || "failed",
    retryable: typeof retryable === "boolean" ? retryable : undefined,
    provider: LOCAL_PROVIDER_ALIAS,
    skill: item?.item_skill_type || DEFAULT_SKILL_TYPE,
    created_at: createdAt,
  });
}

function buildReferenceSummary(item) {
  const referenceAssets = Array.isArray(item.reference_assets) ? item.reference_assets : [];
  return {
    reference_count: referenceAssets.length,
    standard_roles: Array.from(new Set(referenceAssets.map((asset) => asset.standard_role).filter(Boolean))),
    custom_roles_count: referenceAssets.filter((asset) => asset.custom_role).length,
    reference_intent_present: Boolean(item.reference_intent),
    layout_constraints_present: Boolean(item.layout_constraints && Object.keys(item.layout_constraints).length),
    reference_policy_present: Boolean(item.reference_policy && Object.keys(item.reference_policy).length),
    postprocess_policy_present: Boolean(item.postprocess_policy && Object.keys(item.postprocess_policy).length),
  };
}

function referencePromptSummary(item) {
  const parts = [];
  if (item.reference_intent) parts.push(`Reference intent: ${item.reference_intent}`);
  const summary = buildReferenceSummary(item);
  if (summary.standard_roles.length) {
    parts.push(`Reference roles: ${summary.standard_roles.join(", ")}.`);
  }
  if (item.layout_constraints && item.layout_constraints.composition) {
    parts.push(`Layout composition: ${item.layout_constraints.composition}.`);
  }
  if (item.reference_policy && Object.keys(item.reference_policy).length) {
    const policy = Object.entries(item.reference_policy)
      .map(([key, value]) => `${key}=${value}`)
      .join(", ");
    parts.push(`Reference policy: ${policy}.`);
  }
  return parts.join(" ");
}

function buildBatchTask() {
  const sharedConstraints = {
    allow_video: false,
    allow_auto_retry: false,
    expose_raw_result: false,
    initial_max_reference_assets_per_item: 4,
    reference_limit_scope: REFERENCE_LIMIT_SCOPE,
  };

  const items = [
    {
      item_id: "item_001",
      item_index: 0,
      item_skill_type: "image_generation",
      item_status: "ready_to_execute",
      prompt: "生成一张中性原创山间公路户外广告图，清晰主体，9:16 竖版商业海报构图，自然光，高级质感。",
      aspect_ratio: "9:16",
      output_count: 1,
      reference_intent: "Use the reference semantics only as safe style and composition guidance.",
      reference_assets: [
        {
          asset_id: "ref_style_001",
          type: "unknown",
          standard_role: "style_reference",
          custom_role: "outdoor campaign mood reference",
          description: "Safe semantic style reference without raw file payload.",
          placement: "reference_only",
          priority: 1,
          required: false,
          preserve: ["clean commercial mood"],
          allow_change: ["background details", "lighting intensity"],
          constraints: {},
        },
      ],
      layout_constraints: {
        composition: "single_subject_vertical_ad",
        main_subject: "original campaign subject",
        crop_policy: "balanced_padding",
      },
      reference_policy: {
        preserve_product_structure: false,
        allow_background_change: true,
        allow_lighting_change: true,
      },
      constraints: sharedConstraints,
      safe_outputs: {},
      failure_review: null,
    },
    {
      item_id: "item_002",
      item_index: 1,
      item_skill_type: "image_generation",
      item_status: "ready_to_execute",
      prompt: "生成一张中性原创湖畔雪山户外广告图，开阔自然场景，9:16 竖版，主体完整，画面干净。",
      aspect_ratio: "9:16",
      output_count: 1,
      reference_intent: "Scene semantics guide the background mood; no raw reference payload is provided.",
      reference_assets: [
        {
          asset_id: "ref_scene_001",
          type: "unknown",
          standard_role: "scene_reference",
          custom_role: "open natural background mood reference",
          description: "Safe semantic scene reference.",
          placement: "background",
          priority: 1,
          required: false,
          preserve: ["open landscape feeling"],
          allow_change: ["weather", "foreground details"],
          constraints: {},
        },
      ],
      layout_constraints: {
        composition: "subject_integrated_with_background",
        background_source: "ref_scene_001",
        main_subject: "original campaign subject",
      },
      reference_policy: {
        allow_background_change: true,
        allow_subject_reposition: true,
      },
      constraints: sharedConstraints,
      safe_outputs: {},
      failure_review: null,
    },
    {
      item_id: "item_003",
      item_index: 2,
      item_skill_type: "image_generation",
      item_status: "ready_to_execute",
      prompt: "生成一张中性原创沙漠峡谷户外广告图，强烈空间层次，9:16 竖版，商业广告质感。",
      aspect_ratio: "9:16",
      output_count: 1,
      reference_intent: "Composition and color semantics guide the result without direct reference files.",
      reference_assets: [
        {
          asset_id: "ref_composition_001",
          type: "unknown",
          standard_role: "composition_reference",
          custom_role: "wide canyon depth composition",
          description: "Safe semantic composition reference.",
          placement: "full_frame",
          priority: 1,
          required: false,
          preserve: ["depth", "vertical composition"],
          allow_change: ["subject styling", "foreground texture"],
          constraints: {},
        },
      ],
      layout_constraints: {
        composition: "deep_vertical_landscape_ad",
        anchor_position: "center",
        negative_space: "upper_third",
      },
      reference_policy: {
        preserve_color: false,
        allow_lighting_change: true,
      },
      constraints: sharedConstraints,
      safe_outputs: {},
      failure_review: null,
    },
    {
      item_id: "item_004",
      item_index: 3,
      item_skill_type: "image_generation",
      item_status: "ready_to_execute",
      prompt: "生成一张中性原创森林木屋户外广告图，温暖自然氛围，9:16 竖版，主体清晰，适合商业展示。",
      aspect_ratio: "9:16",
      output_count: 1,
      reference_intent: "Material and lighting semantics are retained for safe summary only.",
      reference_assets: [
        {
          asset_id: "ref_lighting_001",
          type: "unknown",
          standard_role: "lighting_reference",
          custom_role: "warm natural light reference",
          description: "Safe semantic lighting reference.",
          placement: "reference_only",
          priority: 1,
          required: false,
          preserve: ["warm natural mood"],
          allow_change: ["background objects", "camera angle"],
          constraints: {},
        },
      ],
      layout_constraints: {
        composition: "cozy_outdoor_vertical_ad",
        main_subject: "original campaign subject",
        crop_policy: "balanced_padding",
      },
      reference_policy: {
        allow_background_change: true,
        allow_lighting_change: true,
      },
      constraints: sharedConstraints,
      safe_outputs: {},
      failure_review: null,
    },
  ];

  return {
    schema_version: SCHEMA_VERSION,
    batch_id: BATCH_ID,
    task_type: "batch_image_generation",
    title: "Controlled Original Outdoor Ad Image Batch Real-run",
    short_task_summary: "Generate four original outdoor ad images.",
    mode: "controlled_real_run",
    manual_gate: {
      required: true,
      confirmed: true,
      confirmed_by: "local_user",
    },
    batch_status: "ready_to_execute",
    batch_constraints: {
      initial_max_batch_items: 4,
      limit_scope: LIMIT_SCOPE,
      initial_max_reference_assets_per_item: 4,
      reference_limit_scope: REFERENCE_LIMIT_SCOPE,
      allow_batch_video: false,
      allow_auto_retry: false,
      allow_multi_provider: false,
      ui_direct_provider: false,
      expose_raw_result: false,
      concurrency_limit: 1,
    },
    items,
    estimated_outputs: {
      image_count: 4,
    },
    warnings: [],
    blocked_reasons: [],
  };
}

function buildPreflightInput(batchTask) {
  return {
    schema_version: "14-2A",
    batch_task: batchTask,
    provider_capability: {
      capability_id: "phase14_controlled_batch_image_static",
      supports_batch_image: true,
      supported_item_skill_types: ["image_generation"],
      supported_aspect_ratios: ["9:16"],
    },
    execution_context: {
      requested_mode: "controlled_real_run",
      is_batch_request: true,
      requested_item_count: batchTask.items.length,
      concurrency_limit: 1,
    },
    safety_policy: {
      requires_safe_outputs: true,
      allow_sensitive_fields: false,
    },
  };
}

function summarizePreflight(result) {
  return {
    schema_version: result.schema_version,
    ok: result.ok,
    status: result.status,
    safe_to_execute: result.safe_to_execute,
    reason_codes: Array.isArray(result.reason_codes) ? result.reason_codes : [],
    warnings: Array.isArray(result.warnings) ? result.warnings : [],
  };
}

function buildFailureReview(item, reason) {
  const retryable = rerunPolicy.isRetryableBatchItemError({
    raw_status: reason || "SAFE_BATCH_ITEM_REAL_RUN_FAILED",
    message: reason || "SAFE_BATCH_ITEM_REAL_RUN_FAILED",
  });
  return {
    schema_version: SCHEMA_VERSION,
    item_id: item.item_id,
    item_index: item.item_index,
    failure_review: {
      summary: "Controlled batch item did not complete.",
      safe_reason: reason || "SAFE_BATCH_ITEM_REAL_RUN_FAILED",
      next_action: "Review the item prompt and safe execution settings before any future controlled rerun.",
      retryable,
      error_codes: [reason || "SAFE_BATCH_ITEM_REAL_RUN_FAILED"],
    },
    raw_blocked: true,
  };
}

function buildSuccessItemResult(item, safeImageUrl, finishedAt) {
  const contextIsolation = buildContextIsolation(item);
  const images = [
    {
      url: safeImageUrl,
      type: "image_file",
      item_id: item.item_id,
      aspect_ratio: item.aspect_ratio,
    },
  ];
  const outputAssets = buildOutputAssets(images, item.item_id, BATCH_ID);
  return rerunPolicy.ensureItemRetryMetadata({
    schema_version: SCHEMA_VERSION,
    item_id: item.item_id,
    item_index: item.item_index,
    item_skill_type: item.item_skill_type || DEFAULT_SKILL_TYPE,
    item_status: "success",
    status: "success",
    input_summary: truncateText(item.prompt),
    item_input: buildItemInput(item),
    output_count: 1,
    aspect_ratio: item.aspect_ratio,
    safe_outputs: {
      images,
      assets: outputAssets,
    },
    output_assets: outputAssets,
    error: null,
    retryable: false,
    reference_intent: item.reference_intent || "",
    reference_summary: buildReferenceSummary(item),
    semantic_summary: buildSemanticSummary(item, contextIsolation.warnings),
    context_isolation: contextIsolation,
    failure_review: null,
    raw_blocked: true,
    updated_at: finishedAt,
  }, {
    provider: LOCAL_PROVIDER_ALIAS,
    skill: item.item_skill_type || DEFAULT_SKILL_TYPE,
    created_at: finishedAt,
  });
}

function buildFailedItemResult(item, failureReview, finishedAt) {
  const contextIsolation = buildContextIsolation(item);
  const reason = failureReview?.failure_review?.safe_reason || "SAFE_BATCH_ITEM_REAL_RUN_FAILED";
  const reviewRetryable = failureReview?.failure_review?.retryable === true ? true : undefined;
  const error = buildItemError(item, reason, finishedAt, reviewRetryable);
  return rerunPolicy.ensureItemRetryMetadata({
    schema_version: SCHEMA_VERSION,
    item_id: item.item_id,
    item_index: item.item_index,
    item_skill_type: item.item_skill_type || DEFAULT_SKILL_TYPE,
    item_status: "failed",
    status: "failed",
    input_summary: truncateText(item.prompt),
    item_input: buildItemInput(item),
    output_count: 0,
    aspect_ratio: item.aspect_ratio,
    safe_outputs: {
      images: [],
      assets: [],
    },
    output_assets: [],
    error,
    retryable: error.retryable,
    reference_intent: item.reference_intent || "",
    reference_summary: buildReferenceSummary(item),
    semantic_summary: buildSemanticSummary(item, contextIsolation.warnings),
    context_isolation: contextIsolation,
    failure_review: failureReview.failure_review,
    raw_blocked: true,
    updated_at: finishedAt,
  }, {
    provider: LOCAL_PROVIDER_ALIAS,
    skill: item.item_skill_type || DEFAULT_SKILL_TYPE,
    created_at: finishedAt,
  });
}

function runSingleImageItem(item) {
  const runtimeRoot = path.resolve(RUNTIME_ROOT, item.item_id);
  const generatedRoot = path.resolve(runtimeRoot, "generated");
  const inputPath = path.resolve(runtimeRoot, "single_image_input.json");
  fs.rmSync(runtimeRoot, { recursive: true, force: true });
  fs.mkdirSync(generatedRoot, { recursive: true });

  const promptSummary = referencePromptSummary(item);
  const prompt = promptSummary ? `${item.prompt}\n${promptSummary}` : item.prompt;
  writeJson(inputPath, {
    taskId: `${BATCH_ID}_${item.item_id}`,
    prompt,
    modelLabel: "controlled_batch_image",
    ratio: item.aspect_ratio,
    provider: LOCAL_PROVIDER_ALIAS,
    outputDir: generatedRoot,
    taskDir: runtimeRoot,
  });

  const result = spawnSync("python", [SINGLE_IMAGE_BRIDGE, inputPath], {
    cwd: WORKSPACE_ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    windowsHide: true,
    timeout: 10 * 60 * 1000,
  });

  let bridgeResult = {};
  try {
    bridgeResult = JSON.parse(String(result.stdout || "{}"));
  } catch (_error) {
    bridgeResult = {};
  }

  const finishedAt = nowIso();
  if (result.error && result.error.code === "ETIMEDOUT") {
    fs.rmSync(runtimeRoot, { recursive: true, force: true });
    const review = buildFailureReview(item, "SAFE_BATCH_ITEM_TIMEOUT");
    return buildFailedItemResult(item, review, finishedAt);
  }

  const mappedSafeImages = mapItemSafeImageOutputs(item.item_id, bridgeResult, {
    aspect_ratio: item.aspect_ratio,
  });
  if (mappedSafeImages.length > 0) {
    fs.rmSync(runtimeRoot, { recursive: true, force: true });
    return buildSuccessItemResult(item, mappedSafeImages[0].url, finishedAt);
  }

  if (bridgeResult.ok === true && bridgeResult.imagePath) {
    const imagePath = path.resolve(String(bridgeResult.imagePath));
    if (!isInsideRoot(imagePath, generatedRoot)) {
      fs.rmSync(runtimeRoot, { recursive: true, force: true });
      const review = buildFailureReview(item, "SAFE_BATCH_ITEM_OUTPUT_PATH_REJECTED");
      return buildFailedItemResult(item, review, finishedAt);
    }
    const extension = path.extname(imagePath).toLowerCase() || ".png";
    const safeImagePath = path.resolve(SAFE_IMAGE_ROOT, `${item.item_id}${extension}`);
    fs.mkdirSync(path.dirname(safeImagePath), { recursive: true });
    fs.copyFileSync(imagePath, safeImagePath);
    fs.rmSync(runtimeRoot, { recursive: true, force: true });
    return buildSuccessItemResult(item, safeRelative(safeImagePath), finishedAt);
  }

  fs.rmSync(runtimeRoot, { recursive: true, force: true });
  const failureType = bridgeResult && bridgeResult.failureType ? String(bridgeResult.failureType) : "SAFE_BATCH_ITEM_REAL_RUN_FAILED";
  const review = buildFailureReview(item, failureType.replace(/[^A-Z0-9_-]/gi, "_").toUpperCase());
  return buildFailedItemResult(item, review, finishedAt);
}

function buildBatchSafeResult(batchTask, itemResults) {
  const normalizedItemResults = itemResults.map((item) => rerunPolicy.ensureItemRetryMetadata(item, {
    provider: LOCAL_PROVIDER_ALIAS,
    skill: item?.item_skill_type || DEFAULT_SKILL_TYPE,
    created_at: item?.updated_at,
  }));
  const successItems = normalizedItemResults.filter((item) => normalizeItemStatus(item.item_status || item.status) === "success");
  const failedItems = normalizedItemResults.filter((item) => normalizeItemStatus(item.item_status || item.status) === "failed");
  const statusCounts = summarizeItemStatuses(normalizedItemResults);
  const batchStatus = batchStatusFromCounts(statusCounts);
  const status = legacyStatusFromBatchStatus(batchStatus);
  const safeImages = successItems.flatMap((item) => item.safe_outputs?.images || []);
  const outputAssets = buildOutputAssets(safeImages, "batch", batchTask.batch_id);
  return {
    schema_version: SCHEMA_VERSION,
    batch_id: batchTask.batch_id,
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
    item_statuses: normalizedItemResults.map((item) => ({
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
      semantic_warnings: Array.from(new Set(normalizedItemResults.flatMap((item) => item.semantic_summary?.semantic_warnings || []))),
    },
    failed_items: rerunPolicy.buildFailedItemSummaries(failedItems),
    ...rerunPolicy.buildBatchRerunFields(normalizedItemResults),
    raw_blocked: true,
    updated_at: nowIso(),
  };
}

function writeBatchArtifacts(batchTask, preflightResult, itemResults, batchSafeResult) {
  writeJson(path.resolve(BATCH_DATA_ROOT, "batch_task.json"), batchTask);
  for (const itemResult of itemResults) {
    const itemRoot = path.resolve(BATCH_DATA_ROOT, "items", itemResult.item_id);
    writeJson(path.resolve(itemRoot, "safe_result.json"), itemResult);
    if (itemResult.status === "failed" && itemResult.failure_review) {
      writeJson(path.resolve(itemRoot, "failure_review.json"), {
        schema_version: SCHEMA_VERSION,
        item_id: itemResult.item_id,
        item_index: itemResult.item_index,
        failure_review: itemResult.failure_review,
        raw_blocked: true,
      });
    }
  }

  const safeAdapterResult = {
    schema_version: SCHEMA_VERSION,
    batch_id: batchTask.batch_id,
    ok: batchSafeResult.ok,
    batch_status: batchSafeResult.batch_status,
    status: batchSafeResult.status,
    total_items: batchSafeResult.total_items,
    success_count: batchSafeResult.success_count,
    failed_count: batchSafeResult.failed_count,
    running_count: batchSafeResult.running_count,
    items: itemResults,
    preflight_result: summarizePreflight(preflightResult),
    safe_outputs: batchSafeResult.safe_outputs,
    output_assets: batchSafeResult.output_assets,
    item_statuses: batchSafeResult.item_statuses,
    semantic_summary: batchSafeResult.semantic_summary,
    failed_items: batchSafeResult.failed_items,
    failed_item_ids: batchSafeResult.failed_item_ids,
    retryable_items: batchSafeResult.retryable_items,
    non_retryable_items: batchSafeResult.non_retryable_items,
    manual_review_items: batchSafeResult.manual_review_items,
    retryable_count: batchSafeResult.retryable_count,
    non_retryable_count: batchSafeResult.non_retryable_count,
    manual_review_count: batchSafeResult.manual_review_count,
    rerun_policy: batchSafeResult.rerun_policy,
    raw_blocked: true,
    updated_at: nowIso(),
  };
  const status = {
    schema_version: SCHEMA_VERSION,
    batch_id: batchTask.batch_id,
    batch_status: batchSafeResult.batch_status,
    status: batchSafeResult.status,
    safe_to_display: true,
    total_items: batchSafeResult.total_items,
    success_count: batchSafeResult.success_count,
    failed_count: batchSafeResult.failed_count,
    running_count: batchSafeResult.running_count,
    retryable_count: batchSafeResult.retryable_count,
    manual_review_count: batchSafeResult.manual_review_count,
    rerun_supported: Boolean(batchSafeResult.rerun_policy && batchSafeResult.rerun_policy.supported),
    raw_blocked: true,
    updated_at: nowIso(),
  };

  writeJson(path.resolve(BATCH_DATA_ROOT, "safe_result.json"), batchSafeResult);
  writeJson(path.resolve(BATCH_DATA_ROOT, "safe_adapter_result.json"), safeAdapterResult);
  writeJson(path.resolve(BATCH_DATA_ROOT, "status.json"), status);
}

function main() {
  const batchTask = buildBatchTask();
  const preflightInput = buildPreflightInput(batchTask);
  const preflightResult = validateBatchPreflight(preflightInput);

  if (!preflightResult.ok) {
    const failedResult = {
      schema_version: SCHEMA_VERSION,
      batch_id: batchTask.batch_id,
      ok: false,
      batch_status: "failed",
      status: "failed",
      total_items: batchTask.items.length,
      success_count: 0,
      failed_count: batchTask.items.length,
      running_count: 0,
      safe_outputs: { images: [], assets: [] },
      output_assets: [],
      failed_items: batchTask.items.map((item) => {
        const failureReview = buildFailureReview(item, "SAFE_BATCH_PREFLIGHT_REJECTED").failure_review;
        const error = buildItemError(item, "SAFE_BATCH_PREFLIGHT_REJECTED", nowIso(), false);
        return {
          item_id: item.item_id,
          item_index: item.item_index,
          item_skill_type: item.item_skill_type,
          item_status: "failed",
          status: "failed",
          error,
          retryable: false,
          failure_review: failureReview,
        };
      }),
      raw_blocked: true,
      updated_at: nowIso(),
    };
    const rerunFields = rerunPolicy.buildBatchRerunFields(failedResult.failed_items);
    Object.assign(failedResult, rerunFields);
    writeBatchArtifacts(batchTask, preflightResult, [], failedResult);
    console.log(JSON.stringify({
      batch_id: batchTask.batch_id,
      total_items: batchTask.items.length,
      success_count: 0,
      failed_count: batchTask.items.length,
      status: "failed",
      raw_blocked: true,
    }));
    process.exit(1);
  }

  const itemResults = [];
  for (const item of batchTask.items) {
    itemResults.push(runSingleImageItem(item));
  }

  const batchSafeResult = buildBatchSafeResult(batchTask, itemResults);
  writeBatchArtifacts(batchTask, preflightResult, itemResults, batchSafeResult);
  console.log(JSON.stringify({
    batch_id: batchTask.batch_id,
    total_items: batchSafeResult.total_items,
    success_count: batchSafeResult.success_count,
    failed_count: batchSafeResult.failed_count,
    status: batchSafeResult.status,
    raw_blocked: true,
  }));
}

main();
