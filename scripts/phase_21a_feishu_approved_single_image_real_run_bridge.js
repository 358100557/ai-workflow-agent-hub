"use strict";

const crypto = require("crypto");
const fs = require("fs");
const fsp = require("fs/promises");
const os = require("os");
const path = require("path");

const {
  buildApplyPreviewFromInboundPayload,
} = require("./phase_20e_3c_feishu_task_draft_to_apply_preview_bridge");
const {
  confirmApplyPreview,
  validateExecutionHandoff,
} = require("./phase_20e_3d_apply_preview_manual_gate_confirm_bridge");
const {
  PHASE_TEST_MAX_OUTPUTS,
  performPhase19A2RealRun,
} = require("./run_phase_19a2_feishu_image_real_run");
const {
  detectAspectRatio,
  normalizeText,
  redactSensitiveText,
} = require("./phase_20e_3b_feishu_inbound_task_draft_builder");

const ROOT = path.resolve(__dirname, "..");
const PHASE = "21A";
const REAL_RUN_CONFIRM_ENV = "PHASE_21A_REAL_RUN_CONFIRM";
const REAL_PROVIDER_CONFIRM_ENV = "PHASE_21A_REAL_PROVIDER_CONFIRM";
const OUTPUT_COUNT_LIMIT = 1;
const DEFAULT_PROVIDER = "apimart";
const PROJECT_ARTIFACT_ROOT = path.resolve(ROOT, "output", "phase21a_feishu_real_runs");
const DEFAULT_FEISHU_MESSAGE = "\u5e2e\u6211\u751f\u6210\u4e00\u5f20\u865a\u6784\u65b0\u80fd\u6e90\u9ad8\u7ea7\u6c7d\u8f66\u5e7f\u544a\u56fe\uff0c16:9\uff0c\u79d1\u6280\u611f\uff0c\u9ad8\u7ea7\u5546\u4e1a\u6444\u5f71\u98ce\u683c\uff0c\u5148\u8ba9\u6211\u786e\u8ba4\u3002";
const FALLBACK_PROVIDER_PROMPT = "\u751f\u6210\u4e00\u5f20\u865a\u6784\u65b0\u80fd\u6e90\u9ad8\u7ea7\u6c7d\u8f66\u5e7f\u544a\u56fe\uff0c16:9\uff0c\u79d1\u6280\u611f\uff0c\u9ad8\u7ea7\u5546\u4e1a\u6444\u5f71\u98ce\u683c\u3002";
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

const SENSITIVE_MARKERS = [
  "api_key",
  "app_secret",
  "authorization",
  "bearer",
  "chat_id",
  "encrypt_key",
  "feishu_encrypt_key",
  "feishu_verification_token",
  "headers",
  "open_id",
  "provider_request",
  "provider_response",
  "raw_request",
  "raw_response",
  "receive_id",
  "secret",
  "signature",
  "tenant_access_token",
  "token",
  "union_id",
  "user_id",
  "webhook",
  ".env",
  ".local",
];

function nowIso() {
  return new Date().toISOString();
}

function isObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function stableId(prefix, text) {
  const digest = crypto.createHash("sha256").update(String(text || "")).digest("hex").slice(0, 12);
  return `${prefix}_${digest}`;
}

function safeId(value, fallbackText) {
  const text = normalizeText(value).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
  if (text) return text;
  return stableId("phase21a_feishu", fallbackText);
}

function safeTimestamp(value) {
  const text = normalizeText(value || nowIso());
  const compact = text.replace(/[-:.TZ]/g, "").replace(/[^0-9]/g, "").slice(0, 14);
  return compact || "phase21a_run";
}

function relativeToProject(filePath) {
  return path.relative(ROOT, filePath).split(path.sep).join("/");
}

function realProviderConfirmed() {
  return String(process.env[REAL_RUN_CONFIRM_ENV] || "").toLowerCase() === "true" ||
    String(process.env[REAL_PROVIDER_CONFIRM_ENV] || "").toLowerCase() === "true";
}

