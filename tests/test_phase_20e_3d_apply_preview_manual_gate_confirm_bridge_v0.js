"use strict";

const {
  buildApplyPreviewFromFixture,
} = require("../scripts/phase_20e_3c_feishu_task_draft_to_apply_preview_bridge");
const {
  DEFAULT_FIXTURE_PATH,
  buildImpactChecklist,
  confirmApplyPreview,
  confirmFixtureApplyPreview,
  normalizeDecision,
  validateBlockedResult,
  validateExecutionHandoff,
} = require("../scripts/phase_20e_3d_apply_preview_manual_gate_confirm_bridge");

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function fixturePreview() {
  return buildApplyPreviewFromFixture(DEFAULT_FIXTURE_PATH, {
    createdAt: "2026-06-13T00:00:00.000Z",
    draftCreatedAt: "2026-06-13T00:00:00.000Z",
  }).apply_preview;
}

function approvedDecision() {
  return {
    decision: "approved",
    confirmed_by: "local_manual_gate_mock",
    confirm_source: "mock_console_or_feishu_confirm",
    confirmed_at: "mock_timestamp",
  };
}

function requireApprovedHandoff(result, label) {
  requireCondition(result.handoff_created === true, `${label} should create handoff`);
  requireCondition(result.execution_handoff !== null, `${label} handoff should exist`);
  requireCondition(result.blocked_result === null, `${label} blocked result should be null`);
  const handoff = result.execution_handoff;
  validateExecutionHandoff(handoff);
  requireCondition(handoff.review_status === "approved", `${label} review status should be approved`);
  requireCondition(handoff.execution_mode === "approved_for_handoff", `${label} mode should be approved_for_handoff`);
  requireCondition(handoff.safe_to_execute === true, `${label} should be safe_to_execute`);
  requireCondition(handoff.manual_gate_required === true, `${label} manual gate should stay required`);
  requireCondition(handoff.manual_gate_decision === "approved", `${label} decision should be approved`);
  requireCondition(handoff.confirmed_by === "local_manual_gate_mock", `${label} confirmer should be retained`);
  requireCondition(handoff.blocked_auto_execute === true, `${label} auto execute should be blocked`);
  requireCondition(handoff.provider_called === false, `${label} provider should not be called`);
  requireCondition(handoff.real_run_called === false, `${label} real-run should not be called`);
  requireCondition(handoff.feishu_callback_sent === false, `${label} callback should not be sent`);
  requireCondition(handoff.image_generated === false, `${label} image should not be generated`);
  requireCondition(handoff.allowed_next_action === "handoff_to_real_run_boundary", `${label} next action should be handoff only`);
}

function requireBlocked(result, expectedDecision, expectedReason, label) {
  requireCondition(result.handoff_created === false, `${label} should not create handoff`);
  requireCondition(result.execution_handoff === null, `${label} handoff should be null`);
  requireCondition(result.blocked_result !== null, `${label} blocked result should exist`);
  const blocked = result.blocked_result;
  validateBlockedResult(blocked);
  requireCondition(blocked.manual_gate_decision === expectedDecision, `${label} decision mismatch`);
  requireCondition(blocked.blocked_reason === expectedReason, `${label} blocked reason mismatch`);
  requireCondition(blocked.safe_to_execute === false, `${label} should not be safe_to_execute`);
  requireCondition(blocked.execution_mode !== "real_run", `${label} should not be real_run`);
  requireCondition(blocked.blocked_auto_execute === true, `${label} auto execute should be blocked`);
  requireCondition(blocked.provider_called === false, `${label} provider should not be called`);
  requireCondition(blocked.real_run_called === false, `${label} real-run should not be called`);
  requireCondition(blocked.feishu_callback_sent === false, `${label} callback should not be sent`);
  requireCondition(blocked.image_generated === false, `${label} image should not be generated`);
}

function testApprovedDecisionCreatesSafeHandoff() {
  const result = confirmApplyPreview(fixturePreview(), approvedDecision(), {
    createdAt: "2026-06-13T00:00:00.000Z",
  });
  requireCondition(result.before_review_status === "waiting_approval", "before status should be waiting_approval");
  requireApprovedHandoff(result, "approved decision");
}

function testRejectedDecisionBlocksHandoff() {
  const result = confirmApplyPreview(fixturePreview(), {
    decision: "rejected",
    confirmed_by: "local_manual_gate_mock",
    confirm_source: "mock_console_or_feishu_confirm",
    confirmed_at: "mock_timestamp",
  });
  requireBlocked(result, "rejected", "manual_gate_rejected", "rejected decision");
}

function testCancelledDecisionBlocksHandoff() {
  const result = confirmApplyPreview(fixturePreview(), {
    decision: "cancelled",
    confirmed_by: "local_manual_gate_mock",
  });
  requireBlocked(result, "cancelled", "manual_gate_cancelled", "cancelled decision");
}

function testMissingUnknownDecisionBlocksHandoff() {
  requireCondition(normalizeDecision(undefined) === "unknown", "missing decision should normalize to unknown");
  const missing = confirmApplyPreview(fixturePreview(), undefined);
  requireBlocked(missing, "unknown", "manual_gate_decision_missing_or_unknown", "missing decision");

  const unknown = confirmApplyPreview(fixturePreview(), { decision: "run_now" });
  requireBlocked(unknown, "unknown", "manual_gate_decision_missing_or_unknown", "unknown decision");
}

function testAutoExecuteGuardApprovedStillNoExecution() {
  const result = confirmFixtureApplyPreview({
    decision: "approved",
    confirmed_by: "local_manual_gate_mock",
    confirm_source: "mock_console_or_feishu_confirm",
    confirmed_at: "mock_timestamp",
    auto_execute: true,
  });
  requireApprovedHandoff(result, "auto execute guard");
  requireCondition(result.execution_handoff.blocked_actions.includes("auto_execute"), "auto_execute should be blocked");
  requireCondition(result.execution_handoff.provider_called === false, "approved handoff must not call provider");
  requireCondition(result.execution_handoff.real_run_called === false, "approved handoff must not real-run");
}

function testSensitiveSummaryRedaction() {
  const preview = fixturePreview();
  const sensitivePreview = {
    ...preview,
    user_intent_summary: "token=abc123 secret=def C:\\private\\task.json /home/private/.env",
  };
  const result = confirmApplyPreview(sensitivePreview, approvedDecision());
  requireApprovedHandoff(result, "sensitive summary");
  const summary = result.execution_handoff.handoff_summary;
  requireCondition(!summary.toLowerCase().includes("abc123"), "summary should not include token value");
  requireCondition(!summary.toLowerCase().includes("secret"), "summary should not include secret marker");
  requireCondition(!summary.includes("C:\\private"), "summary should not include local path");
  requireCondition(!summary.includes("/home/private"), "summary should not include unix path");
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
  testApprovedDecisionCreatesSafeHandoff();
  testRejectedDecisionBlocksHandoff();
  testCancelledDecisionBlocksHandoff();
  testMissingUnknownDecisionBlocksHandoff();
  testAutoExecuteGuardApprovedStillNoExecution();
  testSensitiveSummaryRedaction();
  testImpactChecklistCoverage();
}

if (require.main === module) {
  Promise.resolve()
    .then(runChecks)
    .then(() => {
      console.log("Phase 20E-3D Apply Preview Manual Gate Confirm Bridge tests passed.");
    })
    .catch((error) => {
      console.error(error && error.message ? error.message : error);
      process.exit(1);
    });
}

module.exports = { runChecks };
