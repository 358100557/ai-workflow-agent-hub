"use strict";

const { execFile } = require("child_process");
const path = require("path");

const {
  assertNoSensitiveText: assertNoPhase21ASensitiveText,
} = require("./phase_21a_feishu_approved_single_image_real_run_bridge");

const ROOT = path.resolve(__dirname, "..");
const PHASE = "21B";
const REAL_CALLBACK_CONFIRM_ENV = "PHASE_21B_REAL_FEISHU_CALLBACK_CONFIRM";
const OUTPUT_COUNT_LIMIT = 1;

const SENSITIVE_MARKERS = [
  "api_key",
  "apikey",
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

function isObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function normalizeText(value) {
  return String(value || "").replace(/\r/g, " ").replace(/\n/g, " ").replace(/\s+/g, " ").trim();
}

function safeTaskId(value) {
  const text = normalizeText(value).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
  return text || "phase21b_feishu_task";
}

function redactSensitiveText(value, limit = 140) {
  let text = normalizeText(value);
  text = text.replace(/\b(bearer)\s+[A-Za-z0-9._~+/=-]+/gi, "[redacted]");
  text = text.replace(
    /\b(token|secret|authorization|app_secret|tenant_access_token|chat_id|open_id|union_id|user_id|receive_id|encrypt_key|api_key|apikey)\s*[:=]\s*[^,\s;]+/gi,
    "[redacted]"
  );
  text = text.replace(/[a-zA-Z]:[\\/][^\s"'<>]+/g, "[local_path]");
  text = text.replace(/\/(?:Users|home|tmp|var)\/[^\s"'<>]+/gi, "[local_path]");
  for (const marker of SENSITIVE_MARKERS) {
    const escaped = marker.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp(escaped, "gi"), "[redacted]");
  }
  if (text.length > limit) return `${text.slice(0, limit)}...`;
  return text;
}

function assertNoSensitiveText(label, value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const lowered = String(text || "").toLowerCase();
  for (const marker of SENSITIVE_MARKERS) {
    if (lowered.includes(marker.toLowerCase())) {
      throw new Error(`${label} leaked sensitive marker: ${marker}`);
    }
  }
  if (/(^|[^a-zA-Z])[a-zA-Z]:[\\/]/.test(String(text || ""))) {
    throw new Error(`${label} leaked local absolute path`);
  }
  const phase21ACompatibleValue = typeof value === "string"
    ? String(value).replace(/https?:\/\//gi, "http_url__")
    : JSON.parse(JSON.stringify(value || {}, (_key, nestedValue) => (
      typeof nestedValue === "string" ? nestedValue.replace(/https?:\/\//gi, "http_url__") : nestedValue
    )));
  assertNoPhase21ASensitiveText(label, phase21ACompatibleValue);
}

function generatedImagesCountOf(result) {
  const adapterImages = result && Array.isArray(result.outputs?.images) ? result.outputs.images : [];
  const value = result?.generated_images_count ?? result?.generated_image_count ?? result?.outputs_images_length ?? adapterImages.length ?? 0;
  const count = Number(value);
  return Number.isFinite(count) ? Math.max(0, count) : 0;
}

function outputsImagesLengthOf(result) {
  if (Array.isArray(result?.outputs?.images)) return result.outputs.images.length;
  const value = result?.outputs_images_length ?? result?.generated_images_count ?? result?.generated_image_count ?? 0;
  const count = Number(value);
  return Number.isFinite(count) ? Math.max(0, count) : 0;
}

function callbackAlreadySent(result, state = {}) {
  if (result?.feishu_callback_sent === true) return true;
  if (String(result?.callback_status || "").toLowerCase() === "sent") return true;
  const taskId = safeTaskId(result?.task_id);
  if (state.sentTaskIds instanceof Set && state.sentTaskIds.has(taskId)) return true;
  if (Array.isArray(state.sentTaskIds) && state.sentTaskIds.includes(taskId)) return true;
  return false;
}

function markCallbackSent(result, state = {}) {
  const taskId = safeTaskId(result?.task_id);
  if (state.sentTaskIds instanceof Set) {
    state.sentTaskIds.add(taskId);
  } else if (Array.isArray(state.sentTaskIds)) {
    if (!state.sentTaskIds.includes(taskId)) state.sentTaskIds.push(taskId);
  }
}

function buildCallbackEligibility(result, state = {}) {
  if (!isObject(result)) {
    return { allowed: false, callback_type: "blocked", block_reason: "result_required" };
  }
  const sourceChannel = normalizeText(result.source_channel || result.sourceChannel).toLowerCase();
  const reviewStatus = normalizeText(result.review_status || result.approved_review_status).toLowerCase();
  const taskStatus = normalizeText(result.task_status || result.final_status || result.status).toLowerCase();
  const artifactStatus = normalizeText(result.artifact_status || result.adapter_result_status).toLowerCase();
  const generatedImagesCount = generatedImagesCountOf(result);
  const outputsImagesLength = outputsImagesLengthOf(result);
  const waitingApproval = reviewStatus === "waiting_approval" || reviewStatus === "review_required";

  if (callbackAlreadySent(result, state)) {
    return { allowed: false, callback_type: "blocked", block_reason: "duplicate_callback_blocked" };
  }
  if (sourceChannel !== "feishu") {
    return { allowed: false, callback_type: "blocked", block_reason: "source_channel_not_feishu" };
  }
  if (waitingApproval || result.safe_to_execute === false) {
    return { allowed: false, callback_type: "blocked", block_reason: "waiting_approval_callback_blocked" };
  }
  if (reviewStatus !== "approved") {
    return { allowed: false, callback_type: "blocked", block_reason: "review_status_not_approved" };
  }
  if (taskStatus === "success" && artifactStatus === "ready" && result.image_generated === true &&
      generatedImagesCount === OUTPUT_COUNT_LIMIT && outputsImagesLength === OUTPUT_COUNT_LIMIT) {
    return { allowed: true, callback_type: "result_success", block_reason: "" };
  }
  if ((taskStatus === "failed" || artifactStatus === "failed") && normalizeText(result.error_summary || result.failure_summary)) {
    return { allowed: true, callback_type: "result_failed", block_reason: "" };
  }
  return { allowed: false, callback_type: "blocked", block_reason: "result_not_callback_ready" };
}

function safeResultSummary(result) {
  return redactSensitiveText(result?.original_message_summary || result?.user_intent_summary || result?.summary || "Feishu image task", 120);
}

function safeFailureSummary(result) {
  return redactSensitiveText(result?.error_summary || result?.failure_summary || "unknown_failure", 80) || "unknown_failure";
}

function safeResultLinkOf(result) {
  const link = result?.result_link;
  if (!isObject(link)) return null;
  if (link.result_link_available !== true || link.result_link_safe !== true) return null;
  const url = normalizeText(link.result_url);
  if (!url) return null;
  assertNoSensitiveText("phase21b_result_link_url", url);
  return {
    result_url: url,
    result_link_scope: normalizeText(link.result_link_scope || "public"),
    feishu_mobile_access_may_fail: link.feishu_mobile_access_may_fail === true,
  };
}

function buildFeishuResultCallbackMessage(result, callbackType) {
  const summary = safeResultSummary(result);
  const taskId = safeTaskId(result?.task_id);
  let message;
  if (callbackType === "result_success") {
    const safeResultLink = safeResultLinkOf(result);
    const successLines = [
      "\u3010Hermes \u4efb\u52a1\u5b8c\u6210\u3011",
      "\u72b6\u6001\uff1a\u6210\u529f",
      "\u6765\u6e90\uff1a\u98de\u4e66\u4efb\u52a1",
      `Task ID\uff1a${taskId}`,
      "\u8f93\u51fa\uff1a1 \u5f20\u56fe\u7247",
      `\u6458\u8981\uff1a${summary}`,
    ];
    if (safeResultLink) {
      successLines.push(`\u67e5\u770b\u7ed3\u679c\uff1a${safeResultLink.result_url}`);
      if (safeResultLink.result_link_scope === "local_preview" || safeResultLink.feishu_mobile_access_may_fail === true) {
        successLines.push("\u8bf4\u660e\uff1a\u8be5\u94fe\u63a5\u4e3a\u672c\u5730\u9884\u89c8\u94fe\u63a5\uff0c\u624b\u673a\u7aef\u53ef\u80fd\u65e0\u6cd5\u6253\u5f00\u3002");
      }
    } else {
      successLines.push("\u8bf4\u660e\uff1a\u7ed3\u679c\u5df2\u751f\u6210\uff0c\u8bf7\u5728 Hermes \u8f93\u51fa\u76ee\u5f55\u67e5\u770b\u3002");
    }
    message = [
      ...successLines,
    ].join("\n");
  } else if (callbackType === "result_failed") {
    message = [
      "\u3010Hermes \u4efb\u52a1\u5931\u8d25\u3011",
      "\u72b6\u6001\uff1a\u5931\u8d25",
      "\u6765\u6e90\uff1a\u98de\u4e66\u4efb\u52a1",
      `Task ID\uff1a${taskId}`,
      `\u6458\u8981\uff1a${summary}`,
      `\u9519\u8bef\uff1a${safeFailureSummary(result)}`,
      "\u8bf4\u660e\uff1a\u4efb\u52a1\u672a\u5b8c\u6210\uff0c\u8bf7\u67e5\u770b Hermes result \u8bb0\u5f55\u3002",
    ].join("\n");
  } else {
    throw new Error("unsupported_callback_type");
  }
  assertNoSensitiveText("phase21b_callback_message", message);
  return message;
}

function sanitizeFeishuApiResult(value) {
  if (!isObject(value)) return { raw_result_type: typeof value };
  const data = isObject(value.data) ? value.data : {};
  return {
    code: Number(value.code ?? -1),
    msg: normalizeText(value.msg || value.message || ""),
    message_id: normalizeText(data.message_id || ""),
    msg_type: normalizeText(data.msg_type || ""),
    create_time: normalizeText(data.create_time || ""),
  };
}

function sendFeishuTextWithPython(text) {
  return new Promise((resolve) => {
    const encoded = Buffer.from(text, "utf8").toString("base64");
    const code = [
      "import base64, json, sys",
      "sys.path.insert(0, sys.argv[2])",
      "from hermes.notify.feishu_sender import send_feishu_text",
      "text = base64.b64decode(sys.argv[1]).decode('utf-8')",
      "result = send_feishu_text(text=text)",
      "print(json.dumps(result, ensure_ascii=False))",
    ].join("; ");
    execFile("python", ["-c", code, encoded, ROOT], {
      cwd: ROOT,
      encoding: "utf8",
      windowsHide: true,
      timeout: 60000,
      maxBuffer: 1024 * 1024,
    }, (error, stdout, stderr) => {
      if (error) {
        resolve({
          ok: false,
          api_result: {
            error_type: error.name || "FeishuSendError",
            message: "feishu_callback_failed",
            stderr: stderr ? "stderr_redacted" : "",
          },
        });
        return;
      }
      try {
        resolve({ ok: true, api_result: JSON.parse(stdout || "{}") });
      } catch (_parseError) {
        resolve({ ok: false, api_result: { message: "invalid_feishu_response" } });
      }
    });
  });
}

async function defaultMockSender(_text) {
  return {
    ok: true,
    api_result: {
      code: 0,
      msg: "mock_sent",
      data: {
        message_id: "phase21b_mock_message",
        msg_type: "text",
        create_time: "mock_time",
      },
    },
  };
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
    auto_execute_blocked: result?.auto_execute_blocked === true || result?.waiting_auto_execute_blocked === true,
    image_generated: result?.image_generated === true,
    generated_images_count: generatedImagesCountOf(result || {}),
    provider_called: result?.provider_called === true,
    real_run_called: result?.real_run_called === true,
    provider_called_by_callback: false,
    real_run_called_by_callback: false,
    image_uploaded: false,
    rich_card_sent: false,
    feishu_callback_sent: result?.feishu_callback_sent === true,
    callback_status: eligibility.block_reason === "duplicate_callback_blocked" ? "skipped" : "blocked",
    callback_type: "blocked",
    callback_sent_once: eligibility.block_reason === "duplicate_callback_blocked",
    callback_blocked: true,
    block_reason: eligibility.block_reason,
    frontend_modified: false,
    result: "BLOCKED",
    real_feishu_callback_requested: options.realFeishuCallback === true,
  };
  assertNoSensitiveText("phase21b_blocked_summary", summary);
  return summary;
}

async function runFeishuResultCallbackLite(result, options = {}) {
  const callbackState = options.callbackState || {};
  const eligibility = buildCallbackEligibility(result, callbackState);
  if (!eligibility.allowed) return blockedSummary(result, eligibility, options);

  if (options.realFeishuCallback === true && String(process.env[REAL_CALLBACK_CONFIRM_ENV] || "").toLowerCase() !== "true") {
    return blockedSummary(result, {
      allowed: false,
      callback_type: "blocked",
      block_reason: "real_callback_confirm_missing",
    }, options);
  }

  const callbackMessage = buildFeishuResultCallbackMessage(result, eligibility.callback_type);
  const sender = options.realFeishuCallback === true
    ? sendFeishuTextWithPython
    : (options.sender || defaultMockSender);
  const sendResult = await sender(callbackMessage, result, options);
  const sent = sendResult && sendResult.ok === true;
  const safeApiResult = sanitizeFeishuApiResult(sendResult && sendResult.api_result ? sendResult.api_result : {});
  assertNoSensitiveText("phase21b_api_result", safeApiResult);

  if (sent) markCallbackSent(result, callbackState);

  const summary = {
    phase: PHASE,
    task_id: safeTaskId(result.task_id),
    source_channel: "feishu",
    review_status: normalizeText(result.review_status || result.approved_review_status),
    task_status: normalizeText(result.task_status || result.final_status || result.status),
    artifact_status: normalizeText(result.artifact_status || result.adapter_result_status),
    image_generated: result.image_generated === true,
    generated_images_count: generatedImagesCountOf(result),
    outputs_images_length: outputsImagesLengthOf(result),
    feishu_callback_sent: sent,
    callback_status: sent ? "sent" : "failed",
    callback_type: eligibility.callback_type,
    callback_sent_once: sent && callbackAlreadySent({ ...result, feishu_callback_sent: false }, callbackState),
    callback_blocked: false,
    callback_message_generated: true,
    callback_message_preview: callbackMessage,
    feishu_api_result: safeApiResult,
    provider_called: result.provider_called === true,
    real_run_called: result.real_run_called === true,
    provider_called_by_callback: false,
    real_run_called_by_callback: false,
    image_uploaded: false,
    rich_card_sent: false,
    frontend_modified: false,
    updated_result: {
      task_id: safeTaskId(result.task_id),
      feishu_callback_sent: sent,
      callback_status: sent ? "sent" : "failed",
      callback_type: eligibility.callback_type,
    },
    result: sent ? "PASS" : "SAFE_FAIL",
  };
  assertNoSensitiveText("phase21b_callback_summary", {
    ...summary,
    callback_message_preview: callbackMessage,
  });
  return summary;
}

function buildPhase21ASuccessResultFixture(overrides = {}) {
  return {
    phase: "21A",
    task_id: "phase21a_feishu_result_success",
    source_channel: "feishu",
    source_detail: "feishu_inbound",
    original_message_summary: "\u865a\u6784\u65b0\u80fd\u6e90\u9ad8\u7ea7\u6c7d\u8f66\u5e7f\u544a\u56fe\uff0c16:9\uff0c\u79d1\u6280\u611f\uff0c\u9ad8\u7ea7\u5546\u4e1a\u6444\u5f71\u98ce\u683c",
    review_status: "approved",
    safe_to_execute: true,
    task_status: "success",
    artifact_status: "ready",
    image_generated: true,
    generated_images_count: 1,
    outputs_images_length: 1,
    output_count: 1,
    provider_called: true,
    real_run_called: true,
    auto_execute_blocked: true,
    feishu_callback_sent: false,
    frontend_modified: false,
    ...overrides,
  };
}

function buildPhase21AFailedResultFixture(overrides = {}) {
  return {
    ...buildPhase21ASuccessResultFixture(),
    task_id: "phase21a_feishu_result_failed",
    task_status: "failed",
    artifact_status: "failed",
    image_generated: false,
    generated_images_count: 0,
    outputs_images_length: 0,
    error_summary: "provider_error",
    feishu_callback_sent: false,
    ...overrides,
  };
}

function buildWaitingApprovalResultFixture(overrides = {}) {
  return {
    phase: "21A",
    task_id: "phase21a_feishu_waiting_callback_blocked",
    source_channel: "feishu",
    review_status: "waiting_approval",
    safe_to_execute: false,
    auto_execute_blocked: true,
    task_status: "waiting_approval",
    artifact_status: "not_started",
    image_generated: false,
    generated_images_count: 0,
    outputs_images_length: 0,
    provider_called: false,
    real_run_called: false,
    feishu_callback_sent: false,
    frontend_modified: false,
    ...overrides,
  };
}

function buildImpactChecklist() {
  return {
    task_schema: "Adds a Phase 21B callback result summary shape; existing task schemas are not renamed or migrated.",
    workflow_engine: "Not modified; callback consumes a completed approved result summary only.",
    provider_registry: "Not touched.",
    provider_adapter: "Not touched and not called by callback checks.",
    dry_run_path: "Not modified; waiting_approval callback is explicitly blocked.",
    real_run_path: "Not modified and not triggered by callback checks.",
    apply_preview: "Not modified; Phase 21B starts after approved execution result exists.",
    manual_gate: "Not modified; review_status=approved is required before callback.",
    result_artifacts: "No runtime result artifact is written by the callback bridge.",
    adapter_result: "Read as summary fields only; not generated or modified.",
    execution_plan: "Not generated.",
    frontend_api_contract: "Not modified.",
    frontend_state_ui_flow: "Not modified.",
    feishu_notification: "Adds a text-only result callback wrapper around the existing Feishu sender.",
    file_output_structure: "Adds Phase 21B bridge/check/test files only.",
    logs_error_reporting: "Prints safe summaries only; no raw headers, credentials, provider raw response, or absolute paths.",
    data_compatibility_migration: "No migration required; callback state is a lightweight result flag/idempotency check.",
    existing_sample_tasks: "Not modified.",
    tests_smoke_checks: "Adds mock callback tests and a real callback smoke entry guarded by explicit env confirmation.",
  };
}

module.exports = {
  OUTPUT_COUNT_LIMIT,
  PHASE,
  REAL_CALLBACK_CONFIRM_ENV,
  assertNoSensitiveText,
  buildCallbackEligibility,
  buildFeishuResultCallbackMessage,
  buildImpactChecklist,
  buildPhase21AFailedResultFixture,
  buildPhase21ASuccessResultFixture,
  buildWaitingApprovalResultFixture,
  redactSensitiveText,
  runFeishuResultCallbackLite,
  sanitizeFeishuApiResult,
};