function assertNoSensitiveText(label, value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const lowered = String(text || "").toLowerCase();
  for (const marker of SENSITIVE_MARKERS) {
    if (lowered.includes(marker.toLowerCase())) {
      throw new Error(`${label} leaked sensitive marker: ${marker}`);
    }
  }
  if (/[a-zA-Z]:[\\/]/.test(String(text || ""))) {
    throw new Error(`${label} leaked local absolute path`);
  }
}

function buildFeishuInboundPayload(messageText = DEFAULT_FEISHU_MESSAGE) {
  return {
    schema: "2.0",
    header: {
      event_type: "im.message.receive_v1",
    },
    event: {
      message: {
        message_type: "text",
        content: JSON.stringify({ text: messageText }),
      },
    },
  };
}

function providerPromptFromPreview(preview) {
  const raw = normalizeText(preview.original_message || preview.user_intent_summary || FALLBACK_PROVIDER_PROMPT)
    .replace(/@AI Studio Bot/gi, "")
    .replace(/\u5148\u8ba9\u6211\u786e\u8ba4[.?!\u3002\uff01\uff1f]*/g, "")
    .replace(/\u8bf7\u5148\u8ba9\u6211\u786e\u8ba4[.?!\u3002\uff01\uff1f]*/g, "")
    .replace(/\u7b49\u6211\u786e\u8ba4[.?!\u3002\uff01\uff1f]*/g, "")
    .replace(/\u4e0d\u8981\u76f4\u63a5\u6267\u884c[.?!\u3002\uff01\uff1f]*/g, "")
    .trim();
  return raw || FALLBACK_PROVIDER_PROMPT;
}

function buildPhase21AFlow(options = {}) {
  const messageText = options.messageText || DEFAULT_FEISHU_MESSAGE;
  const taskId = options.taskId || stableId("phase21a_feishu", messageText);
  const previewResult = buildApplyPreviewFromInboundPayload(buildFeishuInboundPayload(messageText), {
    inputSource: options.inputSource || "phase_21a_feishu_message",
    taskId,
    createdAt: options.previewCreatedAt,
    draftCreatedAt: options.draftCreatedAt,
  });
  const preview = previewResult.apply_preview;
  const waitingSummary = buildWaitingApprovalSummary(preview);
  return {
    inbound_payload_created: true,
    draft_created: previewResult.draft_created,
    apply_preview_created: previewResult.apply_preview_created,
    draft: previewResult.draft,
    apply_preview: preview,
    waiting_summary: waitingSummary,
  };
}

function buildWaitingApprovalSummary(preview) {
  const summary = {
    phase: PHASE,
    task_id: preview.task_id,
    source: preview.source,
    source_channel: preview.source_channel,
    scenario_type: preview.scenario_type,
    review_status: preview.review_status,
    safe_to_execute: false,
    manual_gate_required: preview.manual_gate_required === true,
    auto_execute_blocked: true,
    provider_called: false,
    real_run_called: false,
    image_generated: false,
    feishu_callback_sent: false,
    frontend_modified: false,
    result: "BLOCKED",
    blocked_reason: "waiting_approval_requires_explicit_approval",
  };
  validateWaitingApprovalSummary(summary);
  return summary;
}

function validateWaitingApprovalSummary(summary) {
  if (summary.review_status !== "waiting_approval" && summary.review_status !== "review_required") {
    throw new Error("waiting_review_status_must_block_execution");
  }
  if (summary.safe_to_execute !== false) throw new Error("waiting_safe_to_execute_must_be_false");
  if (summary.manual_gate_required !== true) throw new Error("waiting_manual_gate_required");
  if (summary.auto_execute_blocked !== true) throw new Error("waiting_auto_execute_blocked_required");
  if (summary.provider_called !== false) throw new Error("waiting_provider_must_not_be_called");
  if (summary.real_run_called !== false) throw new Error("waiting_real_run_must_not_be_called");
  if (summary.image_generated !== false) throw new Error("waiting_image_must_not_be_generated");
  if (summary.feishu_callback_sent !== false) throw new Error("waiting_callback_must_not_be_sent");
  if (summary.frontend_modified !== false) throw new Error("waiting_frontend_must_not_be_modified");
  assertNoSensitiveText("phase21a_waiting_summary", summary);
  return true;
}

