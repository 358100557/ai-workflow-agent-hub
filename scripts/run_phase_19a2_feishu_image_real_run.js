"use strict";

const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const { spawn } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const TASK_ROOT = path.resolve(ROOT, "tasks", "feishu_waiting_approval");
const SAFE_RUN_ROOT = path.resolve(ROOT, "hermes_console", "data", "real_runs");
const RUNTIME_ROOT = path.resolve(ROOT, "output", "hermes_phase19a2_feishu_image_real_runs");
const SINGLE_IMAGE_BRIDGE = path.resolve(ROOT, "hermes_console", "singleImageRealRunBridge.py");
const CONFIRM_ENV = "PHASE_19A2_FEISHU_IMAGE_REAL_RUN_CONFIRM";
const PHASE_TEST_MAX_OUTPUTS = 1;
const PHASE_TEST_LIMIT_NOTE = "Single-image output is a Phase 19A-2 test boundary, not a permanent Hermes capability limit.";
const PREVIEW_TEST_BOUNDARY_NOTE = "max_outputs=1 is a Phase 19A-2 test limit, not a permanent Hermes capability limit";
const PROVIDER_TIMEOUT_MS = 10 * 60 * 1000;

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
}

async function writeJson(filePath, value) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function parseArgs(argv) {
  const args = {
    approve: false,
    realRun: false,
    maxOutputs: PHASE_TEST_MAX_OUTPUTS,
    provider: "apimart",
  };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === "--approve") {
      args.approve = true;
    } else if (item === "--real-run") {
      args.realRun = true;
    } else if (item === "--task-id") {
      args.taskId = argv[index + 1];
      index += 1;
    } else if (item.startsWith("--task-id=")) {
      args.taskId = item.slice("--task-id=".length);
    } else if (item === "--task-file") {
      args.taskFile = argv[index + 1];
      index += 1;
    } else if (item.startsWith("--task-file=")) {
      args.taskFile = item.slice("--task-file=".length);
    } else if (item === "--max-outputs") {
      args.maxOutputs = Number(argv[index + 1] || PHASE_TEST_MAX_OUTPUTS);
      index += 1;
    } else if (item.startsWith("--max-outputs=")) {
      args.maxOutputs = Number(item.slice("--max-outputs=".length) || PHASE_TEST_MAX_OUTPUTS);
    } else if (item === "--provider") {
      args.provider = argv[index + 1] || args.provider;
      index += 1;
    } else if (item.startsWith("--provider=")) {
      args.provider = item.slice("--provider=".length) || args.provider;
    }
  }
  return args;
}

function safeTaskId(value) {
  const text = String(value || "").trim();
  return /^[a-zA-Z0-9_-]+$/.test(text) ? text : "";
}

function taskFileFor(taskId) {
  const safeId = safeTaskId(taskId);
  if (!safeId) return "";
  return path.resolve(TASK_ROOT, `feishu_task_${safeId}.json`);
}

function taskIdOf(task) {
  return String(task && (task.task_id || task.taskId || task.id) || "").trim();
}

function promptTextOf(task) {
  return String(task && (task.input_prompt || task.prompt || task.user_request || task.raw_input) || "").trim();
}

function manualGateStatusOf(task) {
  const gate = task && task.manual_gate && typeof task.manual_gate === "object" ? task.manual_gate : {};
  return String(gate.status || "").toLowerCase();
}

function requestedOutputCount(task) {
  const expected = task && task.expected_outputs && typeof task.expected_outputs === "object" ? task.expected_outputs : {};
  const value = task && (task.output_count ?? task.count ?? task.n ?? expected.images ?? PHASE_TEST_MAX_OUTPUTS);
  const count = Number(value);
  return Number.isFinite(count) ? count : PHASE_TEST_MAX_OUTPUTS;
}

function retryCountOf(task) {
  const safety = task && task.safety && typeof task.safety === "object" ? task.safety : {};
  const policy = task && task.retry_policy && typeof task.retry_policy === "object" ? task.retry_policy : {};
  const value = task && (task.retry_count ?? safety.retry_count ?? policy.retry_count ?? 0);
  const count = Number(value);
  return Number.isFinite(count) ? Math.max(0, count) : 0;
}

function autoRetryOf(task) {
  const safety = task && task.safety && typeof task.safety === "object" ? task.safety : {};
  const policy = task && task.retry_policy && typeof task.retry_policy === "object" ? task.retry_policy : {};
  return task?.auto_retry === true || safety.auto_retry === true || policy.auto_retry === true;
}

