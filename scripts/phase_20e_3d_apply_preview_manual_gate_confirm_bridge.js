"use strict";

const {
  DEFAULT_FIXTURE_PATH,
  buildApplyPreviewFromFixture,
  validateApplyPreview,
} = require("./phase_20e_3c_feishu_task_draft_to_apply_preview_bridge");
const {
  normalizeText,
  redactSensitiveText,
} = require("./phase_20e_3b_feishu_inbound_task_draft_builder");

const PHASE = "20E-3D";
const APPROVED_REVIEW_STATUS = "approved";
const APPROVED_EXECUTION_MODE = "approved_for_handoff";
const BLOCKED_REVIEW_STATUS = "review_required";
const BLOCKED_EXECUTION_MODE = "blocked";
const SAFE_DECISIONS = new Set(["approved", "rejected", "cancelled", "canceled"]);
const SAFE_APPROVED_EXECUTION_MODES = new Set(["approved_for_handoff", "pending_execution", "dry_run_handoff"]);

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

function normalizeDecision(decisionInput) {
  const value = decisionInput && typeof decisionInput === "object" ? decisionInput.decision : decisionInput;
  const decision = normalizeText(value).toLowerCase();
  if (decision === "approved") return "approved";
  if (decision === "rejected") return "rejected";
  if (decision === "cancelled" || decision === "canceled") return "cancelled";
  return "unknown";
}

function confirmedBy(decisionInput) {
  if (!decisionInput || typeof decisionInput !== "object") return "local_manual_gate_mock";
  return normalizeText(decisionInput.confirmed_by || "local_manual_gate_mock") || "local_manual_gate_mock";
}

function confirmSource(decisionInput) {
  if (!decisionInput || typeof decisionInput !== "object") return "mock_console_or_feishu_confirm";
  return normalizeText(decisionInput.confirm_source || "mock_console_or_feishu_confirm") || "mock_console_or_feishu_confirm";
}