function buildApprovedConfirmation(preview, options = {}) {
  const confirmation = confirmApplyPreview(preview, {
    decision: "approved",
    confirmed_by: options.confirmedBy || "local_manual_gate_phase21a",
    confirm_source: options.confirmSource || "phase21a_explicit_manual_approval",
    confirmed_at: options.confirmedAt || nowIso(),
  }, {
    inputSource: "phase_21a_apply_preview",
    createdAt: options.confirmedAt,
  });
  if (confirmation.handoff_created !== true || !confirmation.execution_handoff) {
    throw new Error("approved_confirmation_failed_to_create_handoff");
  }
  validateExecutionHandoff(confirmation.execution_handoff);
  return confirmation;
}

function buildApprovedRealRunTask(preview, executionHandoff, options = {}) {
  validateExecutionHandoff(executionHandoff);
  if (executionHandoff.review_status !== "approved") throw new Error("approved_review_status_required");
  if (executionHandoff.safe_to_execute !== true) throw new Error("approved_safe_to_execute_required");
  if (executionHandoff.manual_gate_decision !== "approved") throw new Error("approved_manual_gate_decision_required");

  const original = normalizeText(preview.original_message || executionHandoff.original_message);
  const prompt = providerPromptFromPreview(preview);
  const taskId = safeId(options.taskId || preview.task_id, original);
  const aspectRatio = detectAspectRatio(original) || options.aspectRatio || "16:9";
  const task = {
    version: "phase_21a_feishu_approved_single_image_real_run_task_v0",
    phase: PHASE,
    task_id: taskId,
    source: "feishu",
    source_channel: "feishu",
    source_detail: "feishu_inbound",
    original_message_summary: redactSensitiveText(original, 140),
    user_intent_summary: redactSensitiveText(preview.user_intent_summary || executionHandoff.user_intent_summary, 140),
    scenario_group: preview.scenario_group,
    scenario_domain: preview.scenario_domain,
    scenario_family: preview.scenario_family,
    scenario_type: preview.scenario_type,
    task_type: "image_generation",
    status: "approved",
    review_status: "approved",
    approval_status: "approved",
    input_prompt: prompt,
    user_request: prompt,
    prompt,
    aspect_ratio: aspectRatio,
    output_count: OUTPUT_COUNT_LIMIT,
    count: OUTPUT_COUNT_LIMIT,
    max_outputs: OUTPUT_COUNT_LIMIT,
    expected_outputs: {
      images: OUTPUT_COUNT_LIMIT,
    },
    requires_approval: true,
    manual_gate: {
      required: true,
      status: "approved",
      decision: "approved",
    },
    execution_mode: {
      dry_run: false,
      real_run: false,
      provider_call: false,
    },
    run_mode: "manual_approved_real_run",
    real_run_allowed: true,
    provider_call_allowed: true,
    auto_execute: false,
    auto_retry: false,
    retry_count: 0,
    was_retried: false,
    batch: false,
    video: false,
    fallback_provider: false,
    feishu_callback_sent: false,
    frontend_modified: false,
    safety: {
      auto_execute: false,
      auto_retry: false,
      retry_count: 0,
      batch: false,
      video: false,
      fallback_provider: false,
      output_count: OUTPUT_COUNT_LIMIT,
    },
    created_from: "phase_21a_feishu_approved_apply_preview",
    created_at: options.createdAt || nowIso(),
  };
  validateApprovedRealRunTask(task);
  return task;
}

function validateApprovedRealRunTask(task) {
  if (task.source !== "feishu") throw new Error("real_run_task_source_must_be_feishu");
  if (task.source_channel !== "feishu") throw new Error("real_run_task_source_channel_must_be_feishu");
  if (task.status !== "approved" || task.review_status !== "approved") throw new Error("real_run_task_must_be_approved");
  if (task.manual_gate?.status !== "approved") throw new Error("manual_gate_status_must_be_approved");
  if (task.output_count !== OUTPUT_COUNT_LIMIT) throw new Error("output_count_must_be_one");
  if (task.expected_outputs?.images !== OUTPUT_COUNT_LIMIT) throw new Error("expected_images_must_be_one");
  if (task.batch === true || task.video === true || task.fallback_provider === true) {
    throw new Error("batch_video_fallback_not_allowed");
  }
  if (task.auto_execute === true || task.auto_retry === true || task.retry_count !== 0) {
    throw new Error("auto_execute_or_retry_not_allowed");
  }
  return true;
}

