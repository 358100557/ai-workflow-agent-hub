"use strict";

const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");

const {
  assertNoSensitiveText,
  buildPhase21ASuccessResultFixture,
  buildWaitingApprovalResultFixture,
  redactSensitiveText,
} = require("./phase_21b_feishu_result_callback_lite");

const {
  latestPhase21AResultRecord,
} = require("./phase_21d1_result_link_callback_lite");

const ROOT = path.resolve(__dirname, "..");
const PHASE = "21D-2";
const REAL_IMAGE_CALLBACK_CONFIRM_ENV = "PHASE_21D2_REAL_FEISHU_IMAGE_CALLBACK_CONFIRM";
const ALLOWED_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const OUTPUT_COUNT_LIMIT = 1;

function isObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function normalizeText(value) {
  return String(value || "").replace(/\r/g, " ").replace(/\n/g, " ").replace(/\s+/g, " ").trim();
}

function normalizePathText(value) {
  return String(value || "").replace(/\\/g, "/").trim();
}

function safeTaskId(value) {
  const text = normalizeText(value).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
  return text || "phase21d2_feishu_image_callback";
}

function generatedImagesCountOf(result) {
  const images = Array.isArray(result?.outputs?.images) ? result.outputs.images : [];
  const value = result?.generated_images_count ?? result?.generated_image_count ?? images.length ?? 0;
  const count = Number(value);
  return Number.isFinite(count) ? Math.max(0, count) : 0;
}

function outputsImagesOf(result) {
  return Array.isArray(result?.outputs?.images) ? result.outputs.images : [];
}

function callbackAlreadySent(result, state = {}) {
  if (result?.feishu_image_callback_sent === true) return true;
  if (result?.image_uploaded === true && String(result?.callback_type || "").toLowerCase() === "result_image") return true;
  if (String(result?.callback_status || "").toLowerCase() === "sent" &&
      String(result?.callback_type || "").toLowerCase() === "result_image") return true;
  const taskId = safeTaskId(result?.task_id);
  if (state.sentTaskIds instanceof Set && state.sentTaskIds.has(taskId)) return true;
  if (Array.isArray(state.sentTaskIds) && state.sentTaskIds.includes(taskId)) return true;
  return false;
}

function markCallbackSent(result, state = {}) {
  const taskId = safeTaskId(result?.task_id);
  if (state.sentTaskIds instanceof Set) {
    state.sentTaskIds.add(taskId);
  } else if (Array.isArray(state.sentTaskIds) && !state.sentTaskIds.includes(taskId)) {
    state.sentTaskIds.push(taskId);
  }
}

function firstImageRef(result) {
  const images = outputsImagesOf(result);
  if (images.length !== OUTPUT_COUNT_LIMIT) return { image: null, image_count: images.length };
  const image = images[0];
  if (typeof image === "string") return { image: { relative_path: image, path: image }, image_count: images.length };
  return { image: isObject(image) ? image : null, image_count: images.length };
}

function resolveArtifactPath(image) {
  const rawPath = normalizePathText(image?.relative_path || image?.artifact_relative_path || image?.path || "");
  if (!rawPath) return { ok: false, reason: "artifact_path_missing" };
  if (/^https?:\/\//i.test(rawPath) || rawPath.startsWith("file://")) {
    return { ok: false, reason: "artifact_path_not_local_project_file" };
  }
  const absolutePath = path.isAbsolute(rawPath) ? path.resolve(rawPath) : path.resolve(ROOT, rawPath);
  const relativePath = path.relative(ROOT, absolutePath).replace(/\\/g, "/");
  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    return { ok: false, reason: "artifact_path_outside_project" };
  }
  if (!(relativePath.startsWith("output/") || relativePath.startsWith("runtime/"))) {
    return { ok: false, reason: "artifact_path_not_output_or_runtime" };
  }
  if (/^(?:docs|fixtures|examples)\//i.test(relativePath)) {
    return { ok: false, reason: "artifact_path_from_disallowed_sample_area" };
  }
  if (relativePath.toLowerCase().includes("placeholder") || relativePath.toLowerCase().includes("safe_image")) {
    return { ok: false, reason: "artifact_path_looks_placeholder" };
  }
  const extension = path.extname(absolutePath).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(extension)) {
    return { ok: false, reason: "artifact_extension_not_allowed" };
  }
  if (!fs.existsSync(absolutePath)) {
    return { ok: false, reason: "artifact_file_missing", absolutePath, relativePath, extension };
  }
  const stat = fs.statSync(absolutePath);
  if (!stat.isFile() || stat.size <= 0) {
    return { ok: false, reason: "artifact_file_empty", absolutePath, relativePath, extension };
  }
  return {
    ok: true,
    absolutePath,
    relativePath,
    extension,
    fileSizeBytes: stat.size,
    filename: path.basename(absolutePath),
  };
}

