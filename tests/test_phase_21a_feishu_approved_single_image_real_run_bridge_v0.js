"use strict";

const fs = require("fs");
const path = require("path");

const {
  DEFAULT_FEISHU_MESSAGE,
  OUTPUT_COUNT_LIMIT,
  assertNoSensitiveText,
  buildApprovedConfirmation,
  buildApprovedRealRunTask,
  buildPhase21AFlow,
  providerPromptFromPreview,
  runPhase21A,
  validateApprovedRealRunTask,
  validateWaitingApprovalSummary,
} = require("../scripts/phase_21a_feishu_approved_single_image_real_run_bridge");

const ONE_PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=",
  "base64"
);

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function successProviderCounter() {
  const state = { calls: 0 };
  state.runner = async (_task, runRoot) => {
    state.calls += 1;
    const generatedDir = path.join(runRoot, "generated");
    fs.mkdirSync(generatedDir, { recursive: true });
    const imagePath = path.join(generatedDir, "image-001-planned.png");
    fs.writeFileSync(imagePath, ONE_PIXEL_PNG);
    return {
      ok: true,
      status: "succeeded",
      imagePath,
    };
  };
  return state;
}

function failProviderCounter() {
  const state = { calls: 0 };
  state.runner = async () => {
    state.calls += 1;
    return {
      ok: false,
      status: "failed",
      failureType: "provider_error",
    };
  };
  return state;
}

function testWaitingApprovalStillBlocks() {
  const flow = buildPhase21AFlow({
    messageText: DEFAULT_FEISHU_MESSAGE,
    previewCreatedAt: "2026-06-13T00:00:00.000Z",
    draftCreatedAt: "2026-06-13T00:00:00.000Z",
  });
  validateWaitingApprovalSummary(flow.waiting_summary);
  requireCondition(flow.draft_created === true, "draft should be created");
  requireCondition(flow.apply_preview_created === true, "apply preview should be created");
  requireCondition(flow.waiting_summary.review_status === "waiting_approval", "waiting status should block");
  requireCondition(flow.waiting_summary.safe_to_execute === false, "waiting should not be safe");
  requireCondition(flow.waiting_summary.provider_called === false, "waiting should not call provider");
  requireCondition(flow.waiting_summary.real_run_called === false, "waiting should not real-run");
  requireCondition(flow.waiting_summary.image_generated === false, "waiting should not generate image");
}

async function testUnapprovedRunDoesNotCallProvider() {
  const provider = successProviderCounter();
  const summary = await runPhase21A({
    approve: false,
    manualConfirm: false,
    realRun: true,
    providerRunner: provider.runner,
  });
  requireCondition(summary.result === "BLOCKED", "unapproved run should be blocked");
  requireCondition(provider.calls === 0, "provider should not be called without approval");
  requireCondition(summary.provider_called === false, "summary should show no provider call");
  requireCondition(summary.real_run_called === false, "summary should show no real-run");
}

async function testApprovedMockRealRunSucceedsOnce() {
  const provider = successProviderCounter();
  const summary = await runPhase21A({
    approve: true,
    manualConfirm: true,
    realRun: true,
    providerRunner: provider.runner,
    now: "2026-06-13T00:00:00.000Z",
    finishedAt: "2026-06-13T00:00:01.000Z",
  });
  requireCondition(summary.result === "PASS", "approved mock run should pass");
  requireCondition(provider.calls === 1, "provider should be called once");
  requireCondition(summary.provider_called === true, "provider should be called");
  requireCondition(summary.provider_call_count === 1, "provider_call_count should be 1");
  requireCondition(summary.provider_called_once === true, "provider_called_once should be true");
  requireCondition(summary.real_run_called_once === true, "real_run_called_once should be true");
  requireCondition(summary.generated_images_count === 1, "generated image count should be 1");
  requireCondition(summary.outputs_images_length === 1, "adapter output images should be 1");
  requireCondition(summary.real_provider_image_generated === true, "real provider image generated flag should be true");
  requireCondition(summary.artifact_persisted === true, "artifact should be persisted");
  requireCondition(summary.artifact_file_exists === true, "artifact file should exist");
  requireCondition(summary.artifact_file_size_bytes > 0, "artifact file should be non-empty");
  requireCondition(summary.artifact_relative_path.startsWith("output/phase21a_feishu_real_runs/"), "artifact should be under phase21a output");
  requireCondition(summary.result_references_real_artifact === true, "result should reference real artifact");
  requireCondition(summary.adapter_result_references_real_artifact === true, "adapter_result should reference real artifact");
  requireCondition(fs.existsSync(path.resolve(__dirname, "..", summary.artifact_relative_path)), "persisted artifact should exist on disk");
  requireCondition(summary.feishu_callback_sent === false, "callback should not be sent");
  requireCondition(summary.frontend_modified === false, "frontend should not be modified");
  requireCondition(summary.image_uploaded === false, "image upload should not happen");
  requireCondition(summary.rich_card_sent === false, "rich card should not be sent");
  requireCondition(summary.source_channel === "feishu", "source channel should remain feishu");
}

