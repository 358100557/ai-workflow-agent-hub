"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const {
  DEFAULT_PROTOCOL_ROOT,
  loadScenarioRegistry,
  scenarioKey,
} = require("./phase_20a_task_protocol_scenario_extension_lite");

const ROOT = path.resolve(__dirname, "..");
const PHASE = "20E-3B";
const DEFAULT_FIXTURE_PATH = path.resolve(
  ROOT,
  "fixtures",
  "phase20e",
  "feishu_inbound_message_image_task.json"
);

const SAFE_REVIEW_STATUS = "waiting_approval";
const SAFE_EXECUTION_MODE = "pending_confirmation";
const DEFAULT_SCENARIO = {
  scenario_group: null,
  scenario_domain: "commerce_ad",
  scenario_family: "product_image",
  scenario_type: "single_product_ad_image",
};
const UNKNOWN_SCENARIO = {
  scenario_group: null,
  scenario_domain: "unknown",
  scenario_family: "unknown",
  scenario_type: "unknown",
};

const SENSITIVE_MARKERS = [
  "api_key",
  "app_secret",
  "authorization",
  "bearer",
  "chat_id",
  "encrypt_key",
  "feishu_encrypt_key",
  "feishu_verification_token",
  "open_id",
  "provider_request",
  "provider_response",
  "raw_request",
  "raw_response",
  "receive_id",
  "secret",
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

function readJsonFile(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
}

function isObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function normalizeText(value) {
  return String(value || "").replace(/\r/g, " ").replace(/\n/g, " ").replace(/\s+/g, " ").trim();
}

function redactSensitiveText(value, limit = 180) {
  let text = normalizeText(value);
  text = text.replace(/\b(bearer)\s+[A-Za-z0-9._~+/=-]+/gi, "[redacted]");
  text = text.replace(
    /\b(token|secret|authorization|app_secret|tenant_access_token|chat_id|open_id|union_id|user_id|receive_id|encrypt_key)\s*[:=]\s*[^,\s;]+/gi,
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
  if (/[a-zA-Z]:[\\/]/.test(String(text || ""))) {
    throw new Error(`${label} leaked a local absolute path`);
  }
}

function parseContentText(content) {
  if (isObject(content)) return normalizeText(content.text || content.content || "");

  const contentText = normalizeText(content);
  if (!contentText) return "";

  try {
    const parsed = JSON.parse(contentText);
    if (isObject(parsed)) return normalizeText(parsed.text || parsed.content || "");
  } catch (_error) {
    return contentText;
  }
  return contentText;
}

function extractMessage(payload) {
  const event = isObject(payload.event) ? payload.event : {};
  const message = isObject(event.message) ? event.message : isObject(payload.message) ? payload.message : {};
  const text = message.content !== undefined
    ? parseContentText(message.content)
    : normalizeText(message.text || message.text_without_at_bot || "");
  const header = isObject(payload.header) ? payload.header : {};
  return {
    text,
    event_type: normalizeText(header.event_type || payload.event_type || payload.type || "unknown"),
    message_type: normalizeText(message.message_type || message.msg_type || "unknown"),
    content_format: isObject(message.content) ? "object" : "text_or_json_string",
  };
}

function safeTaskId(value, originalMessage) {
  const explicit = normalizeText(value);
  if (/^[a-zA-Z0-9_-]+$/.test(explicit) && !SENSITIVE_MARKERS.some((marker) => explicit.toLowerCase().includes(marker))) {
    return explicit;
  }
  const digest = crypto.createHash("sha256").update(String(originalMessage || "")).digest("hex").slice(0, 12);
  return `phase20e3b_${digest}`;
}

function detectAspectRatio(text) {
  const match = String(text || "").match(/\b(\d{1,2})\s*:\s*(\d{1,2})\b/);
  return match ? `${match[1]}:${match[2]}` : "";
}

function stripTrigger(text) {
  return normalizeText(text)
    .replace(/^\/image\s*/i, "")
    .replace(/^生图[:：]\s*/, "")
    .replace(/^请\s*/, "")
    .replace(/^帮我\s*/, "")
    .trim();
}

function isImageIntent(text) {
  return /(生成|做|制作|画|出图|生图|图片|图像|广告图|海报|视觉|封面)/i.test(text);
}

function isCommerceAdIntent(text) {
  return /(广告|产品|商品|电商|商业|品牌|海报|车|新能源|科技感|投放|详情页)/i.test(text);
}

function summarizeUserIntent(originalMessage) {
  const cleaned = stripTrigger(originalMessage)
    .replace(/[，,]?\s*(先让我确认|让我确认|等我确认|待确认|不要直接执行|不要马上执行)[。.!！?？]*/g, "")
    .replace(/[。.!！?？]+$/g, "")
    .trim();
  const base = cleaned || "根据飞书消息创建图像生成任务";
  const clipped = base.length > 64 ? `${base.slice(0, 61)}...` : base;
  return `${clipped}，待人工确认。`;
}

function scenarioFromProtocolRegistry(candidate, protocolRoot = DEFAULT_PROTOCOL_ROOT) {
  const { registry } = loadScenarioRegistry(protocolRoot);
  const key = scenarioKey(candidate.scenario_domain, candidate.scenario_family, candidate.scenario_type);
  if (key && registry.has(key)) {
    const protocol = registry.get(key).protocol;
    return {
      scenario_group: protocol.scenario_group === undefined ? null : protocol.scenario_group,
      scenario_domain: protocol.scenario_domain,
      scenario_family: protocol.scenario_family,
      scenario_type: protocol.scenario_type,
    };
  }
  return { ...UNKNOWN_SCENARIO };
}

function inferScenario(originalMessage, options = {}) {
  const text = stripTrigger(originalMessage);
  if (isImageIntent(text) && isCommerceAdIntent(text)) {
    return scenarioFromProtocolRegistry(DEFAULT_SCENARIO, options.protocolRoot);
  }
  if (isImageIntent(text)) {
    return scenarioFromProtocolRegistry(DEFAULT_SCENARIO, options.protocolRoot);
  }
  return { ...UNKNOWN_SCENARIO };
}

function buildPayloadSummary(messageInfo, userIntentSummary, options = {}) {
  const summary = {
    input_source: normalizeText(options.inputSource || "fixture"),
    source_channel: "feishu",
    event_type: redactSensitiveText(messageInfo.event_type, 80) || "unknown",
    message_type: redactSensitiveText(messageInfo.message_type, 80) || "unknown",
    content_format: redactSensitiveText(messageInfo.content_format, 80) || "unknown",
    text_length: normalizeText(messageInfo.text).length,
    intent_summary: redactSensitiveText(userIntentSummary, 160),
    aspect_ratio: detectAspectRatio(messageInfo.text) || "not_specified",
    manual_confirmation_required: true,
    safe_to_execute: false,
    provider_called: false,
    real_run_called: false,
    feishu_callback_sent: false,
    raw_metadata_retained: false,
    sensitive_input_retained: false,
  };
  assertNoSensitiveText("payload_summary", summary);
  return summary;
}

function buildFeishuInboundTaskDraft(payload, options = {}) {
  if (!isObject(payload)) throw new Error("invalid_feishu_payload");

  const messageInfo = extractMessage(payload);
  const originalMessage = normalizeText(messageInfo.text);
  if (!originalMessage) throw new Error("empty_feishu_message_text");

  const userIntentSummary = summarizeUserIntent(originalMessage);
  const scenario = inferScenario(originalMessage, options);
  const draft = {
    draft_version: "phase20e3b_task_draft_v0",
    phase: PHASE,
    task_id: safeTaskId(options.taskId, originalMessage),
    source: "feishu_inbound",
    source_channel: "feishu",
    task_type: isImageIntent(originalMessage) ? "image_generation" : "manual_review",
    original_message: originalMessage,
    user_intent_summary: userIntentSummary,
    scenario_group: scenario.scenario_group,
    scenario_domain: scenario.scenario_domain,
    scenario_family: scenario.scenario_family,
    scenario_type: scenario.scenario_type,
    review_status: SAFE_REVIEW_STATUS,
    approval_status: "pending",
    execution_mode: SAFE_EXECUTION_MODE,
    run_mode: "dry_run",
    safe_to_execute: false,
    created_from: "phase_20e_3b_local_fixture",
    requires_approval: true,
    manual_gate: {
      required: true,
      status: "pending",
    },
    execution_controls: {
      dry_run: true,
      real_run: false,
      provider_call: false,
      mock_only: true,
    },
    payload_summary: buildPayloadSummary(messageInfo, userIntentSummary, options),
    safety: {
      auto_confirm: false,
      auto_execute: false,
      real_run_allowed: false,
      provider_call_allowed: false,
      image_generation_allowed: false,
      feishu_callback_allowed: false,
    },
    created_at: options.createdAt || nowIso(),
  };

  validateTaskDraft(draft);
  return draft;
}

function validateTaskDraft(draft) {
  if (draft.source !== "feishu_inbound") throw new Error("source_must_be_feishu_inbound");
  if (draft.source_channel !== "feishu") throw new Error("source_channel_must_be_feishu");
  if (!draft.original_message) throw new Error("original_message_required");
  if (!draft.user_intent_summary) throw new Error("user_intent_summary_required");
  if (!["waiting_approval", "review_required"].includes(draft.review_status)) {
    throw new Error("review_status_must_block_execution");
  }
  if (!["dry_run", "pending_confirmation", "mock"].includes(draft.execution_mode)) {
    throw new Error("execution_mode_must_be_safe");
  }
  if (draft.execution_mode === "real_run" || draft.run_mode === "real_run") {
    throw new Error("real_run_not_allowed");
  }
  if (draft.safe_to_execute !== false) throw new Error("safe_to_execute_must_be_false");
  if (draft.execution_controls?.provider_call !== false) throw new Error("provider_call_must_be_false");
  if (draft.execution_controls?.real_run !== false) throw new Error("real_run_must_be_false");
  if (draft.safety?.auto_confirm !== false || draft.safety?.auto_execute !== false) {
    throw new Error("auto_confirm_or_execute_not_allowed");
  }
  assertNoSensitiveText("payload_summary", draft.payload_summary);
  return true;
}

function loadFixtureDraft(filePath = DEFAULT_FIXTURE_PATH, options = {}) {
  const payload = readJsonFile(path.resolve(filePath));
  return buildFeishuInboundTaskDraft(payload, {
    inputSource: "fixture",
    ...options,
  });
}

module.exports = {
  DEFAULT_FIXTURE_PATH,
  DEFAULT_SCENARIO,
  PHASE,
  SAFE_EXECUTION_MODE,
  SAFE_REVIEW_STATUS,
  SENSITIVE_MARKERS,
  assertNoSensitiveText,
  buildFeishuInboundTaskDraft,
  buildPayloadSummary,
  detectAspectRatio,
  extractMessage,
  inferScenario,
  loadFixtureDraft,
  normalizeText,
  redactSensitiveText,
  summarizeUserIntent,
  validateTaskDraft,
};