function buildImageCallbackEligibility(result, state = {}) {
  if (!isObject(result)) {
    return { allowed: false, block_reason: "result_required", artifact: null };
  }
  if (callbackAlreadySent(result, state)) {
    return { allowed: false, block_reason: "duplicate_image_callback_blocked", artifact: null };
  }

  const sourceChannel = normalizeText(result.source_channel || result.sourceChannel).toLowerCase();
  const reviewStatus = normalizeText(result.review_status || result.approved_review_status).toLowerCase();
  const taskStatus = normalizeText(result.task_status || result.final_status || result.status).toLowerCase();
  const artifactStatus = normalizeText(result.artifact_status || result.adapter_result_status).toLowerCase();
  const generatedImagesCount = generatedImagesCountOf(result);
  const { image, image_count: outputsImagesLength } = firstImageRef(result);

  if (sourceChannel !== "feishu") return { allowed: false, block_reason: "source_channel_not_feishu", artifact: null };
  if (reviewStatus === "waiting_approval" || reviewStatus === "review_required" || result.safe_to_execute === false) {
    return { allowed: false, block_reason: "waiting_approval_image_callback_blocked", artifact: null };
  }
  if (reviewStatus !== "approved") return { allowed: false, block_reason: "review_status_not_approved", artifact: null };
  if (taskStatus !== "success" || artifactStatus !== "ready" || result.image_generated !== true) {
    return { allowed: false, block_reason: "result_not_success_ready", artifact: null };
  }
  if (generatedImagesCount !== OUTPUT_COUNT_LIMIT || outputsImagesLength !== OUTPUT_COUNT_LIMIT || !image) {
    return { allowed: false, block_reason: "image_count_not_one", artifact: null };
  }
  if (image.persisted !== true) return { allowed: false, block_reason: "artifact_not_persisted", artifact: null };
  if (normalizeText(image.source).toLowerCase() !== "real_provider") {
    return { allowed: false, block_reason: "artifact_source_not_real_provider", artifact: null };
  }
  if (image.is_placeholder === true) return { allowed: false, block_reason: "placeholder_image_blocked", artifact: null };

  const artifact = resolveArtifactPath(image);
  if (!artifact.ok) return { allowed: false, block_reason: artifact.reason, artifact };
  return { allowed: true, block_reason: "", artifact };
}

function sanitizeFeishuImageApiResult(value) {
  const upload = isObject(value?.upload) ? value.upload : {};
  const uploadData = isObject(upload.data) ? upload.data : {};
  const message = isObject(value?.message) ? value.message : {};
  const messageData = isObject(message.data) ? message.data : {};
  return {
    upload_code: Number(upload.code ?? -1),
    upload_msg: normalizeText(upload.msg || upload.message || ""),
    image_key_present: Boolean(uploadData.image_key),
    message_code: Number(message.code ?? -1),
    message_msg: normalizeText(message.msg || message.message || ""),
    message_id: normalizeText(messageData.message_id || ""),
    msg_type: normalizeText(messageData.msg_type || ""),
    create_time: normalizeText(messageData.create_time || ""),
  };
}

async function defaultMockImageSender(_artifact) {
  return {
    ok: true,
    api_result: {
      upload: {
        code: 0,
        msg: "mock_image_uploaded",
        data: { image_key: "phase21d2_mock_image_key" },
      },
      message: {
        code: 0,
        msg: "mock_image_sent",
        data: {
          message_id: "phase21d2_mock_image_message",
          msg_type: "image",
          create_time: "mock_time",
        },
      },
    },
  };
}