function hasFallbackProviderSignal(task) {
  if (!task || typeof task !== "object") return false;
  if (task.fallback_provider === true || task.fallbackProvider === true) return true;
  if (task.allow_fallback_provider === true || task.allowFallbackProvider === true) return true;
  if (task.use_fallback_provider === true || task.useFallbackProvider === true) return true;
  const mode = String(task.provider_mode || task.providerMode || "").toLowerCase();
  if (mode.includes("fallback")) return true;
  const providers = task.provider_sequence || task.providerSequence || task.providers;
  return Array.isArray(providers) && providers.length > 1;
}

function booleanFlagOf(task, key) {
  const safety = task && task.safety && typeof task.safety === "object" ? task.safety : {};
  return task?.[key] === true || safety[key] === true;
}

function statusApprovedForRealRun(task) {
  return String(task && task.status || "").toLowerCase() === "approved";
}

function providerCallCountOf(task) {
  if (!task || typeof task !== "object") return 0;
  const execution = task.execution && typeof task.execution === "object" ? task.execution : {};
  const result = task.result && typeof task.result === "object" ? task.result : {};
  const adapter = task.adapter_result && typeof task.adapter_result === "object" ? task.adapter_result : {};
  const value = task.provider_call_count ?? execution.provider_call_count ?? result.provider_call_count ?? adapter.provider_call_count ?? 0;
  const count = Number(value);
  return Number.isFinite(count) ? Math.max(0, count) : 0;
}

function taskAlreadyProcessed(task) {
  if (!task || typeof task !== "object") return false;
  const status = String(task.status || "").toLowerCase();
  const finalStatus = String(task.final_status || "").toLowerCase();
  const execution = task.execution && typeof task.execution === "object" ? task.execution : {};
  const executionStatus = String(execution.status || "").toLowerCase();
  const result = task.result && typeof task.result === "object" ? task.result : {};
  const resultStatus = String(result.final_status || result.status || "").toLowerCase();
  if (["running", "success"].includes(status)) return true;
  if (["running", "success"].includes(finalStatus)) return true;
  if (["running", "success"].includes(executionStatus)) return true;
  if (["success"].includes(resultStatus)) return true;
  return providerCallCountOf(task) > 0;
}

function validatePhase19A2(task, options = {}) {
  const errors = [];
  const maxOutputs = Number(options.maxOutputs || PHASE_TEST_MAX_OUTPUTS);
  if (String(task && task.source || "").toLowerCase() !== "feishu") errors.push("source_not_feishu");
  if (String(task && task.task_type || "").toLowerCase() !== "image_generation") errors.push("task_type_not_image_generation");
  if (manualGateStatusOf(task) !== "approved") errors.push("manual_gate_not_approved");
  if (!statusApprovedForRealRun(task)) errors.push("status_not_approved_for_real_run");
  if (taskAlreadyProcessed(task)) errors.push("task_already_processed");
  if (requestedOutputCount(task) !== PHASE_TEST_MAX_OUTPUTS) errors.push("output_count_not_phase_test_limit");
  if (maxOutputs !== PHASE_TEST_MAX_OUTPUTS) errors.push("max_outputs_not_phase_test_limit");
  if (booleanFlagOf(task, "batch")) errors.push("batch_not_allowed");
  if (booleanFlagOf(task, "video")) errors.push("video_not_allowed");
  if (hasFallbackProviderSignal(task)) errors.push("fallback_provider_not_allowed");
  if (autoRetryOf(task)) errors.push("auto_retry_must_be_false");
  if (retryCountOf(task) !== 0) errors.push("retry_count_must_be_0");
  if (options.approve !== true) errors.push("approve_flag_missing");
  if (options.realRun !== true) errors.push("real_run_flag_missing");
  if (options.confirmRealRun !== true) errors.push("env_confirm_missing");
  return { ok: errors.length === 0, errors: Array.from(new Set(errors)) };
}

