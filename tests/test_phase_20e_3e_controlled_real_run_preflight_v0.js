"use strict";

const {
  buildDefaultApprovedHandoff,
  buildImpactChecklist,
  defaultProviderConfigCheck,
  runControlledRealRunPreflight,
} = require("../scripts/check_phase_20e_3e_controlled_real_run_preflight");

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function approvedHandoff(overrides = {}) {
  return {
    ...buildDefaultApprovedHandoff(),
    ...(overrides || {}),
  };
}

function requirePass(summary, label) {
  requireCondition(summary.result === "PASS", `${label} should pass`);
  requireCondition(summary.provider_config_checked === true, `${label} provider config should be checked`);
  requireCondition(summary.provider_key_printed === false, `${label} provider key should not be printed`);
  requireCondition(summary.provider_called === false, `${label} provider should not be called`);
  requireCondition(summary.real_run_called === false, `${label} real-run should not be called`);
  requireCondition(summary.image_generated === false, `${label} image should not be generated`);
  requireCondition(summary.feishu_callback_sent === false, `${label} callback should not be sent`);
  requireCondition(summary.frontend_modified === false, `${label} frontend should not be modified`);
  requireCondition(summary.next_action === "requires explicit user confirmation before single image smoke", `${label} should require explicit confirmation`);
}

function requireBlocked(summary, reason, label) {
  requireCondition(summary.result === "BLOCKED", `${label} should be blocked`);
  requireCondition(summary.block_reasons.includes(reason), `${label} should include ${reason}`);
  requireCondition(summary.provider_called === false, `${label} provider should not be called`);
  requireCondition(summary.real_run_called === false, `${label} real-run should not be called`);
  requireCondition(summary.image_generated === false, `${label} image should not be generated`);
  requireCondition(summary.feishu_callback_sent === false, `${label} callback should not be sent`);
}

function testApprovedHandoffPassesWithoutExecution() {
  const summary = runControlledRealRunPreflight(approvedHandoff({ output_count: 1 }));
  requirePass(summary, "approved handoff");
  requireCondition(summary.review_status === "approved", "review_status should be approved");
  requireCondition(summary.manual_gate_required === true, "manual gate should be required");
  requireCondition(summary.manual_gate_decision === "approved", "manual gate decision should be approved");
  requireCondition(summary.safe_to_execute === true, "safe_to_execute should be true for handoff readiness");
  requireCondition(summary.execution_mode === "approved_for_handoff", "execution mode should be approved_for_handoff");
  requireCondition(summary.output_count_limit === 1, "output_count_limit should be 1");
}

function testOutputCountGreaterThanOneBlocks() {
  const summary = runControlledRealRunPreflight(approvedHandoff({ output_count: 2 }));
  requireBlocked(summary, "output_count_exceeds_single_image_limit", "output_count > 1");
}

function testMissingManualGateApprovalBlocks() {
  const summary = runControlledRealRunPreflight(approvedHandoff({
    manual_gate_decision: "rejected",
  }));
  requireBlocked(summary, "manual_gate_decision_not_approved", "missing manual gate approval");
}

function testSafeToExecuteFalseBlocks() {
  const summary = runControlledRealRunPreflight(approvedHandoff({
    safe_to_execute: false,
  }));
  requireBlocked(summary, "safe_to_execute_not_true", "safe_to_execute false");
}

function testAutoExecuteAttemptBlocks() {
  const summary = runControlledRealRunPreflight(approvedHandoff({
    auto_execute: true,
  }));
  requireBlocked(summary, "auto_execute_attempt_blocked", "auto_execute attempt");
}

function testDangerousExecutionModeBlocks() {
  const summary = runControlledRealRunPreflight(approvedHandoff({
    execution_mode: "real_run",
  }));
  requireBlocked(summary, "dangerous_execution_mode", "dangerous execution mode");
}

function testProviderConfigCheckMissingBlocks() {
  const summary = runControlledRealRunPreflight(approvedHandoff(), {
    providerConfigChecked: false,
  });
  requireBlocked(summary, "provider_preflight_check_missing", "missing provider preflight check");
}

function testProviderKeyNotPrinted() {
  const providerConfig = defaultProviderConfigCheck({
    providerRegistry: {
      default_provider_id: "safe_provider",
      providers: [
        {
          provider_id: "safe_provider",
          enabled: true,
          capabilities: { image_generation: true, real_run: true, output_count: true },
          limits: { max_output_count: 1 },
          safety: {
            requires_manual_gate: true,
            ui_direct_call_allowed: false,
            allow_batch_real_run: false,
            allow_video_real_run: false,
          },
          fake_secret_value: "sk-test-should-not-print",
        },
      ],
    },
  });
  const summary = runControlledRealRunPreflight(approvedHandoff(), { providerConfig });
  requirePass(summary, "provider key scan");
  const text = JSON.stringify(summary);
  requireCondition(!text.includes("sk-test-should-not-print"), "summary should not include provider secret value");
  requireCondition(summary.provider_key_printed === false, "provider key printed flag should be false");
}

function testNoStepOneSideEffects() {
  const summary = runControlledRealRunPreflight(approvedHandoff(), {
    wouldCallProvider: false,
    wouldEnterRealRun: false,
    wouldGenerateImage: false,
    wouldSendFeishuCallback: false,
  });
  requirePass(summary, "no side effects");
  requireCondition(summary.runtime_result_written === false, "runtime result should not be written");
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
  testApprovedHandoffPassesWithoutExecution();
  testOutputCountGreaterThanOneBlocks();
  testMissingManualGateApprovalBlocks();
  testSafeToExecuteFalseBlocks();
  testAutoExecuteAttemptBlocks();
  testDangerousExecutionModeBlocks();
  testProviderConfigCheckMissingBlocks();
  testProviderKeyNotPrinted();
  testNoStepOneSideEffects();
  testImpactChecklistCoverage();
}

if (require.main === module) {
  Promise.resolve()
    .then(runChecks)
    .then(() => {
      console.log("Phase 20E-3E Controlled Real-run Preflight tests passed.");
    })
    .catch((error) => {
      console.error(error && error.message ? error.message : error);
      process.exit(1);
    });
}

module.exports = { runChecks };