function confirmedAt(decisionInput, fallback) {
  if (!decisionInput || typeof decisionInput !== "object") return fallback;
  return normalizeText(decisionInput.confirmed_at || fallback) || fallback;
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

function safeHandoffSummary(preview, decision) {
  const intent = redactSensitiveText(preview.user_intent_summary || preview.original_message || "", 120);
  const decisionText = decision === "approved" ? "\u5df2\u901a\u8fc7\u4eba\u5de5\u786e\u8ba4" : "\u672a\u901a\u8fc7\u4eba\u5de5\u786e\u8ba4";
  const summary = `\u98de\u4e66\u6765\u6e90\u56fe\u50cf\u4efb\u52a1${decisionText}\uff1a${intent}\u3002\u672c\u9636\u6bb5\u53ea\u751f\u6210\u5b89\u5168\u4ea4\u63a5\u5bf9\u8c61\uff0c\u4e0d\u81ea\u52a8\u6267\u884c\u3002`;
  assertNoSensitiveSummary("phase20e3d_handoff_summary", summary);
  return summary;
}

function baseFieldsFromPreview(preview) {
  return {
    task_id: preview.task_id,
    source: preview.source,
    source_channel: preview.source_channel,
    original_message: preview.original_message,
    user_intent_summary: preview.user_intent_summary,
    scenario_group: preview.scenario_group,
    scenario_domain: preview.scenario_domain,
    scenario_family: preview.scenario_family,
    scenario_type: preview.scenario_type,
    manual_gate_required: true,
  };
}

function buildApprovedHandoff(preview, decisionInput, options = {}) {
  const createdAt = options.createdAt || nowIso();
  const handoff = {
    handoff_version: "phase20e3d_safe_execution_handoff_v0",
    phase: PHASE,
    ...baseFieldsFromPreview(preview),
    review_status: APPROVED_REVIEW_STATUS,
    execution_mode: APPROVED_EXECUTION_MODE,
    safe_to_execute: true,
    manual_gate_decision: "approved",
    confirmed_by: confirmedBy(decisionInput),
    confirm_source: confirmSource(decisionInput),
    confirmed_at: confirmedAt(decisionInput, createdAt),
    created_from: "phase_20e_3c_apply_preview",
    handoff_summary: safeHandoffSummary(preview, "approved"),
    blocked_auto_execute: true,
    provider_called: false,
    real_run_called: false,
    feishu_callback_sent: false,
    image_generated: false,
    blocked_actions: ["auto_execute", "real_run", "provider_call", "feishu_callback", "image_generation"],
    allowed_next_action: "handoff_to_real_run_boundary",
    payload_summary: {
      input_source: "phase_20e_3c_apply_preview_mock",
      source_channel: preview.source_channel,
      scenario_type: preview.scenario_type,
      before_review_status: preview.review_status,
      manual_gate_required: true,
      manual_gate_decision: "approved",
      after_review_status: APPROVED_REVIEW_STATUS,
      safe_to_execute: true,
      execution_mode: APPROVED_EXECUTION_MODE,
      blocked_auto_execute: true,
      provider_called: false,
      real_run_called: false,
      feishu_callback_sent: false,
      image_generated: false,
      runtime_result_written: false,
    },
    created_at: createdAt,
  };
  validateExecutionHandoff(handoff);
  return handoff;
}

function blockedReasonForDecision(decision) {
  if (decision === "rejected") return "manual_gate_rejected";
  if (decision === "cancelled") return "manual_gate_cancelled";
  return "manual_gate_decision_missing_or_unknown";
}

function buildBlockedResult(preview, decisionInput, options = {}) {
  const decision = normalizeDecision(decisionInput);
  const createdAt = options.createdAt || nowIso();
  const blocked = {
    phase: PHASE,
    ...baseFieldsFromPreview(preview),
    review_status: BLOCKED_REVIEW_STATUS,
    execution_mode: decision === "rejected" || decision === "cancelled" ? "rejected" : BLOCKED_EXECUTION_MODE,
    safe_to_execute: false,
    manual_gate_decision: decision,
    confirmed_by: confirmedBy(decisionInput),
    confirm_source: confirmSource(decisionInput),
    confirmed_at: confirmedAt(decisionInput, createdAt),
    created_from: "phase_20e_3c_apply_preview",
    blocked_reason: blockedReasonForDecision(decision),
    handoff_summary: safeHandoffSummary(preview, decision),
    blocked_auto_execute: true,
    provider_called: false,
    real_run_called: false,
    feishu_callback_sent: false,
    image_generated: false,
    handoff_created: false,
    created_at: createdAt,
  };
  validateBlockedResult(blocked);
  return blocked;
}

function confirmApplyPreview(preview, decisionInput, options = {}) {
  validateApplyPreview(preview);
  const beforeReviewStatus = preview.review_status;
  const decision = normalizeDecision(decisionInput);
  if (decision !== "approved") {
    return {
      phase: PHASE,
      input_source: options.inputSource || "phase_20e_3c_apply_preview_mock",
      task_id: preview.task_id,
      source: preview.source,
      source_channel: preview.source_channel,
      scenario_type: preview.scenario_type,
      before_review_status: beforeReviewStatus,
      manual_gate_required: true,
      manual_gate_decision: decision,
      handoff_created: false,
      execution_handoff: null,
      blocked_result: buildBlockedResult(preview, decisionInput, options),
      provider_called: false,
      real_run_called: false,
      feishu_callback_sent: false,
      image_generated: false,
      result: "BLOCKED",
    };
  }

  const executionHandoff = buildApprovedHandoff(preview, decisionInput, options);
  return {
    phase: PHASE,
    input_source: options.inputSource || "phase_20e_3c_apply_preview_mock",
    task_id: preview.task_id,
    source: preview.source,
    source_channel: preview.source_channel,
    scenario_type: preview.scenario_type,
    before_review_status: beforeReviewStatus,
    manual_gate_required: true,
    manual_gate_decision: "approved",
    handoff_created: true,
    execution_handoff: executionHandoff,
    blocked_result: null,
    provider_called: false,
    real_run_called: false,
    feishu_callback_sent: false,
    image_generated: false,
    result: "PASS",
  };
}

function confirmFixtureApplyPreview(decisionInput, options = {}) {
  const fixtureResult = buildApplyPreviewFromFixture(options.fixturePath || DEFAULT_FIXTURE_PATH, {
    createdAt: options.previewCreatedAt,
    draftCreatedAt: options.draftCreatedAt,
  });
  const confirmation = confirmApplyPreview(fixtureResult.apply_preview, decisionInput, {
    inputSource: "phase_20e_3c_apply_preview_mock",
    createdAt: options.createdAt,
  });
  return {
    draft_created: fixtureResult.draft_created,
    apply_preview_created: fixtureResult.apply_preview_created,
    apply_preview: fixtureResult.apply_preview,
    ...confirmation,
  };
}

function validateExecutionHandoff(handoff) {
  if (handoff.source !== "feishu_inbound") throw new Error("handoff_source_must_be_feishu_inbound");
  if (handoff.source_channel !== "feishu") throw new Error("handoff_source_channel_must_be_feishu");
  if (handoff.manual_gate_required !== true) throw new Error("manual_gate_required_must_be_true");
  if (handoff.manual_gate_decision !== "approved") throw new Error("manual_gate_decision_must_be_approved");
  if (handoff.review_status !== APPROVED_REVIEW_STATUS) throw new Error("approved_review_status_required");
  if (!SAFE_APPROVED_EXECUTION_MODES.has(handoff.execution_mode)) throw new Error("approved_execution_mode_must_be_safe_handoff");
  if (handoff.execution_mode === "real_run") throw new Error("real_run_not_allowed");
  if (handoff.safe_to_execute !== true) throw new Error("approved_handoff_should_be_safe_to_execute");
  if (handoff.blocked_auto_execute !== true) throw new Error("blocked_auto_execute_required");
  if (handoff.provider_called !== false) throw new Error("provider_called_must_be_false");
  if (handoff.real_run_called !== false) throw new Error("real_run_called_must_be_false");
  if (handoff.feishu_callback_sent !== false) throw new Error("feishu_callback_sent_must_be_false");
  if (handoff.image_generated !== false) throw new Error("image_generated_must_be_false");
  assertNoSensitiveSummary("handoff_summary", handoff.handoff_summary);
  assertNoSensitiveSummary("handoff_payload_summary", handoff.payload_summary);
  return true;
}

function validateBlockedResult(blocked) {
  if (blocked.safe_to_execute !== false) throw new Error("blocked_result_safe_to_execute_must_be_false");
  if (blocked.execution_mode === "real_run") throw new Error("blocked_result_real_run_not_allowed");
  if (blocked.manual_gate_required !== true) throw new Error("blocked_result_manual_gate_required");
  if (!blocked.blocked_reason) throw new Error("blocked_reason_required");
  if (blocked.handoff_created !== false) throw new Error("blocked_result_must_not_create_handoff");
  if (blocked.provider_called !== false) throw new Error("blocked_provider_called_must_be_false");
  if (blocked.real_run_called !== false) throw new Error("blocked_real_run_called_must_be_false");
  if (blocked.feishu_callback_sent !== false) throw new Error("blocked_callback_sent_must_be_false");
  if (blocked.image_generated !== false) throw new Error("blocked_image_generated_must_be_false");
  assertNoSensitiveSummary("blocked_handoff_summary", blocked.handoff_summary);
  return true;
}

function buildImpactChecklist() {
  return {
    task_schema: "Adds a local Phase 20E-3D safe handoff shape; existing task schemas are not modified.",
    workflow_engine: "Not touched.",
    provider_registry: "Not touched.",
    provider_adapter: "Not touched.",
    dry_run_path: "Only converts an approved preview into an approved_for_handoff object; no dry-run execution starts.",
    real_run_path: "Not touched; real_run remains blocked and uncalled.",
    apply_preview: "Reads the local Phase 20E-3C preview object only.",
    manual_gate: "Consumes a mock manual decision; core Manual Gate logic is not changed.",
    result_artifacts: "No runtime result artifact is written.",
    adapter_result: "No adapter_result is generated.",
    execution_plan: "No execution_plan is generated.",
    frontend_api_contract: "No frontend or backend API is modified.",
    frontend_state_ui_flow: "No UI files are modified.",
    feishu_notification: "No Feishu sender is called or changed.",
    file_output_structure: "Only Phase 20E-3D script/test files are added.",
    logs_error_reporting: "Smoke output prints safe summary fields only.",
    existing_sample_tasks: "Not modified.",
    tests_smoke_checks: "Focused test and smoke cover approved, rejected, unknown, and auto-execute guard behavior.",
  };
}

module.exports = {
  APPROVED_EXECUTION_MODE,
  APPROVED_REVIEW_STATUS,
  BLOCKED_EXECUTION_MODE,
  BLOCKED_REVIEW_STATUS,
  DEFAULT_FIXTURE_PATH,
  PHASE,
  buildApprovedHandoff,
  buildBlockedResult,
  buildImpactChecklist,
  confirmApplyPreview,
  confirmFixtureApplyPreview,
  normalizeDecision,
  validateBlockedResult,
  validateExecutionHandoff,
};
