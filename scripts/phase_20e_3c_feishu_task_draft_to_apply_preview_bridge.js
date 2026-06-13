"use strict";

const fs = require("fs");
const path = require("path");

const {
  DEFAULT_FIXTURE_PATH,
  assertNoSensitiveText: assertNoDraftSensitiveText,
  buildFeishuInboundTaskDraft,
  detectAspectRatio,
  loadFixtureDraft,
  normalizeText,
  redactSensitiveText,
  validateTaskDraft,
} = require("./phase_20e_3b_feishu_inbound_task_draft_builder");

const ROOT = path.resolve(__dirname, "..");
const PHASE = "20E-3C";
const SAFE_ALLOWED_NEXT_ACTIONS = new Set(["confirm_preview", "manual_approval", "mock_confirm"]);
const SAFE_EXECUTION_MODES = new Set(["pending_confirmation", "dry_run", "mock"]);
const SAFE_REVIEW_STATUSES = new Set(["waiting_approval", "review_required"]);
const REQUIRED_BLOCKED_ACTIONS = ["real_run", "provider_call", "feishu_callback", "auto_execute"];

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

function readJsonFile(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
}

function safePreviewId(taskId) {
  const text = normalizeText(taskId).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
  const suffix = text.replace(/^phase20e3b_/, "") || "local_draft";
  return `phase20e3c_preview_${suffix}`;
}