function sendFeishuImageWithPython(artifact) {
  return new Promise((resolve) => {
    const code = [
      "import json, sys",
      "sys.path.insert(0, sys.argv[2])",
      "from hermes.notify.feishu_sender import send_feishu_image_message",
      "result = send_feishu_image_message(image_path=sys.argv[1])",
      "print(json.dumps(result, ensure_ascii=False))",
    ].join("; ");
    execFile("python", ["-c", code, artifact.absolutePath, ROOT], {
      cwd: ROOT,
      encoding: "utf8",
      windowsHide: true,
      timeout: 90000,
      maxBuffer: 1024 * 1024,
    }, (error, stdout, stderr) => {
      if (error) {
        resolve({
          ok: false,
          api_result: {
            upload: { code: -1, msg: "feishu_image_callback_failed" },
            message: { code: -1, msg: stderr ? "stderr_redacted" : "feishu_image_callback_failed" },
          },
        });
        return;
      }
      try {
        resolve({ ok: true, api_result: JSON.parse(stdout || "{}") });
      } catch (_parseError) {
        resolve({ ok: false, api_result: { upload: { code: -1, msg: "invalid_feishu_response" } } });
      }
    });
  });
}

function blockedSummary(result, eligibility, options = {}) {
  const summary = {
    phase: PHASE,
    task_id: safeTaskId(result?.task_id),
    source_channel: normalizeText(result?.source_channel || result?.sourceChannel || ""),
    review_status: normalizeText(result?.review_status || result?.approved_review_status || ""),
    task_status: normalizeText(result?.task_status || result?.final_status || result?.status || ""),
    artifact_status: normalizeText(result?.artifact_status || result?.adapter_result_status || ""),
    safe_to_execute: result?.safe_to_execute === true,
    auto_execute_blocked: result?.auto_execute_blocked === true,
    image_generated: result?.image_generated === true,
    generated_images_count: generatedImagesCountOf(result || {}),
    artifact_file_exists: eligibility.artifact?.ok === true,
    artifact_file_size_bytes: eligibility.artifact?.ok === true ? eligibility.artifact.fileSizeBytes : 0,
    image_uploaded: false,
    image_upload_failed: false,
    feishu_image_callback_sent: false,
    feishu_callback_sent: false,
    callback_status: eligibility.block_reason === "duplicate_image_callback_blocked" ? "skipped" : "blocked",
    callback_type: "result_image",
    callback_sent_once: eligibility.block_reason === "duplicate_image_callback_blocked",
    callback_blocked: true,
    block_reason: eligibility.block_reason,
    fallback_text_callback_available: eligibility.block_reason !== "duplicate_image_callback_blocked",
    image_key_present: false,
    media_key_present: false,
    uploaded_image_count: 0,
    image_uploaded_count: 0,
    rich_card_sent: false,
    frontend_modified: false,
    provider_called_by_callback: false,
    real_run_called_by_callback: false,
    real_feishu_image_callback_requested: options.realFeishuImageCallback === true,
    result: "BLOCKED",
  };
  assertNoSensitiveText("phase21d2_blocked_summary", summary);
  return summary;
}

async function runFeishuInlineImageCallbackLite(result, options = {}) {
  const callbackState = options.callbackState || {};
  const eligibility = buildImageCallbackEligibility(result, callbackState);
  if (!eligibility.allowed) return blockedSummary(result, eligibility, options);

  if (options.realFeishuImageCallback === true && String(process.env[REAL_IMAGE_CALLBACK_CONFIRM_ENV] || "").toLowerCase() !== "true") {
    return blockedSummary(result, {
      allowed: false,
      block_reason: "real_image_callback_confirm_missing",
      artifact: eligibility.artifact,
    }, options);
  }

  const sender = options.realFeishuImageCallback === true ? sendFeishuImageWithPython : (options.sender || defaultMockImageSender);
  const sendResult = await sender(eligibility.artifact, result, options);
  const safeApiResult = sanitizeFeishuImageApiResult(sendResult && sendResult.api_result ? sendResult.api_result : {});
  assertNoSensitiveText("phase21d2_api_result", safeApiResult);
  const sent = sendResult && sendResult.ok === true &&
    safeApiResult.image_key_present === true &&
    safeApiResult.message_code === 0;
  if (sent) markCallbackSent(result, callbackState);

  const summary = {
    phase: PHASE,
    task_id: safeTaskId(result.task_id),
    source_channel: "feishu",
    review_status: normalizeText(result.review_status || result.approved_review_status),
    task_status: normalizeText(result.task_status || result.final_status || result.status),
    artifact_status: normalizeText(result.artifact_status || result.adapter_result_status),
    safe_to_execute: result.safe_to_execute === true,
    image_generated: result.image_generated === true,
    generated_images_count: generatedImagesCountOf(result),
    artifact_file_exists: true,
    artifact_file_size_bytes: eligibility.artifact.fileSizeBytes,
    artifact_relative_path: eligibility.artifact.relativePath,
    artifact_filename: eligibility.artifact.filename,
    artifact_source: "real_provider",
    is_placeholder: false,
    persisted: true,
    image_uploaded: sent,
    image_upload_failed: !sent,
    feishu_image_callback_sent: sent,
    feishu_callback_sent: sent,
    callback_status: sent ? "sent" : "failed",
    callback_type: "result_image",
    callback_sent_once: sent && callbackAlreadySent({ ...result, feishu_image_callback_sent: false }, callbackState),
    callback_blocked: false,
    image_key_present: safeApiResult.image_key_present === true,
    media_key_present: false,
    uploaded_image_count: sent ? 1 : 0,
    image_uploaded_count: sent ? 1 : 0,
    fallback_text_callback_available: !sent,
    error_summary: sent ? "" : redactSensitiveText(safeApiResult.upload_msg || safeApiResult.message_msg || "image_upload_failed", 80),
    feishu_api_result: safeApiResult,
    rich_card_sent: false,
    frontend_modified: false,
    provider_called_by_callback: false,
    real_run_called_by_callback: false,
    real_feishu_image_callback_requested: options.realFeishuImageCallback === true,
    updated_result: {
      task_id: safeTaskId(result.task_id),
      image_uploaded: sent,
      feishu_image_callback_sent: sent,
      feishu_callback_sent: sent,
      callback_status: sent ? "sent" : "failed",
      callback_type: "result_image",
    },
    result: sent ? "PASS" : "SAFE_FAIL",
  };
  assertNoSensitiveText("phase21d2_callback_summary", summary);
  return summary;
}