function previewFor(task, options = {}) {
  const validation = validatePhase19A2(task, options);
  return {
    title: "Feishu Image Real-run Preview",
    task_id: taskIdOf(task),
    source: String(task && task.source || ""),
    task_type: String(task && task.task_type || ""),
    current_status: String(task && task.status || ""),
    manual_gate: manualGateStatusOf(task) || "missing",
    approve_flag: options.approve === true,
    real_run_flag: options.realRun === true,
    env_confirm: options.confirmRealRun === true,
    provider_call: validation.ok ? "yes" : "no",
    phase_test_max_outputs: PHASE_TEST_MAX_OUTPUTS,
    test_boundary_note: PREVIEW_TEST_BOUNDARY_NOTE,
    auto_retry: false,
    retry_count: retryCountOf(task),
    batch: booleanFlagOf(task, "batch"),
    video: booleanFlagOf(task, "video"),
    fallback_provider: hasFallbackProviderSignal(task),
    safe_to_execute: validation.ok,
    block_reasons: validation.errors,
  };
}

function providerStatus(providerResult) {
  if (providerResult && providerResult.ok === true && providerResult.imagePath) {
    return { finalStatus: "success", providerResult: "success", failureSummary: null, generatedImageCount: 1 };
  }
  const failureType = String(providerResult && providerResult.failureType || "").toLowerCase();
  if (failureType.includes("timeout")) {
    return { finalStatus: "failed", providerResult: "timeout", failureSummary: "provider_timeout", generatedImageCount: 0 };
  }
  if (failureType.includes("error")) {
    return { finalStatus: "failed", providerResult: "error", failureSummary: "provider_error", generatedImageCount: 0 };
  }
  return { finalStatus: "failed", providerResult: "failed", failureSummary: "provider_failed", generatedImageCount: 0 };
}

function baseResultFields(task, status, finishedAt) {
  return {
    phase: "19A-2",
    task_id: taskIdOf(task),
    source: "feishu",
    task_type: "image_generation",
    run_mode: "manual_approved_real_run",
    final_status: status.finalStatus,
    provider_result: status.providerResult,
    failure_summary: status.failureSummary,
    generated_image_count: Math.min(status.generatedImageCount, PHASE_TEST_MAX_OUTPUTS),
    output_count: PHASE_TEST_MAX_OUTPUTS,
    phase_test_max_outputs: PHASE_TEST_MAX_OUTPUTS,
    phase_test_limit_note: PHASE_TEST_LIMIT_NOTE,
    provider_call_count: 1,
    auto_retry: false,
    retry_count: 0,
    was_retried: false,
    fallback_provider: false,
    batch: false,
    video: false,
    completed_at: status.finalStatus === "success" ? finishedAt : null,
    failed_at: status.finalStatus === "failed" ? finishedAt : null,
  };
}

function buildResult(task, status, finishedAt) {
  return {
    schema_version: "phase_19a2_feishu_image_real_run_result",
    ...baseResultFields(task, status, finishedAt),
    status: status.finalStatus,
  };
}

function buildAdapterResult(task, status, finishedAt) {
  const imageCount = Math.min(status.generatedImageCount, PHASE_TEST_MAX_OUTPUTS);
  return {
    schema_version: "phase_19a2_feishu_image_adapter_result",
    adapter: "phase_19a2_manual_gate_real_run_bridge",
    ok: status.finalStatus === "success",
    status: status.finalStatus,
    standardized_at: finishedAt,
    ...baseResultFields(task, status, finishedAt),
    safe_outputs: {
      image_count: imageCount,
      images: imageCount > 0 ? ["phase19a2_safe_image_001"] : [],
    },
  };
}

function appendSafeEvent(list, event) {
  const existing = Array.isArray(list) ? list : [];
  return existing.concat(event);
}

function safeFailureHistory(task, status, finishedAt) {
  if (status.finalStatus !== "failed") return Array.isArray(task.failure_history) ? task.failure_history : [];
  return appendSafeEvent(task.failure_history, {
    phase: "19A-2",
    stage: "manual_approved_feishu_image_real_run",
    failure_summary: status.failureSummary,
    provider_result: status.providerResult,
    provider_call_count: 1,
    generated_image_count: 0,
    auto_retry: false,
    retry_count: 0,
    was_retried: false,
    fallback_provider: false,
    batch: false,
    video: false,
    phase_test_max_outputs: PHASE_TEST_MAX_OUTPUTS,
    phase_test_limit_note: PHASE_TEST_LIMIT_NOTE,
    recorded_at: finishedAt,
  });
}

function assertNoSensitiveText(label, value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const lowered = text.toLowerCase();
  const forbidden = [
    "api_key",
    "access_token",
    "provider_secret",
    "provider_raw",
    "app_secret",
    "authorization",
    "bearer",
    " token",
    "secret",
    "output_dir",
    "task_file",
    "raw_response",
    "provider raw",
    "logs/traces.jsonl",
  ];
  for (const marker of forbidden) {
    if (lowered.includes(marker)) throw new Error(`${label} leaked ${marker}`);
  }
  if (/[a-zA-Z]:[\\/]/.test(text)) throw new Error(`${label} leaked local absolute path`);
}