function assertNoSensitiveSummary(label, value) {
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

function safeSummaryText(value, limit = 120) {
  return redactSensitiveText(value, limit);
}

function buildApplyPreviewSummary(draft) {
  const ratio = detectAspectRatio(draft.original_message);
  const ratioText = ratio ? `，画幅 ${ratio}` : "";
  const summary = safeSummaryText(draft.user_intent_summary || draft.original_message, 96);
  return `请确认这条来自飞书的图像生成任务：${summary}${ratioText}。确认前不会执行真实生成。`;
}

function buildManualGatePreview(draft, applyPreviewSummary) {
  return {
    title: "请确认飞书任务预览",
    task_id: draft.task_id,
    source_channel: draft.source_channel,
    summary: applyPreviewSummary,
    manual_gate_required: true,
    review_status: draft.review_status,
    confirmation_hint: "需要人工确认后才可进入后续受控流程。",
    safe_to_execute: false,
  };
}

function buildPayloadSummary(draft, options = {}) {
  const draftSummary = draft.payload_summary && typeof draft.payload_summary === "object" ? draft.payload_summary : {};
  const summary = {
    input_source: normalizeText(options.inputSource || draftSummary.input_source || "fixture"),
    source_channel: "feishu",
    draft_created: true,
    apply_preview_created: true,
    manual_gate_required: true,
    review_status: draft.review_status,
    execution_mode: draft.execution_mode,
    safe_to_execute: false,
    scenario_type: draft.scenario_type,
    aspect_ratio: draftSummary.aspect_ratio || detectAspectRatio(draft.original_message) || "not_specified",
    provider_called: false,
    real_run_called: false,
    feishu_callback_sent: false,
    auto_execute_blocked: true,
    raw_metadata_retained: false,
    sensitive_input_retained: false,
    runtime_result_written: false,
  };
  assertNoSensitiveSummary("phase20e3c_payload_summary", summary);
  return summary;
}

function buildImpactChecklist() {
  return {
    task_schema: "Only adds a local Phase 20E-3C preview shape; existing task schemas are not modified.",
    workflow_engine: "Not touched.",
    provider_registry: "Not touched.",
    provider_adapter: "Not touched.",
    dry_run_path: "Marked pending/dry-run only; no execution is started.",
    real_run_path: "Not touched and explicitly blocked.",
    apply_preview: "Local preview object is generated from the draft only.",
    manual_gate: "Declared as required; core gate logic is not changed.",
    result_artifacts: "No runtime result artifact is written.",
    adapter_result: "No adapter_result is generated.",
    execution_plan: "No real execution plan is generated.",
    frontend_api_contract: "No frontend or backend API is modified.",
    frontend_state_ui_flow: "No UI files are modified.",
    feishu_notification: "No Feishu sender is called or changed.",
    file_output_structure: "Only Phase 20E-3C script/test files are added.",
    logs_error_reporting: "Smoke output prints safe summary fields only.",
    existing_sample_tasks: "Not modified.",
    tests_smoke_checks: "Focused test and smoke verify mock-only bridge behavior.",
  };
}

function buildApplyPreviewFromDraft(taskDraft, options = {}) {
  validateTaskDraft(taskDraft);
  const applyPreviewSummary = buildApplyPreviewSummary(taskDraft);
  const preview = {
    preview_version: "phase20e3c_apply_preview_bridge_v0",
    phase: PHASE,
    preview_id: safePreviewId(taskDraft.task_id),
    candidate_id: safePreviewId(taskDraft.task_id),
    task_id: taskDraft.task_id,
    source: taskDraft.source,
    source_channel: taskDraft.source_channel,
    original_message: taskDraft.original_message,
    user_intent_summary: taskDraft.user_intent_summary,
    scenario_group: taskDraft.scenario_group,
    scenario_domain: taskDraft.scenario_domain,
    scenario_family: taskDraft.scenario_family,
    scenario_type: taskDraft.scenario_type,
    apply_preview_summary: applyPreviewSummary,
    manual_gate_required: true,
    manual_gate_preview: buildManualGatePreview(taskDraft, applyPreviewSummary),
    review_status: taskDraft.review_status,
    execution_mode: taskDraft.execution_mode,
    safe_to_execute: false,
    dry_run_compatible: true,
    allowed_next_action: "confirm_preview",
    blocked_actions: [
      ...REQUIRED_BLOCKED_ACTIONS,
      "auto_confirm",
      "image_generation",
    ],
    actions: [
      {
        action_id: "confirm_preview_only",
        action_type: "confirm_preview",
        label: "确认预览",
        manual_gate_required: true,
        safe_to_execute: false,
        provider_call: false,
        real_run: false,
        feishu_callback: false,
      },
    ],
    payload_summary: buildPayloadSummary(taskDraft, options),
    impact_checklist: buildImpactChecklist(),
    created_from: "phase_20e_3b_task_draft",
    created_at: options.createdAt || nowIso(),
  };
  validateApplyPreview(preview);
  return preview;
}

function buildApplyPreviewFromFixture(filePath = DEFAULT_FIXTURE_PATH, options = {}) {
  const fixturePath = path.resolve(filePath);
  const draft = loadFixtureDraft(fixturePath, {
    inputSource: "fixture",
    createdAt: options.draftCreatedAt,
  });
  const applyPreview = buildApplyPreviewFromDraft(draft, {
    inputSource: "fixture",
    createdAt: options.createdAt,
  });
  return {
    draft_created: true,
    apply_preview_created: true,
    draft,
    apply_preview: applyPreview,
  };
}

function buildApplyPreviewFromInboundPayload(payload, options = {}) {
  const draft = buildFeishuInboundTaskDraft(payload, {
    inputSource: options.inputSource || "inline_mock",
    taskId: options.taskId,
    createdAt: options.draftCreatedAt,
  });
  return {
    draft_created: true,
    apply_preview_created: true,
    draft,
    apply_preview: buildApplyPreviewFromDraft(draft, {
      inputSource: options.inputSource || "inline_mock",
      createdAt: options.createdAt,
    }),
  };
}

function validateApplyPreview(preview) {
  if (preview.source !== "feishu_inbound") throw new Error("preview_source_must_be_feishu_inbound");
  if (preview.source_channel !== "feishu") throw new Error("preview_source_channel_must_be_feishu");
  if (!preview.preview_id || !preview.preview_id.startsWith("phase20e3c_preview_")) {
    throw new Error("preview_id_must_be_stable_and_readable");
  }
  if (!preview.task_id) throw new Error("task_id_required");
  if (!preview.original_message) throw new Error("original_message_required");
  if (!preview.user_intent_summary) throw new Error("user_intent_summary_required");
  if (!preview.apply_preview_summary) throw new Error("apply_preview_summary_required");
  if (preview.manual_gate_required !== true) throw new Error("manual_gate_required_must_be_true");
  if (!SAFE_REVIEW_STATUSES.has(preview.review_status)) throw new Error("review_status_must_block_execution");
  if (!SAFE_EXECUTION_MODES.has(preview.execution_mode)) throw new Error("execution_mode_must_be_safe");
  if (preview.execution_mode === "real_run") throw new Error("real_run_not_allowed");
  if (preview.safe_to_execute !== false) throw new Error("safe_to_execute_must_be_false");
  if (!SAFE_ALLOWED_NEXT_ACTIONS.has(preview.allowed_next_action)) throw new Error("allowed_next_action_must_be_non_executable");
  for (const action of REQUIRED_BLOCKED_ACTIONS) {
    if (!preview.blocked_actions.includes(action)) throw new Error(`blocked_actions_missing_${action}`);
  }
  if (!Array.isArray(preview.actions) || preview.actions.length < 1) throw new Error("preview_actions_required");
  if (preview.dry_run_compatible !== true) throw new Error("dry_run_compatible_required");
  if (preview.manual_gate_preview?.manual_gate_required !== true) throw new Error("manual_gate_preview_required");
  assertNoSensitiveSummary("phase20e3c_payload_summary", preview.payload_summary);
  assertNoDraftSensitiveText("phase20e3c_payload_summary_draft_scan", preview.payload_summary);
  return true;
}

function loadFixturePayload(filePath = DEFAULT_FIXTURE_PATH) {
  return readJsonFile(path.resolve(filePath));
}

module.exports = {
  DEFAULT_FIXTURE_PATH,
  PHASE,
  REQUIRED_BLOCKED_ACTIONS,
  SAFE_ALLOWED_NEXT_ACTIONS,
  buildApplyPreviewFromDraft,
  buildApplyPreviewFromFixture,
  buildApplyPreviewFromInboundPayload,
  buildApplyPreviewSummary,
  buildImpactChecklist,
  buildManualGatePreview,
  buildPayloadSummary,
  loadFixturePayload,
  safePreviewId,
  validateApplyPreview,
};
