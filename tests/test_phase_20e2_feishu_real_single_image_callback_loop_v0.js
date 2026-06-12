"use strict";

const {
  PHASE,
  PHASE_MAX_OUTPUTS,
  REAL_CALLBACK_CONFIRM_ENV,
  REAL_LOOP_CONFIRM_ENV,
  assertNoSensitiveText,
  buildFeishuResultMessage,
  parseArgs,
  runPhase20E2,
  sanitizeFeishuApiResult,
} = require("../scripts/check_phase_20e2_feishu_real_single_image_callback_loop");
const { REAL_PROVIDER_CONFIRM_ENV } = require("../scripts/phase_20e_feishu_real_single_image_loop");

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function withEnv(updates, callback) {
  const oldValues = {};
  for (const key of Object.keys(updates)) {
    oldValues[key] = process.env[key];
    if (updates[key] === undefined) delete process.env[key];
    else process.env[key] = updates[key];
  }
  return Promise.resolve()
    .then(callback)
    .finally(() => {
      for (const key of Object.keys(updates)) {
        if (oldValues[key] === undefined) delete process.env[key];
        else process.env[key] = oldValues[key];
      }
    });
}

async function testMockApprovedLoopNoRealSideEffects() {
  const report = await runPhase20E2({
    taskId: "phase20e2_mock",
    text: "Create 4 images, but Phase 20E-2 must keep max output at 1. 16:9.",
    approve: true,
    realRun: true,
    manualConfirm: true,
    realProvider: false,
    realFeishuCallback: false,
  });
  requireCondition(PHASE === "20E-2", "phase should be 20E-2");
  requireCondition(report.mode === "executed", "mock approved loop should execute bridge");
  requireCondition(report.unapproved_blocked === true, "unapproved precheck should be blocked");
  requireCondition(report.approved_real_run === true, "approved task should reach bridge");
  requireCondition(report.real_provider_call === false, "mock test must not call real provider");
  requireCondition(report.real_feishu_callback === false, "mock test must not send real Feishu callback");
  requireCondition(report.generated_image_count <= PHASE_MAX_OUTPUTS, "generated count should stay <= 1");
  requireCondition(report.output_count === 1, "output_count should be 1");
  requireCondition(report.max_outputs === 1, "max_outputs should be 1");
  requireCondition(report.batch === false && report.video === false && report.fallback_provider === false, "batch/video/fallback should be false");
  assertNoSensitiveText("mock report", report);
}

async function testRealModeRequiresExplicitEnv() {
  await withEnv({
    [REAL_PROVIDER_CONFIRM_ENV]: undefined,
    [REAL_LOOP_CONFIRM_ENV]: undefined,
    [REAL_CALLBACK_CONFIRM_ENV]: undefined,
  }, async () => {
    const report = await runPhase20E2({
      taskId: "phase20e2_missing_env",
      approve: true,
      realRun: true,
      manualConfirm: true,
      realProvider: true,
      realFeishuCallback: true,
    });
    requireCondition(report.mode === "blocked", "real mode should be blocked without env confirms");
    requireCondition(report.real_provider_call === false, "blocked real mode should not call provider");
    requireCondition(report.real_feishu_callback === false, "blocked real mode should not send callback");
    requireCondition(report.block_reasons.includes("real_provider_confirm_missing"), "missing provider env should block");
    requireCondition(report.block_reasons.includes("real_loop_confirm_missing"), "missing loop env should block");
    requireCondition(report.block_reasons.includes("real_callback_confirm_missing"), "missing callback env should block");
  });
}

function testCallbackMessageIsSanitized() {
  const message = buildFeishuResultMessage({
    task_id: "phase20e2_safe",
    final_status: "success",
    provider_result: "success",
    generated_image_count: 1,
  });
  requireCondition(message.includes("Phase 20E-2 real single image result"), "message should identify phase");
  requireCondition(message.includes("Task ID: phase20e2_safe"), "message should include task id");
  requireCondition(message.includes("Generated images: 1"), "message should include safe output count");
  assertNoSensitiveText("callback message", message);
}

function testSensitiveMessageBlocked() {
  let blocked = false;
  try {
    assertNoSensitiveText("bad message", "raw_response token C:\\secret\\image.png");
  } catch (_error) {
    blocked = true;
  }
  requireCondition(blocked === true, "sensitive callback text should be blocked");
}

function testApiResultSanitized() {
  const result = sanitizeFeishuApiResult({
    code: 0,
    msg: "success",
    data: {
      message_id: "om_safe",
      chat_id: "oc_secret_chat",
      tenant_key: "tenant_secret",
      msg_type: "text",
      create_time: "123",
    },
  });
  requireCondition(result.code === 0, "code should be kept");
  requireCondition(result.message_id === "om_safe", "message_id should be kept");
  requireCondition(!JSON.stringify(result).includes("oc_secret_chat"), "chat id should not be kept");
  requireCondition(!JSON.stringify(result).includes("tenant_secret"), "tenant key should not be kept");
  assertNoSensitiveText("sanitized API result", result);
}

function testParseArgs() {
  const args = parseArgs([
    "--approve",
    "--real-run",
    "--manual-confirm",
    "--real-provider",
    "--real-feishu-callback",
    "--task-id",
    "phase20e2_args",
    "--text",
    "one image",
  ]);
  requireCondition(args.approve === true, "approve flag should parse");
  requireCondition(args.realRun === true, "real-run flag should parse");
  requireCondition(args.manualConfirm === true, "manual-confirm flag should parse");
  requireCondition(args.realProvider === true, "real-provider flag should parse");
  requireCondition(args.realFeishuCallback === true, "real callback flag should parse");
  requireCondition(args.taskId === "phase20e2_args", "task id should parse");
}

async function runChecks() {
  await testMockApprovedLoopNoRealSideEffects();
  await testRealModeRequiresExplicitEnv();
  testCallbackMessageIsSanitized();
  testSensitiveMessageBlocked();
  testApiResultSanitized();
  testParseArgs();
}

if (require.main === module) {
  runChecks()
    .then(() => {
      console.log("Phase 20E-2 Feishu real single-image callback loop tests passed.");
    })
    .catch((error) => {
      console.error(error && error.message ? error.message : error);
      process.exit(1);
    });
}

module.exports = { runChecks };