function runSingleImageBridge(inputPath) {
  return new Promise((resolve) => {
    let output = "";
    let finished = false;
    const child = spawn("python", [SINGLE_IMAGE_BRIDGE, inputPath], {
      cwd: ROOT,
      env: process.env,
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      child.kill();
      resolve({ ok: false, failureType: "timeout" });
    }, PROVIDER_TIMEOUT_MS);
    child.stdout.on("data", (chunk) => {
      output += chunk.toString("utf8");
      if (output.length > 16384) output = output.slice(-16384);
    });
    child.on("error", () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({ ok: false, failureType: "provider_failed" });
    });
    child.on("close", () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try {
        resolve(JSON.parse(output || "{}"));
      } catch (_error) {
        resolve({ ok: false, failureType: "provider_failed" });
      }
    });
  });
}

async function defaultProviderRunner(task, runRoot, options = {}) {
  const generatedRoot = path.resolve(runRoot, "generated");
  const inputPath = path.resolve(runRoot, "single_image_input.json");
  await fsp.mkdir(generatedRoot, { recursive: true });
  await writeJson(inputPath, {
    taskId: taskIdOf(task),
    prompt: promptTextOf(task),
    modelLabel: "phase_19a2_feishu_image_real_run_bridge",
    ratio: task.aspect_ratio || "16:9",
    provider: options.provider || "apimart",
    outputDir: generatedRoot,
    taskDir: runRoot,
  });
  return runSingleImageBridge(inputPath);
}

function runtimeName(timestamp) {
  return `phase19a2_${timestamp.replace(/[-:.TZ]/g, "").slice(0, 14)}`;
}