async function writeJson(filePath, value) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function listImageFiles(root) {
  const files = [];
  async function walk(current) {
    let entries = [];
    try {
      entries = await fsp.readdir(current, { withFileTypes: true });
    } catch (_error) {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile() && IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        const stat = await fsp.stat(fullPath);
        if (stat.size > 0) files.push({ path: fullPath, size: stat.size, mtimeMs: stat.mtimeMs });
      }
    }
  }
  await walk(root);
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

function buildPhase21AArtifactResult(runTask, runResult, artifact, completedAt) {
  return {
    schema_version: "phase_21a_feishu_real_provider_artifact_result_v0",
    phase: PHASE,
    task_id: runTask.task_id,
    source: "feishu",
    source_channel: "feishu",
    source_detail: runTask.source_detail,
    review_status: "approved",
    safe_to_execute: true,
    task_status: runResult.final_status || "success",
    artifact_status: "ready",
    image_generated: true,
    generated_images_count: OUTPUT_COUNT_LIMIT,
    output_count: OUTPUT_COUNT_LIMIT,
    provider_called: runResult.provider_called === true,
    provider_call_count: Number(runResult.provider_call_count || 0),
    real_run_called: runResult.mode === "executed",
    feishu_callback_sent: false,
    frontend_modified: false,
    image_uploaded: false,
    rich_card_sent: false,
    batch: false,
    video: false,
    fallback_provider: false,
    outputs: {
      images: [artifact],
    },
    completed_at: completedAt,
  };
}

function buildPhase21AArtifactAdapterResult(runTask, runResult, artifact, completedAt) {
  return {
    schema_version: "phase_21a_feishu_real_provider_artifact_adapter_result_v0",
    phase: PHASE,
    adapter: "phase_21a_real_provider_artifact_persistence",
    ok: true,
    status: "success",
    task_id: runTask.task_id,
    source: "feishu",
    source_channel: "feishu",
    review_status: "approved",
    task_status: runResult.final_status || "success",
    artifact_status: "ready",
    image_generated: true,
    generated_images_count: OUTPUT_COUNT_LIMIT,
    output_count: OUTPUT_COUNT_LIMIT,
    provider_called: runResult.provider_called === true,
    provider_call_count: Number(runResult.provider_call_count || 0),
    real_run_called: runResult.mode === "executed",
    feishu_callback_sent: false,
    frontend_modified: false,
    image_uploaded: false,
    rich_card_sent: false,
    outputs: {
      images: [artifact],
    },
    safe_outputs: {
      image_count: OUTPUT_COUNT_LIMIT,
      images: [artifact.relative_path],
    },
    standardized_at: completedAt,
  };
}