function resultWithImageArtifact(relativePath, overrides = {}) {
  return buildPhase21ASuccessResultFixture({
    task_id: "phase21d2_feishu_inline_image_success",
    source_channel: "feishu",
    review_status: "approved",
    safe_to_execute: true,
    task_status: "success",
    artifact_status: "ready",
    image_generated: true,
    generated_images_count: 1,
    outputs_images_length: 1,
    image_uploaded: false,
    feishu_image_callback_sent: false,
    outputs: {
      images: [
        {
          filename: path.basename(relativePath || "image-001.png"),
          relative_path: normalizePathText(relativePath),
          path: normalizePathText(relativePath),
          source: "real_provider",
          is_placeholder: false,
          persisted: true,
          file_size_bytes: 12,
        },
      ],
    },
    ...overrides,
  });
}

function resultWithPlaceholderArtifact(relativePath) {
  return resultWithImageArtifact(relativePath, {
    task_id: "phase21d2_placeholder_blocked",
    outputs: {
      images: [
        {
          filename: path.basename(relativePath || "phase19a2_safe_image_001.png"),
          relative_path: normalizePathText(relativePath),
          path: normalizePathText(relativePath),
          source: "real_provider",
          is_placeholder: true,
          persisted: true,
          file_size_bytes: 12,
        },
      ],
    },
  });
}

function buildImpactChecklist() {
  return {
    task_schema: "Adds Phase 21D-2 callback summary fields such as image_uploaded and feishu_image_callback_sent; existing task fields are not renamed.",
    result_adapter_result: "Reads outputs.images[0] artifact metadata only; does not rewrite result or adapter_result.",
    workflow_engine: "Not modified.",
    provider_adapter: "Not touched and not called.",
    dry_run_real_run_path: "Not triggered; consumes an already approved successful Phase 21A artifact.",
    apply_preview_manual_gate: "Not modified; waiting_approval image callback is blocked.",
    feishu_notification: "Adds a guarded textless image upload/send callback path through the existing Feishu sender module.",
    frontend: "Not modified.",
    logs_error_reporting: "Reports sanitized status and booleans only; no token, raw headers, or absolute path is printed.",
    tests_smoke_checks: "Adds Phase 21D-2 mock tests plus a real image callback smoke entry guarded by explicit env confirmation.",
  };
}

module.exports = {
  ALLOWED_EXTENSIONS,
  OUTPUT_COUNT_LIMIT,
  PHASE,
  REAL_IMAGE_CALLBACK_CONFIRM_ENV,
  buildImageCallbackEligibility,
  buildImpactChecklist,
  buildWaitingApprovalResultFixture,
  latestPhase21AResultRecord,
  resultWithImageArtifact,
  resultWithPlaceholderArtifact,
  runFeishuInlineImageCallbackLite,
};