async function performPhase19A2RealRun(taskFile, options = {}) {
  const task = readJson(taskFile);
  const preview = previewFor(task, {
    approve: options.approve === true,
    realRun: options.realRun === true,
    confirmRealRun: options.confirmRealRun === true,
    maxOutputs: options.maxOutputs || PHASE_TEST_MAX_OUTPUTS,
  });
  assertNoSensitiveText("phase19a2_preview", preview);
  if (!preview.safe_to_execute) {
    return {
      ok: false,
      mode: "blocked",
      preview,
      provider_called: false,
      provider_call_count: 0,
      failure_summary: preview.block_reasons[0] || "blocked_by_preflight",
    };
  }

  const taskId = taskIdOf(task);
  const startedAt = options.now || new Date().toISOString();
  const runRoot = path.resolve(options.runtimeRoot || RUNTIME_ROOT, taskId, runtimeName(startedAt));
  const safeRunRoot = path.resolve(options.safeRunRoot || SAFE_RUN_ROOT, taskId);
  const startedEvent = {
    phase: "19A-2",
    event: "manual_gate_real_run_started",
    at: startedAt,
    source: "feishu",
    task_type: "image_generation",
    provider_call_count: 0,
    phase_test_max_outputs: PHASE_TEST_MAX_OUTPUTS,
    phase_test_limit_note: PHASE_TEST_LIMIT_NOTE,
    auto_retry: false,
    retry_count: 0,
    was_retried: false,
    fallback_provider: false,
    batch: false,
    video: false,
  };
  task.status = "running";
  task.execution = {
    status: "running",
    run_mode: "manual_approved_real_run",
    provider_call_count: 0,
    phase_test_max_outputs: PHASE_TEST_MAX_OUTPUTS,
    auto_retry: false,
    retry_count: 0,
  };
  task.execution_log = appendSafeEvent(task.execution_log, startedEvent);
  task.auto_retry = false;
  task.retry_count = 0;
  task.was_retried = false;
  task.fallback_provider = false;
  task.batch = false;
  task.video = false;
  await writeJson(taskFile, task);

  const providerRunner = options.providerRunner || defaultProviderRunner;
  let rawProviderResult;
  try {
    rawProviderResult = await providerRunner(task, runRoot, options);
  } catch (_error) {
    rawProviderResult = { ok: false, failureType: "provider_error" };
  }

  const finishedAt = options.finishedAt || new Date().toISOString();
  const status = providerStatus(rawProviderResult);
  const result = buildResult(task, status, finishedAt);
  const adapterResult = buildAdapterResult(task, status, finishedAt);
  const finishedEvent = {
    phase: "19A-2",
    event: status.finalStatus === "success" ? "manual_gate_real_run_success" : "manual_gate_real_run_failed",
    at: finishedAt,
    final_status: status.finalStatus,
    provider_result: status.providerResult,
    failure_summary: status.failureSummary,
    provider_call_count: 1,
    generated_image_count: Math.min(status.generatedImageCount, PHASE_TEST_MAX_OUTPUTS),
    phase_test_max_outputs: PHASE_TEST_MAX_OUTPUTS,
    phase_test_limit_note: PHASE_TEST_LIMIT_NOTE,
    auto_retry: false,
    retry_count: 0,
    was_retried: false,
    fallback_provider: false,
    batch: false,
    video: false,
  };
  const executionLog = appendSafeEvent(task.execution_log, finishedEvent);
  const failureHistory = safeFailureHistory(task, status, finishedAt);
  assertNoSensitiveText("phase19a2_result", result);
  assertNoSensitiveText("phase19a2_adapter_result", adapterResult);
  assertNoSensitiveText("phase19a2_execution_log", executionLog);
  assertNoSensitiveText("phase19a2_failure_history", failureHistory);

  await writeJson(path.resolve(safeRunRoot, "result.json"), result);
  await writeJson(path.resolve(safeRunRoot, "adapter_result.json"), adapterResult);
  await writeJson(path.resolve(safeRunRoot, "execution_log.json"), executionLog);
  if (status.finalStatus === "failed") {
    await writeJson(path.resolve(safeRunRoot, "failure_history.json"), failureHistory);
  }

  task.status = status.finalStatus;
  task.final_status = status.finalStatus;
  task.result = result;
  task.adapter_result = adapterResult;
  task.execution_log = executionLog;
  task.failure_history = failureHistory;
  task.execution = {
    status: status.finalStatus,
    run_mode: "manual_approved_real_run",
    provider_call_count: 1,
    generated_image_count: Math.min(status.generatedImageCount, PHASE_TEST_MAX_OUTPUTS),
    phase_test_max_outputs: PHASE_TEST_MAX_OUTPUTS,
    phase_test_limit_note: PHASE_TEST_LIMIT_NOTE,
    auto_retry: false,
    retry_count: 0,
    was_retried: false,
    fallback_provider: false,
    batch: false,
    video: false,
  };
  task.auto_retry = false;
  task.retry_count = 0;
  task.was_retried = false;
  task.fallback_provider = false;
  task.batch = false;
  task.video = false;
  await writeJson(taskFile, task);

  return {
    ok: status.finalStatus === "success",
    mode: "executed",
    task_id: taskId,
    preview,
    provider_called: true,
    provider_call_count: 1,
    provider_result: status.providerResult,
    final_status: status.finalStatus,
    generated_image_count: Math.min(status.generatedImageCount, PHASE_TEST_MAX_OUTPUTS),
    output_count: PHASE_TEST_MAX_OUTPUTS,
    phase_test_max_outputs: PHASE_TEST_MAX_OUTPUTS,
    phase_test_limit_note: PHASE_TEST_LIMIT_NOTE,
    auto_retry: false,
    retry_count: 0,
    was_retried: false,
    fallback_provider: false,
    batch: false,
    video: false,
    result,
    adapter_result: adapterResult,
    failure_summary: status.failureSummary,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const taskFile = args.taskFile
    ? path.resolve(ROOT, args.taskFile)
    : taskFileFor(args.taskId);
  if (!taskFile || !fs.existsSync(taskFile)) {
    console.error("phase19a2: task file not found");
    process.exit(2);
  }
  const result = await performPhase19A2RealRun(taskFile, {
    approve: args.approve,
    realRun: args.realRun,
    maxOutputs: args.maxOutputs,
    confirmRealRun: String(process.env[CONFIRM_ENV] || "").toLowerCase() === "true",
    provider: args.provider,
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (result.mode === "blocked") process.exit(1);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error && error.message ? error.message : error);
    process.exit(1);
  });
}

module.exports = {
  CONFIRM_ENV,
  PHASE_TEST_MAX_OUTPUTS,
  PHASE_TEST_LIMIT_NOTE,
  PREVIEW_TEST_BOUNDARY_NOTE,
  assertNoSensitiveText,
  parseArgs,
  performPhase19A2RealRun,
  previewFor,
  validatePhase19A2,
};
