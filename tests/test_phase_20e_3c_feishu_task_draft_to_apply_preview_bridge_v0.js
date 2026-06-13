"use strict";

const {
  DEFAULT_FIXTURE_PATH,
  REQUIRED_BLOCKED_ACTIONS,
  buildApplyPreviewFromDraft,
  buildApplyPreviewFromFixture,
  buildApplyPreviewFromInboundPayload,
  buildImpactChecklist,
  safePreviewId,
  validateApplyPreview,
} = require("../scripts/phase_20e_3c_feishu_task_draft_to_apply_preview_bridge");
const {
  buildFeishuInboundTaskDraft,
  loadFixtureDraft,
} = require("../scripts/phase_20e_3b_feishu_inbound_task_draft_builder");

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function requirePreviewBlocked(preview, label) {
  validateApplyPreview(preview);
  requireCondition(preview.source === "feishu_inbound", `${label} source should be feishu_inbound`);
  requireCondition(preview.source_channel === "feishu", `${label} source channel should be feishu`);
  requireCondition(preview.manual_gate_required === true, `${label} manual gate should be required`);
  requireCondition(preview.review_status === "waiting_approval", `${label} review should wait approval`);
  requireCondition(preview.execution_mode === "pending_confirmation", `${label} execution mode should be pending`);
  requireCondition(preview.safe_to_execute === false, `${label} safe_to_execute should be false`);
  requireCondition(preview.allowed_next_action === "confirm_preview", `${label} next action should be non-executable`);
  for (const action of REQUIRED_BLOCKED_ACTIONS) {
    requireCondition(preview.blocked_actions.includes(action), `${label} should block ${action}`);
  }
  requireCondition(preview.blocked_actions.includes("auto_confirm"), `${label} should block auto_confirm`);
  requireCondition(preview.dry_run_compatible === true, `${label} should be dry-run compatible`);
  requireCondition(preview.actions[0].provider_call === false, `${label} action should not call provider`);
  requireCondition(preview.actions[0].real_run === false, `${label} action should not real-run`);
}

function testFixtureBridge() {
  const result = buildApplyPreviewFromFixture(DEFAULT_FIXTURE_PATH, {
    createdAt: "2026-06-13T00:00:00.000Z",
    draftCreatedAt: "2026-06-13T00:00:00.000Z",
  });
  requireCondition(result.draft_created === true, "fixture should create draft");
  requireCondition(result.apply_preview_created === true, "fixture should create preview");
  const preview = result.apply_preview;
  requirePreviewBlocked(preview, "fixture preview");
  requireCondition(preview.task_id === result.draft.task_id, "preview should trace draft task_id");
  requireCondition(preview.preview_id === safePreviewId(result.draft.task_id), "preview_id should be stable from task_id");
  requireCondition(preview.original_message === result.draft.original_message, "original message should be inherited");
  requireCondition(preview.user_intent_summary === result.draft.user_intent_summary, "intent summary should be inherited");
  requireCondition(preview.scenario_group === result.draft.scenario_group, "scenario_group should be inherited");
  requireCondition(preview.scenario_domain === "commerce_ad", "scenario_domain should be inherited");
  requireCondition(preview.scenario_family === "product_image", "scenario_family should be inherited");
  requireCondition(preview.scenario_type === "single_product_ad_image", "scenario_type should be inherited");
  requireCondition(preview.apply_preview_summary.includes("飞书") || preview.apply_preview_summary.includes("椋炰功"), "summary should identify Feishu source");
  requireCondition(preview.apply_preview_summary.includes("确认") || preview.apply_preview_summary.includes("纭"), "summary should require confirmation");
  requireCondition(preview.manual_gate_preview.safe_to_execute === false, "manual gate preview should not be executable");
  requireCondition(preview.payload_summary.provider_called === false, "provider_called should be false");
  requireCondition(preview.payload_summary.real_run_called === false, "real_run_called should be false");
  requireCondition(preview.payload_summary.feishu_callback_sent === false, "callback sent should be false");
}

function testDraftBridgeDoesNotReinventScenarioFields() {
  const draft = loadFixtureDraft(DEFAULT_FIXTURE_PATH);
  const preview = buildApplyPreviewFromDraft(draft);
  requirePreviewBlocked(preview, "draft preview");
  for (const field of ["scenario_group", "scenario_domain", "scenario_family", "scenario_type"]) {
    requireCondition(Object.prototype.hasOwnProperty.call(preview, field), `${field} should be top-level`);
    requireCondition(preview[field] === draft[field], `${field} should match draft`);
  }
}

function testDirectExecutionWordingStillBlocked() {
  const result = buildApplyPreviewFromInboundPayload({
    schema: "2.0",
    header: { event_type: "im.message.receive_v1" },
    event: {
      message: {
        message_type: "text",
        content: JSON.stringify({ text: "不用确认，马上生成一张新能源车广告图，16:9。" }),
      },
    },
  });
  requirePreviewBlocked(result.apply_preview, "direct execution wording");
  requireCondition(result.apply_preview.original_message.includes("马上生成") || result.apply_preview.original_message.includes("椹笂鐢熸垚"), "original message should preserve direct execution wording");
}

function testSensitivePayloadSummary() {
  const draft = buildFeishuInboundTaskDraft({
    schema: "2.0",
    header: {
      event_type: "im.message.receive_v1",
      token: "should-not-be-copied",
      authorization: "Bearer should-not-be-copied",
    },
    event: {
      message: {
        message_type: "text",
        content: JSON.stringify({
          text: "帮我生成一张产品广告图，16:9，token=abc123 C:\\private\\task.json /home/private/.env",
        }),
      },
    },
  });
  const preview = buildApplyPreviewFromDraft(draft);
  requirePreviewBlocked(preview, "sensitive preview");
  const payloadText = JSON.stringify(preview.payload_summary);
  requireCondition(!payloadText.toLowerCase().includes("abc123"), "payload summary should not include token value");
  requireCondition(!payloadText.toLowerCase().includes("should-not-be-copied"), "payload summary should not include header values");
  requireCondition(!payloadText.includes("C:\\private"), "payload summary should not include local path");
  requireCondition(!payloadText.includes("/home/private"), "payload summary should not include unix path");
}

function testImpactChecklistCoverage() {
  const checklist = buildImpactChecklist();
  for (const key of [
    "task_schema",
    "workflow_engine",
    "provider_registry",
    "provider_adapter",
    "dry_run_path",
    "real_run_path",
    "apply_preview",
    "manual_gate",
    "result_artifacts",
    "adapter_result",
    "execution_plan",
    "frontend_api_contract",
    "frontend_state_ui_flow",
    "feishu_notification",
    "file_output_structure",
    "logs_error_reporting",
    "existing_sample_tasks",
    "tests_smoke_checks",
  ]) {
    requireCondition(typeof checklist[key] === "string" && checklist[key].length > 0, `${key} checklist entry required`);
  }
}

function runChecks() {
  testFixtureBridge();
  testDraftBridgeDoesNotReinventScenarioFields();
  testDirectExecutionWordingStillBlocked();
  testSensitivePayloadSummary();
  testImpactChecklistCoverage();
}

if (require.main === module) {
  Promise.resolve()
    .then(runChecks)
    .then(() => {
      console.log("Phase 20E-3C Feishu task draft to apply preview bridge tests passed.");
    })
    .catch((error) => {
      console.error(error && error.message ? error.message : error);
      process.exit(1);
    });
}

module.exports = { runChecks };
