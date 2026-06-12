"use strict";

const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const {
  PHASE_TEST_MAX_OUTPUTS,
  performPhase19A2RealRun,
  validatePhase19A2,
} = require("../scripts/run_phase_19a2_feishu_image_real_run");

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

async function writeJson(filePath, payload) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

async function createRuntime() {
  return fs.mkdtemp(path.join(os.tmpdir(), "phase20d-"));
}

function approvedTask(overrides = {}) {
  return {
    task_id: "phase20d_task",
    source: "feishu",
    task_type: "image_generation",
    status: "approved",
    approval_status: "approved",
    manual_gate: { required: true, status: "approved" },
    input_prompt: "Generate one safe image.",
    user_request: "Generate one safe image.",
    output_count: 1,
    expected_outputs: { images: 1 },
    auto_retry: false,
    retry_count: 0,
    was_retried: false,
    batch: false,
    video: false,
    fallback_provider: false,
    safety: {
      auto_retry: false,
      retry_count: 0,
      batch: false,
      video: false,
      fallback_provider: false,
    },
    ...overrides,
  };
}

async function writeTask(runtimeDir, name, task) {
  const filePath = path.resolve(runtimeDir, `${name}.json`);
  await writeJson(filePath, task);
  return filePath;
}

function assertBlocked(label, result, expectedReason) {
  requireCondition(result.mode === "blocked", `${label} should be blocked`);
  requireCondition(result.provider_called === false, `${label} should not call provider`);
  requireCondition(result.provider_call_count === 0, `${label} provider_call_count should stay 0`);
  requireCondition(result.preview.provider_call === "no", `${label} preview provider_call should be no`);
  requireCondition(result.preview.safe_to_execute === false, `${label} should not be safe to execute`);
  requireCondition(result.preview.block_reasons.includes(expectedReason), `${label} should include ${expectedReason}`);
}

async function runBridge(taskFile, runtimeDir, providerRunner) {
  return performPhase19A2RealRun(taskFile, {
    approve: true,
    realRun: true,
    confirmRealRun: true,
    maxOutputs: PHASE_TEST_MAX_OUTPUTS,
    runtimeRoot: path.resolve(runtimeDir, "real_run_tmp"),
    safeRunRoot: path.resolve(runtimeDir, "safe_run_tmp"),
    providerRunner,
  });
}

async function testBlockedStatuses() {
  const runtimeDir = await createRuntime();
  const cases = [
    ["waiting_approval", approvedTask({ status: "waiting_approval" })],
    ["preview_generated", approvedTask({ status: "preview_generated", review_state: "preview_generated" })],
    ["preview_failed", approvedTask({ status: "preview_failed", review_state: "preview_failed" })],
    ["created", approvedTask({ status: "created" })],
    ["failed", approvedTask({ status: "failed" })],
    ["running", approvedTask({ status: "running" })],
  ];
  for (const [name, task] of cases) {
    const filePath = await writeTask(runtimeDir, name, task);
    const result = await runBridge(filePath, runtimeDir, async () => {
      throw new Error(`${name} should not reach provider`);
    });
    assertBlocked(name, result, "status_not_approved_for_real_run");
  }
  await fs.rm(runtimeDir, { recursive: true, force: true });
}

function testRealRunFlagCannotBypassManualGate() {
  const validation = validatePhase19A2(
    approvedTask({
      status: "waiting_approval",
      approval_status: "pending",
      manual_gate: { required: true, status: "pending" },
    }),
    { approve: true, realRun: true, confirmRealRun: true, maxOutputs: 1 }
  );
  requireCondition(validation.ok === false, "real-run flags should not bypass Manual Gate");
  requireCondition(validation.errors.includes("manual_gate_not_approved"), "manual gate should block");
  requireCondition(validation.errors.includes("status_not_approved_for_real_run"), "status should block");
}