async function testProviderFailureIsSafeFail() {
  const provider = failProviderCounter();
  const summary = await runPhase21A({
    approve: true,
    manualConfirm: true,
    realRun: true,
    providerRunner: provider.runner,
    now: "2026-06-13T00:00:00.000Z",
    finishedAt: "2026-06-13T00:00:01.000Z",
  });
  requireCondition(summary.result === "SAFE_FAIL", "provider failure should be SAFE_FAIL");
  requireCondition(provider.calls === 1, "provider should be called once even on external failure");
  requireCondition(summary.provider_call_count === 1, "provider_call_count should be 1");
  requireCondition(summary.generated_images_count === 0, "failed provider should not generate image");
  requireCondition(summary.task_status === "failed", "task status should be failed");
  requireCondition(summary.artifact_status === "failed", "artifact status should be failed");
  requireCondition(summary.error_summary === "provider_error", "error summary should be visible");
}

function testApprovedTaskShapeForcesSingleImage() {
  const flow = buildPhase21AFlow({
    messageText: "\u5e2e\u6211\u751f\u62104\u5f20\u865a\u6784\u65b0\u80fd\u6e90\u9ad8\u7ea7\u6c7d\u8f66\u5e7f\u544a\u56fe\uff0c16:9\uff0c\u5148\u8ba9\u6211\u786e\u8ba4\u3002",
  });
  const confirmation = buildApprovedConfirmation(flow.apply_preview, {
    confirmedAt: "2026-06-13T00:00:00.000Z",
  });
  const task = buildApprovedRealRunTask(flow.apply_preview, confirmation.execution_handoff);
  validateApprovedRealRunTask(task);
  requireCondition(task.output_count === OUTPUT_COUNT_LIMIT, "output_count should be forced to 1");
  requireCondition(task.count === OUTPUT_COUNT_LIMIT, "count should be forced to 1");
  requireCondition(task.max_outputs === OUTPUT_COUNT_LIMIT, "max_outputs should be forced to 1");
  requireCondition(task.expected_outputs.images === OUTPUT_COUNT_LIMIT, "expected images should be 1");
  requireCondition(task.batch === false, "batch should be false");
  requireCondition(task.video === false, "video should be false");
  requireCondition(task.fallback_provider === false, "fallback provider should be false");
}

function testPromptKeepsFictionalCarTaskAndRemovesConfirmLanguage() {
  const flow = buildPhase21AFlow();
  const prompt = providerPromptFromPreview(flow.apply_preview);
  requireCondition(prompt.includes("\u865a\u6784\u65b0\u80fd\u6e90"), "prompt should retain fictional new energy car context");
  requireCondition(prompt.includes("16:9"), "prompt should retain aspect ratio");
  requireCondition(!prompt.includes("\u9ad8\u5c14\u592b\u7403\u5305"), "prompt should not use golf bag sample");
  requireCondition(!prompt.includes("\u5148\u8ba9\u6211\u786e\u8ba4"), "provider prompt should remove confirmation request");
}

function testSensitiveSummaryGuard() {
  const flow = buildPhase21AFlow();
  const confirmation = buildApprovedConfirmation(flow.apply_preview);
  const task = buildApprovedRealRunTask(flow.apply_preview, confirmation.execution_handoff);
  assertNoSensitiveText("phase21a_task_safe_fields", {
    source_channel: task.source_channel,
    original_message_summary: task.original_message_summary,
    user_intent_summary: task.user_intent_summary,
    scenario_type: task.scenario_type,
  });
}

async function runChecks() {
  testWaitingApprovalStillBlocks();
  await testUnapprovedRunDoesNotCallProvider();
  await testApprovedMockRealRunSucceedsOnce();
  await testProviderFailureIsSafeFail();
  testApprovedTaskShapeForcesSingleImage();
  testPromptKeepsFictionalCarTaskAndRemovesConfirmLanguage();
  testSensitiveSummaryGuard();
}

if (require.main === module) {
  runChecks()
    .then(() => {
      console.log("Phase 21A Feishu approved single-image real-run bridge tests passed.");
    })
    .catch((error) => {
      console.error(error && error.message ? error.message : error);
      process.exit(1);
    });
}

module.exports = { runChecks };