async function persistRealProviderArtifact(runTask, runResult, prepared, options = {}) {
  const providerCallCount = Number(runResult.provider_call_count || 0);
  const generatedCount = Number(runResult.generated_image_count || 0);
  const shouldPersist = runResult.mode === "executed" &&
    runResult.final_status === "success" &&
    generatedCount === OUTPUT_COUNT_LIMIT &&
    providerCallCount === 1;
  if (!shouldPersist) {
    return {
      artifact_persisted: false,
      artifact_file_exists: false,
      artifact_file_size_bytes: 0,
      artifact_relative_path: "",
      outputs_images_length: 0,
      result_references_real_artifact: false,
      adapter_result_references_real_artifact: false,
      result_path: "",
      adapter_result_path: "",
      block_reason: "run_result_not_successful",
    };
  }

  const images = await listImageFiles(prepared.runtime_root);
  if (images.length !== OUTPUT_COUNT_LIMIT) {
    return {
      artifact_persisted: false,
      artifact_file_exists: false,
      artifact_file_size_bytes: 0,
      artifact_relative_path: "",
      outputs_images_length: 0,
      result_references_real_artifact: false,
      adapter_result_references_real_artifact: false,
      result_path: "",
      adapter_result_path: "",
      block_reason: images.length === 0 ? "real_provider_image_missing" : "unexpected_real_provider_image_count",
    };
  }

  const sourceImage = images[0];
  const ext = path.extname(sourceImage.path).toLowerCase() || ".png";
  const runId = options.artifactRunId || safeTimestamp(runResult.result?.completed_at || options.finishedAt || nowIso());
  const artifactRoot = path.resolve(options.persistRoot || PROJECT_ARTIFACT_ROOT);
  const generatedDir = path.join(artifactRoot, runTask.task_id, runId, "generated");
  const resultDir = path.join(artifactRoot, runTask.task_id, runId);
  const filename = `image-001${ext}`;
  const destination = path.join(generatedDir, filename);
  await fsp.mkdir(generatedDir, { recursive: true });
  await fsp.copyFile(sourceImage.path, destination);
  const stat = await fsp.stat(destination);
  const relativePath = relativeToProject(destination);
  const artifact = {
    filename,
    path: relativePath,
    relative_path: relativePath,
    source: "real_provider",
    is_placeholder: false,
    persisted: true,
    file_size_bytes: stat.size,
  };
  const completedAt = runResult.result?.completed_at || options.finishedAt || nowIso();
  const result = buildPhase21AArtifactResult(runTask, runResult, artifact, completedAt);
  const adapterResult = buildPhase21AArtifactAdapterResult(runTask, runResult, artifact, completedAt);
  const resultPath = path.join(resultDir, "result.json");
  const adapterResultPath = path.join(resultDir, "adapter_result.json");
  await writeJson(resultPath, result);
  await writeJson(adapterResultPath, adapterResult);
  assertNoSensitiveText("phase21a_artifact_result", result);
  assertNoSensitiveText("phase21a_artifact_adapter_result", adapterResult);
  return {
    artifact_persisted: true,
    artifact_file_exists: true,
    artifact_file_size_bytes: stat.size,
    artifact_relative_path: relativePath,
    outputs_images_length: result.outputs.images.length,
    result_references_real_artifact: result.outputs.images[0]?.relative_path === relativePath &&
      result.outputs.images[0]?.is_placeholder === false &&
      result.outputs.images[0]?.persisted === true,
    adapter_result_references_real_artifact: adapterResult.outputs.images[0]?.relative_path === relativePath &&
      adapterResult.outputs.images[0]?.is_placeholder === false &&
      adapterResult.outputs.images[0]?.persisted === true,
    result_path: relativeToProject(resultPath),
    adapter_result_path: relativeToProject(adapterResultPath),
    artifact,
    result,
    adapter_result: adapterResult,
    block_reason: "",
  };
}

async function prepareTempTask(task, options = {}) {
  const root = options.workRoot
    ? path.resolve(options.workRoot)
    : await fsp.mkdtemp(path.join(os.tmpdir(), "phase21a-"));
  const taskFile = path.join(root, "task.json");
  await writeJson(taskFile, task);
  return {
    root,
    task_file: taskFile,
    runtime_root: path.join(root, "runtime"),
    safe_run_root: path.join(root, "safe"),
  };
}

function buildBlockedRunSummary(flow, reason) {
  const summary = {
    phase: PHASE,
    input_source: "phase_21a_feishu_message",
    source_channel: "feishu",
    task_id: flow.apply_preview.task_id,
    draft_created: flow.draft_created === true,
    apply_preview_created: flow.apply_preview_created === true,
    waiting_review_status: flow.waiting_summary.review_status,
    waiting_safe_to_execute: false,
    waiting_provider_called: false,
    waiting_real_run_called: false,
    waiting_image_generated: false,
    approved_review_status: null,
    approved_safe_to_execute: false,
    provider_called: false,
    provider_call_count: 0,
    provider_called_once: false,
    real_run_called: false,
    real_run_called_once: false,
    generated_images_count: 0,
    outputs_images_length: 0,
    output_count: OUTPUT_COUNT_LIMIT,
    generated_images_count_valid: true,
    task_status: "blocked",
    artifact_status: "blocked",
    feishu_callback_sent: false,
    frontend_modified: false,
    block_reason: reason,
    result: "BLOCKED",
  };
  assertNoSensitiveText("phase21a_blocked_summary", summary);
  return summary;
}

