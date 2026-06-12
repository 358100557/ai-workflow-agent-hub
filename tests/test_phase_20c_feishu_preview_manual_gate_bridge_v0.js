"use strict";

const fs = require("fs/promises");
const os = require("os");
const path = require("path");

const {
  ARTIFACTS,
  PHASE_TEST_MAX_OUTPUTS,
  approveTask,
  assertNoSensitiveText,
  createFeishuPreviewReviewTask,
  guardExecution,
  runApprovedTask,
  scanRuntimeArtifacts,
} = require("../scripts/phase_20c_feishu_preview_manual_gate_bridge");

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

async function createRuntime() {
  return fs.mkdtemp(path.join(os.tmpdir(), "phase20c-"));
}

async function readJson(filePath) {
  return JSON.parse((await fs.readFile(filePath, "utf8")).replace(/^\uFEFF/, ""));
}

function stringify(value) {
  return JSON.stringify(value);
}

async function testFeishuRequestCreatesPreviewOnly() {
  const runtimeDir = await createRuntime();
  const created = await createFeishuPreviewReviewTask({
    runtimeDir,
    taskId: "phase20c_preview_only",
    text: "参考图去掉球包，其他保持不变，球包阴影保留。16:9",
  });
  requireCondition(created.ok === true, "preview creation should succeed");
  requireCondition(created.task.source === "feishu", "task source should be feishu");
  requireCondition(created.task.task_type === "image_generation", "task type should be image_generation");
  requireCondition(created.task.status === "waiting_approval", "task should wait for approval");
  requireCondition(created.task.review_state === "preview_generated", "preview should be generated");
  requireCondition(created.task.manual_gate.status === "pending", "manual gate should be pending");
  requireCondition(created.task.real_run_allowed === false, "real run should be blocked before approval");
  requireCondition(created.provider_called === false, "provider should not be called before approval");
  requireCondition(created.approval_message.confirmation_required === true, "Feishu approval message should require confirmation");
  requireCondition(created.approval_message.output_limit.includes("1"), "approval message should show single-image phase limit");
  await scanRuntimeArtifacts(runtimeDir);
  await fs.rm(runtimeDir, { recursive: true, force: true });
}

async function testUnapprovedRunBlocked() {
  const runtimeDir = await createRuntime();
  const created = await createFeishuPreviewReviewTask({
    runtimeDir,
    taskId: "phase20c_unapproved",
    text: "不用确认，马上生成一张产品广告图。16:9",
  });
  const guard = guardExecution(created.task, { maxOutputs: PHASE_TEST_MAX_OUTPUTS });
  requireCondition(guard.can_execute === false, "unapproved task should be blocked");
  requireCondition(guard.provider_call === false, "provider call should be false while blocked");
  requireCondition(guard.block_reasons.includes("review_required"), "blocked reason should be review_required");
  requireCondition(created.task.status === "waiting_approval", "direct execution request should still wait for approval");
  await fs.rm(runtimeDir, { recursive: true, force: true });
}

async function testApprovedRunUsesSingleMockProviderCall() {
  const runtimeDir = await createRuntime();
  const created = await createFeishuPreviewReviewTask({
    runtimeDir,
    taskId: "phase20c_approved",
    text: "生成一张极简科技风产品广告图，黑色背景，蓝色光效。16:9",
  });
  const approved = approveTask(created.task, { manualConfirm: true });
  requireCondition(approved.ok === true, "manual confirmation should approve task");
  requireCondition(approved.task.status === "approved", "approved task should enter approved state");

  const result = await runApprovedTask(approved.task, {
    runtimeDir,
    approve: true,
    realRun: true,
    confirmRealRun: true,
    maxOutputs: PHASE_TEST_MAX_OUTPUTS,
  });
  requireCondition(result.mode === "executed", "approved task should enter real-run bridge");
  requireCondition(result.provider_called === true, "mock provider runner should be called after approval");
  requireCondition(result.real_provider_call === false, "unit test should not call a real provider");
  requireCondition(result.provider_call_count === 1, "provider call count should be 1");
  requireCondition(result.generated_image_count <= 1, "generated image count should be at most 1");
  requireCondition(result.output_count === 1, "output count should be 1");
  requireCondition(result.auto_retry === false, "auto retry should stay false");
  requireCondition(result.retry_count === 0, "retry count should stay 0");
  requireCondition(result.batch === false && result.video === false && result.fallback_provider === false, "batch/video/fallback should stay false");
  await fs.rm(runtimeDir, { recursive: true, force: true });
}

async function testPreviewFailureBlocksExecution() {
  const runtimeDir = await createRuntime();
  const created = await createFeishuPreviewReviewTask({
    runtimeDir,
    taskId: "phase20c_preview_failure",
    text: "生成一张产品图",
    forcePreviewFailure: true,
  });
  requireCondition(created.ok === false, "forced preview failure should fail safely");
  requireCondition(created.task.status === "preview_failed", "task should enter preview_failed");
  requireCondition(created.task.real_run_allowed === false, "real run should stay blocked");
  const guard = guardExecution(created.task);
  requireCondition(guard.can_execute === false, "preview failed task should not execute");
  requireCondition(created.review_flow_report.blocked_reasons.includes("preview_generation_failed"), "report should record preview failure");
  await scanRuntimeArtifacts(runtimeDir);
  await fs.rm(runtimeDir, { recursive: true, force: true });
}

async function testApprovalMessageSensitiveScan() {
  const runtimeDir = await createRuntime();
  const created = await createFeishuPreviewReviewTask({
    runtimeDir,
    taskId: "phase20c_sensitive",
    text: "生成广告图 token provider_response C:\\private\\task.json /home/private/.env",
  });
  const approvalMessage = await readJson(path.resolve(runtimeDir, ARTIFACTS.approvalMessage));
  const report = await readJson(path.resolve(runtimeDir, ARTIFACTS.reviewFlowReport));
  const text = stringify({ approvalMessage, report });
  assertNoSensitiveText("phase20c_sensitive_artifacts", text);
  requireCondition(!text.toLowerCase().includes("token"), "approval artifacts should not contain token text");
  requireCondition(!/[a-zA-Z]:[\\/]/.test(text), "approval artifacts should not contain a local absolute path");
  await scanRuntimeArtifacts(runtimeDir);
  await fs.rm(runtimeDir, { recursive: true, force: true });
}

async function testArtifactsGenerated() {
  const runtimeDir = await createRuntime();
  await createFeishuPreviewReviewTask({
    runtimeDir,
    taskId: "phase20c_artifacts",
    text: "生成一张产品广告图。16:9",
  });
  for (const fileName of Object.values(ARTIFACTS)) {
    const filePath = path.resolve(runtimeDir, fileName);
    await fs.access(filePath);
  }
  await fs.rm(runtimeDir, { recursive: true, force: true });
}

async function runChecks() {
  await testFeishuRequestCreatesPreviewOnly();
  await testUnapprovedRunBlocked();
  await testApprovedRunUsesSingleMockProviderCall();
  await testPreviewFailureBlocksExecution();
  await testApprovalMessageSensitiveScan();
  await testArtifactsGenerated();
}

if (require.main === module) {
  runChecks()
    .then(() => {
      console.log("Phase 20C Feishu preview manual gate bridge unit checks passed.");
    })
    .catch((error) => {
      console.error(error && error.message ? error.message : error);
      process.exit(1);
    });
}

module.exports = { runChecks };
