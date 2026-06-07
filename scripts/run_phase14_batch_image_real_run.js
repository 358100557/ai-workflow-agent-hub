const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { validateBatchPreflight } = require("./batchPreflightValidator");
const { mapItemSafeImageOutputs } = require("./batchImageSafeOutputMapper");

const WORKSPACE_ROOT = path.resolve(__dirname, "..");
const BATCH_ID = "batch_image_demo_001";
const SCHEMA_VERSION = "14-4A";
const LIMIT_SCOPE = "phase14_mvp_preview_mock_first_controlled_real_run";
const REFERENCE_LIMIT_SCOPE = "phase14_3b_reference_semantics_schema_preflight_mock";
const BATCH_DATA_ROOT = path.resolve(WORKSPACE_ROOT, "hermes_console", "data", "batch_real_runs", BATCH_ID);
const SAFE_IMAGE_ROOT = path.resolve(WORKSPACE_ROOT, "output", "hermes_phase14_batch_safe_images", BATCH_ID);
const RUNTIME_ROOT = path.resolve(WORKSPACE_ROOT, "output", "hermes_phase14_batch_runtime", BATCH_ID);
const SINGLE_IMAGE_BRIDGE = path.resolve(WORKSPACE_ROOT, "hermes_console", "singleImageRealRunBridge.py");
const LOCAL_PROVIDER_ALIAS = "local_batch_image_tool_adapter";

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
  return {
    schema_version: SCHEMA_VERSION,
    item_id: item.item_id,
    item_index: item.item_index,
    failure_review: {
      summary: "Controlled batch item did not complete.",
      safe_reason: reason || "SAFE_BATCH_ITEM_REAL_RUN_FAILED",
      next_action: "Review the item prompt and safe execution settings before any future controlled rerun.",
      retryable: false,
      error_codes: [reason || "SAFE_BATCH_ITEM_REAL_RUN_FAILED"],
    },
    raw_blocked: true,
  };
}

function buildSuccessItemResult(item, safeImageUrl, finishedAt) {
  return {
    schema_version: SCHEMA_VERSION,
    item_id: item.item_id,
    item_index: item.item_index,
    item_skill_type: "image_generation",
    status: "success",
    output_count: 1,
    aspect_ratio: item.aspect_ratio,
    safe_outputs: {
      images: [
        {
          url: safeImageUrl,
          type: "image_file",
          item_id: item.item_id,
          aspect_ratio: item.aspect_ratio,
        },
      ],
    },
    reference_intent: item.reference_intent || "",
    reference_summary: buildReferenceSummary(item),
    failure_review: null,
    raw_blocked: true,
    updated_at: finishedAt,
  };
}

function buildFailedItemResult(item, failureReview, finishedAt) {
  return {
    schema_version: SCHEMA_VERSION,
    item_id: item.item_id,
    item_index: item.item_index,
    item_skill_type: "image_generation",
    status: "failed",
    output_count: 0,
    aspect_ratio: item.aspect_ratio,
    safe_outputs: {
      images: [],
    },
    reference_intent: item.reference_intent || "",
    reference_summary: buildReferenceSummary(item),
    failure_review: failureReview.failure_review,
    raw_blocked: true,
    updated_at: finishedAt,
  };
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
  const successItems = itemResults.filter((item) => item.status === "success");
  const failedItems = itemResults.filter((item) => item.status === "failed");
  const status = failedItems.length === 0 ? "success" : successItems.length === 0 ? "failed" : "partial_success";
  return {
    schema_version: SCHEMA_VERSION,
    batch_id: batchTask.batch_id,
    ok: status !== "failed",
    status,
    total_items: itemResults.length,
    success_count: successItems.length,
    failed_count: failedItems.length,
    safe_outputs: {
      images: successItems.flatMap((item) => item.safe_outputs.images || []),
    },
    failed_items: failedItems.map((item) => ({
      item_id: item.item_id,
      item_index: item.item_index,
      item_skill_type: item.item_skill_type,
      status: item.status,
      failure_review: item.failure_review,
    })),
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
    ok: batchSafeResult.ok,
    status: batchSafeResult.status,
    items: itemResults,
    preflight_result: summarizePreflight(preflightResult),
    safe_outputs: batchSafeResult.safe_outputs,
    failed_items: batchSafeResult.failed_items,
    raw_blocked: true,
    updated_at: nowIso(),
  };
  const status = {
    schema_version: SCHEMA_VERSION,
    batch_id: batchTask.batch_id,
    status: batchSafeResult.status,
    safe_to_display: true,
    total_items: batchSafeResult.total_items,
    success_count: batchSafeResult.success_count,
    failed_count: batchSafeResult.failed_count,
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
      status: "failed",
      total_items: batchTask.items.length,
      success_count: 0,
      failed_count: batchTask.items.length,
      safe_outputs: { images: [] },
      failed_items: batchTask.items.map((item) => ({
        item_id: item.item_id,
        item_index: item.item_index,
        item_skill_type: item.item_skill_type,
        status: "failed",
        failure_review: buildFailureReview(item, "SAFE_BATCH_PREFLIGHT_REJECTED").failure_review,
      })),
      raw_blocked: true,
      updated_at: nowIso(),
    };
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