function summarizeExecutedRun(flow, confirmation, runTask, runResult, artifactSummary = {}) {
  const adapterImages = Array.isArray(runResult.adapter_result?.safe_outputs?.images)
    ? runResult.adapter_result.safe_outputs.images
    : [];
  const providerCallCount = Number(runResult.provider_call_count || 0);
  const generatedCount = Number(runResult.generated_image_count || 0);
  const executed = runResult.mode === "executed";
  const success = runResult.ok === true &&
    runResult.final_status === "success" &&
    providerCallCount === 1 &&
    generatedCount === OUTPUT_COUNT_LIMIT &&
    artifactSummary.artifact_persisted === true &&
    artifactSummary.result_references_real_artifact === true &&
    artifactSummary.adapter_result_references_real_artifact === true &&
    artifactSummary.outputs_images_length === OUTPUT_COUNT_LIMIT;
  const safeFail = executed &&
    providerCallCount === 1 &&
    runResult.final_status === "failed" &&
    generatedCount === 0;
  const summary = {
    phase: PHASE,
    input_source: "phase_21a_feishu_message",
    source_channel: "feishu",
    source_detail: runTask.source_detail,
    task_id: runTask.task_id,
    original_message_summary: runTask.original_message_summary,
    scenario_type: runTask.scenario_type,
    draft_created: flow.draft_created === true,
    apply_preview_created: flow.apply_preview_created === true,
    waiting_review_status: flow.waiting_summary.review_status,
    waiting_safe_to_execute: false,
    waiting_auto_execute_blocked: true,
    waiting_provider_called: false,
    waiting_real_run_called: false,
    waiting_image_generated: false,
    manual_gate_decision: confirmation.manual_gate_decision,
    approved_review_status: confirmation.execution_handoff.review_status,
    approved_safe_to_execute: confirmation.execution_handoff.safe_to_execute === true,
    provider_called: runResult.provider_called === true,
    provider_call_count: providerCallCount,
    provider_called_once: providerCallCount === 1,
    real_run_called: executed,
    real_run_called_once: executed && providerCallCount === 1,
    image_generated: generatedCount === OUTPUT_COUNT_LIMIT,
    generated_images_count: generatedCount,
    outputs_images_length: artifactSummary.outputs_images_length || adapterImages.length,
    output_count: runResult.output_count,
    output_count_limit: OUTPUT_COUNT_LIMIT,
    generated_images_count_valid: generatedCount <= OUTPUT_COUNT_LIMIT &&
      (artifactSummary.outputs_images_length || adapterImages.length) <= OUTPUT_COUNT_LIMIT,
    real_provider_image_generated: generatedCount === OUTPUT_COUNT_LIMIT,
    artifact_persisted: artifactSummary.artifact_persisted === true,
    artifact_file_exists: artifactSummary.artifact_file_exists === true,
    artifact_file_size_bytes: artifactSummary.artifact_file_size_bytes || 0,
    artifact_relative_path: artifactSummary.artifact_relative_path || "",
    result_references_real_artifact: artifactSummary.result_references_real_artifact === true,
    adapter_result_references_real_artifact: artifactSummary.adapter_result_references_real_artifact === true,
    phase21a_result_path: artifactSummary.result_path || "",
    phase21a_adapter_result_path: artifactSummary.adapter_result_path || "",
    task_status: runResult.final_status || "unknown",
    artifact_status: runResult.final_status === "success" && artifactSummary.artifact_persisted === true ? "ready" : "failed",
    adapter_result_status: runResult.adapter_result?.status || "unknown",
    feishu_callback_sent: false,
    frontend_modified: false,
    image_uploaded: false,
    rich_card_sent: false,
    retry_attempted: false,
    batch: false,
    video: false,
    fallback_provider: false,
    error_summary: runResult.failure_summary || artifactSummary.block_reason || "",
    result: success ? "PASS" : safeFail ? "SAFE_FAIL" : "FAIL",
  };
  assertNoSensitiveText("phase21a_executed_summary", summary);
  return summary;
}