async function testApprovedTaskCanEnterRealRunBridge() {
  const runtimeDir = await createRuntime();
  const taskFile = await writeTask(runtimeDir, "approved", approvedTask());
  let providerCalls = 0;
  const result = await runBridge(taskFile, runtimeDir, async () => {
    providerCalls += 1;
    return { ok: true, imagePath: "phase20d_safe_image_001.png" };
  });
  requireCondition(result.mode === "executed", "approved task should execute");
  requireCondition(providerCalls === 1, "approved task should call provider runner once");
  requireCondition(result.provider_call_count === 1, "provider_call_count should be 1");
  requireCondition(result.generated_image_count <= 1, "generated image count should be <= 1");
  requireCondition(result.output_count === 1, "output_count should be 1");
  await fs.rm(runtimeDir, { recursive: true, force: true });
}

async function testMaxOutputsIsOne() {
  const runtimeDir = await createRuntime();
  const taskFile = await writeTask(runtimeDir, "max_outputs", approvedTask());
  const result = await performPhase19A2RealRun(taskFile, {
    approve: true,
    realRun: true,
    confirmRealRun: true,
    maxOutputs: 2,
    runtimeRoot: path.resolve(runtimeDir, "real_run_tmp"),
    safeRunRoot: path.resolve(runtimeDir, "safe_run_tmp"),
    providerRunner: async () => {
      throw new Error("max_outputs > 1 should not reach provider");
    },
  });
  assertBlocked("max_outputs > 1", result, "max_outputs_not_phase_test_limit");
  await fs.rm(runtimeDir, { recursive: true, force: true });
}

async function testDuplicateExecutionDoesNotDuplicateProviderCall() {
  const runtimeDir = await createRuntime();
  const taskFile = await writeTask(runtimeDir, "duplicate", approvedTask({ task_id: "phase20d_duplicate" }));
  let providerCalls = 0;
  const first = await runBridge(taskFile, runtimeDir, async () => {
    providerCalls += 1;
    return { ok: true, imagePath: "phase20d_safe_image_001.png" };
  });
  requireCondition(first.mode === "executed", "first execution should run");
  requireCondition(providerCalls === 1, "first execution should call provider once");
  const second = await runBridge(taskFile, runtimeDir, async () => {
    providerCalls += 1;
    return { ok: true, imagePath: "duplicate_should_not_run.png" };
  });
  assertBlocked("duplicate execution", second, "task_already_processed");
  requireCondition(providerCalls === 1, "duplicate execution should not call provider again");
  await fs.rm(runtimeDir, { recursive: true, force: true });
}

function testFeishuCallbacksAreSanitized() {
  const code = [
    "from hermes.notify.feishu_reply import format_feishu_success_message, format_feishu_failed_summary_message, format_feishu_waiting_approval_message",
    "print(format_feishu_success_message('phase20d_task', r'E:\\\\secret\\\\output.png', r'E:\\\\secret\\\\task.json'))",
    "print(format_feishu_failed_summary_message('phase20d_task', r'Traceback token=abc provider_key=xyz E:\\\\secret'))",
    "print(format_feishu_waiting_approval_message({'task_id':'phase20d_task','preview_display':{'safe_user_summary':r'token C:\\\\secret','output_summary':'Output: 16:9, single image'}}))",
  ].join("\n");
  const output = execFileSync("python", ["-c", code], {
    cwd: path.resolve(__dirname, ".."),
    encoding: "utf8",
  });
  const forbidden = ["token", "provider_key", "Traceback", "E:\\", "C:\\", "/home/", "/Users/", "api_key", "secret"];
  for (const marker of forbidden) {
    requireCondition(!output.includes(marker), `Feishu callback output should not leak ${marker}`);
  }
}

async function runChecks() {
  await testBlockedStatuses();
  testRealRunFlagCannotBypassManualGate();
  await testApprovedTaskCanEnterRealRunBridge();
  await testMaxOutputsIsOne();
  await testDuplicateExecutionDoesNotDuplicateProviderCall();
  testFeishuCallbacksAreSanitized();
}

if (require.main === module) {
  runChecks()
    .then(() => {
      console.log("Phase 20D real-run preflight safety checks passed.");
    })
    .catch((error) => {
      console.error(error && error.message ? error.message : error);
      process.exit(1);
    });
}

module.exports = { runChecks };