async function runPhase21A(options = {}) {
  const flow = buildPhase21AFlow(options);
  if (options.approve !== true || options.manualConfirm !== true) {
    return buildBlockedRunSummary(flow, "explicit_manual_approval_required");
  }
  if (options.realRun !== true) {
    return buildBlockedRunSummary(flow, "explicit_real_run_switch_required");
  }
  if (options.realProvider === true && !realProviderConfirmed()) {
    return buildBlockedRunSummary(flow, "phase21a_real_run_env_confirm_missing");
  }

  const confirmation = buildApprovedConfirmation(flow.apply_preview, options);
  const runTask = buildApprovedRealRunTask(flow.apply_preview, confirmation.execution_handoff, options);
  const prepared = await prepareTempTask(runTask, options);
  const runResult = await performPhase19A2RealRun(prepared.task_file, {
    approve: true,
    realRun: true,
    confirmRealRun: true,
    maxOutputs: PHASE_TEST_MAX_OUTPUTS,
    provider: options.provider || DEFAULT_PROVIDER,
    providerRunner: options.providerRunner,
    runtimeRoot: prepared.runtime_root,
    safeRunRoot: prepared.safe_run_root,
    now: options.now,
    finishedAt: options.finishedAt,
  });
  const artifactSummary = await persistRealProviderArtifact(runTask, runResult, prepared, options);
  return summarizeExecutedRun(flow, confirmation, runTask, runResult, artifactSummary);
}

function buildImpactChecklist() {
  return {
    task_schema: "Adds a Phase 21A local handoff task shape for existing Phase 19A2 real-run input; existing task schemas are not renamed or migrated.",
    workflow_engine: "Not modified; Phase 21A calls the existing Phase 19A2 real-run helper.",
    provider_registry: "Not modified.",
    provider_adapter: "Not modified; invoked only during explicit approved real-run smoke.",
    dry_run_path: "Not modified; waiting_approval remains blocked before any execution handoff.",
    real_run_path: "Reused through Phase 19A2 with explicit approve/manual-confirm/real-run controls and output_count=1.",
    apply_preview: "Reused from Phase 20E-3C; preview still does not execute.",
    manual_gate: "Reused from Phase 20E-3D; approved is explicit and waiting_approval is not auto-promoted.",
    result_artifacts: "Phase 21A persists the single real provider image and result.json under output/phase21a_feishu_real_runs.",
    adapter_result: "Phase 21A now writes a project-local adapter_result reference to the persisted real image artifact.",
    execution_plan: "Generated only inside the existing single-image bridge during explicit real-run smoke.",
    frontend_api_contract: "Not modified.",
    frontend_state_ui_flow: "Not modified.",
    feishu_notification: "Not sent and sender code is not modified.",
    file_output_structure: "Adds Phase 21A bridge/check/test files only.",
    logs_error_reporting: "Phase 21A prints safe summaries without keys, raw payloads, headers, or absolute paths.",
    data_compatibility_migration: "No migration required; the bridge creates a compatible temporary Phase 19A2 task object.",
    existing_sample_tasks: "Not modified.",
    tests_smoke_checks: "Adds mock guard tests plus a smoke entry that can run one explicit real provider call.",
  };
}

module.exports = {
  DEFAULT_FEISHU_MESSAGE,
  DEFAULT_PROVIDER,
  FALLBACK_PROVIDER_PROMPT,
  OUTPUT_COUNT_LIMIT,
  PHASE,
  PROJECT_ARTIFACT_ROOT,
  REAL_PROVIDER_CONFIRM_ENV,
  REAL_RUN_CONFIRM_ENV,
  assertNoSensitiveText,
  buildApprovedConfirmation,
  buildApprovedRealRunTask,
  buildFeishuInboundPayload,
  buildImpactChecklist,
  buildPhase21AFlow,
  buildWaitingApprovalSummary,
  persistRealProviderArtifact,
  providerPromptFromPreview,
  runPhase21A,
  validateApprovedRealRunTask,
  validateWaitingApprovalSummary,
};
