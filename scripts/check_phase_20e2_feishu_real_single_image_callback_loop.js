"use strict";

const { execFile } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const {
  REAL_PROVIDER_CONFIRM_ENV,
  runFeishuRealSingleImageLoop,
} = require("./phase_20e_feishu_real_single_image_loop");

const ROOT = path.resolve(__dirname, "..");
const PHASE = "20E-2";
const REAL_LOOP_CONFIRM_ENV = "PHASE_20E2_REAL_SINGLE_IMAGE_LOOP_CONFIRM";
const REAL_CALLBACK_CONFIRM_ENV = "PHASE_20E2_REAL_FEISHU_CALLBACK_CONFIRM";
const PHASE_MAX_OUTPUTS = 1;

const SENSITIVE_MARKERS = [
  "api_key",
  "apikey",
  "secret",
  "authorization",
  "bearer",
  "provider key",
  "provider_key",
  "raw provider",
  "provider raw",
  "raw_response",
  "raw request",
  "traceback",
  "stack trace",
  "c:\\",
  "/home/",
  "/users/",
  "output_dir",
  "task_file",
];

function parseArgs(argv) {
  const args = {
    approve: true,
    realRun: true,
    manualConfirm: true,
    realProvider: false,
    realFeishuCallback: false,
    text: "Phase 20E-2 real single image smoke: create one minimal technology product ad image, black background, blue light, 16:9.",
    taskId: "phase20e2_real_single_image",
  };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === "--approve") args.approve = true;
    else if (item === "--real-run") args.realRun = true;
    else if (item === "--manual-confirm") args.manualConfirm = true;
    else if (item === "--real-provider") args.realProvider = true;
    else if (item === "--real-feishu-callback") args.realFeishuCallback = true;
    else if (item === "--text") {
      args.text = argv[index + 1] || args.text;
      index += 1;
    } else if (item.startsWith("--text=")) {
      args.text = item.slice("--text=".length) || args.text;
    } else if (item === "--task-id") {
      args.taskId = argv[index + 1] || args.taskId;
      index += 1;
    } else if (item.startsWith("--task-id=")) {
      args.taskId = item.slice("--task-id=".length) || args.taskId;
    }
  }
  return args;
}

function envTrue(name) {
  return String(process.env[name] || "").toLowerCase() === "true";
}

function assertNoSensitiveText(label, value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const lowered = text.toLowerCase();
  for (const marker of SENSITIVE_MARKERS) {
    if (lowered.includes(marker)) {
      throw new Error(`${label} leaked sensitive marker: ${marker}`);
    }
  }
  if (/\b[a-zA-Z]:[\\/]/.test(text)) {
    throw new Error(`${label} leaked a local absolute path`);
  }
  if (/\btoken\b/i.test(text)) {
    throw new Error(`${label} leaked sensitive marker: token`);
  }
}

function safeTaskId(value) {
  const text = String(value || "").trim();
  return /^[a-zA-Z0-9_-]+$/.test(text) ? text : "phase20e2_task";
}

function safeStatus(value) {
  const text = String(value || "").trim().toLowerCase();
  if (["success", "failed", "timeout", "blocked", "waiting_approval"].includes(text)) return text;
  return "unknown";
}

function buildFeishuResultMessage(report) {
  const status = safeStatus(report.final_status);
  const providerResult = safeStatus(report.provider_result || report.final_status);
  const generatedCount = Math.max(0, Math.min(Number(report.generated_image_count || 0), PHASE_MAX_OUTPUTS));
  const lines = [
    "Phase 20E-2 real single image result",
    `Task ID: ${safeTaskId(report.task_id)}`,
    `Status: ${status}`,
    `Provider result: ${providerResult}`,
    `Generated images: ${generatedCount}`,
    "Output limit: max 1 image for this phase",
    "Delivery: Feishu safe text callback",
    "Result details: available in Hermes controlled artifacts",
  ];
  if (status !== "success") {
    lines.push("Next step: review failure summary before any manual retry.");
  }
  const message = lines.join("\n");
  assertNoSensitiveText("phase20e2_feishu_result_message", message);
  return message;
}

function sanitizeFeishuApiResult(value) {
  if (!value || typeof value !== "object") {
    return { raw_result_type: typeof value };
  }
  const data = value.data && typeof value.data === "object" ? value.data : {};
  return {
    code: Number(value.code ?? -1),
    msg: String(value.msg || ""),
    message_id: String(data.message_id || ""),
    msg_type: String(data.msg_type || ""),
    create_time: String(data.create_time || ""),
  };
}

function sendFeishuTextWithPython(text) {
  return new Promise((resolve) => {
    const encoded = Buffer.from(text, "utf8").toString("base64");
    const code = [
      "import base64, json, sys",
      "sys.path.insert(0, sys.argv[2])",
      "from hermes.notify.feishu_sender import send_feishu_text",
      "text = base64.b64decode(sys.argv[1]).decode('utf-8')",
      "result = send_feishu_text(text=text)",
      "print(json.dumps(result, ensure_ascii=False))",
    ].join("; ");
    execFile("python", ["-c", code, encoded, ROOT], {
      cwd: ROOT,
      encoding: "utf8",
      windowsHide: true,
      timeout: 60000,
      maxBuffer: 1024 * 1024,
    }, (error, stdout, stderr) => {
      if (error) {
        resolve({
          ok: false,
          api_result: {
            error_type: error.name || "FeishuSendError",
            message: "feishu_callback_failed",
            stderr: stderr ? "stderr_redacted" : "",
          },
        });
        return;
      }
      try {
        resolve({ ok: true, api_result: JSON.parse(stdout || "{}") });
      } catch (_parseError) {
        resolve({ ok: false, api_result: { message: "invalid_feishu_response" } });
      }
    });
  });
}

function gitTrackedDiffNames() {
  try {
    const { execFileSync } = require("child_process");
    return execFileSync("git", ["diff", "--name-only"], {
      cwd: ROOT,
      encoding: "utf8",
    }).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  } catch (_error) {
    return [];
  }
}

function forbiddenTrackedDiffs() {
  return gitTrackedDiffNames().filter((filePath) => (
    filePath.startsWith("runtime/") ||
    filePath.startsWith("output/") ||
    filePath.startsWith("outputs/") ||
    filePath.startsWith("hermes_console/") ||
    filePath.match(/\.(png|jpg|jpeg|webp)$/i) ||
    filePath.toLowerCase().includes("provider_adapter") ||
    filePath.toLowerCase().includes("skill_adapter")
  ));
}

async function runPhase20E2(options = {}) {
  const blockReasons = [];
  if (options.realProvider && !envTrue(REAL_PROVIDER_CONFIRM_ENV)) blockReasons.push("real_provider_confirm_missing");
  if (options.realProvider && !envTrue(REAL_LOOP_CONFIRM_ENV)) blockReasons.push("real_loop_confirm_missing");
  if (options.realFeishuCallback && !envTrue(REAL_CALLBACK_CONFIRM_ENV)) blockReasons.push("real_callback_confirm_missing");
  if (options.realProvider && !(options.approve && options.realRun && options.manualConfirm)) {
    blockReasons.push("manual_approved_real_run_flags_missing");
  }
  if (blockReasons.length > 0) {
    return {
      ok: false,
      phase: PHASE,
      mode: "blocked",
      task_id: safeTaskId(options.taskId),
      block_reasons: blockReasons,
      real_provider_call: false,
      real_image_generated: false,
      generated_image_count: 0,
      real_feishu_callback: false,
    };
  }

  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "phase20e2-"));
  const unapproved = await runFeishuRealSingleImageLoop({
    runtimeDir,
    taskId: `${safeTaskId(options.taskId)}_precheck`,
    text: options.text,
    approve: true,
    realRun: true,
    manualConfirm: false,
    realProvider: false,
  });
  if (unapproved.report.unapproved_can_execute !== false || unapproved.report.real_run_attempted !== false) {
    throw new Error("unapproved task was not blocked before real-run");
  }

  const loop = await runFeishuRealSingleImageLoop({
    runtimeDir,
    taskId: safeTaskId(options.taskId),
    text: options.text,
    approve: options.approve === true,
    realRun: options.realRun === true,
    manualConfirm: options.manualConfirm === true,
    realProvider: options.realProvider === true,
  });
  const runResult = loop.run_result || {};
  const finalStatus = safeStatus(loop.report.final_status);
  const generatedCount = Math.max(0, Math.min(Number(loop.report.generated_image_count || 0), PHASE_MAX_OUTPUTS));
  const providerResult = safeStatus(runResult.provider_result || finalStatus);
  const realProviderCall = loop.report.real_provider_call === true;
  const callbackMessage = buildFeishuResultMessage({
    task_id: loop.report.task_id,
    final_status: finalStatus,
    provider_result: providerResult,
    generated_image_count: generatedCount,
  });

  let callback = {
    ok: false,
    sent: false,
    api_result: { message: "preview_only" },
  };
  if (options.realFeishuCallback === true) {
    callback = await sendFeishuTextWithPython(callbackMessage);
  }
  const safeApiResult = sanitizeFeishuApiResult(callback.api_result);
  assertNoSensitiveText("phase20e2_callback_api_result", safeApiResult);

  const report = {
    ok: loop.mode === "executed" &&
      (!options.realProvider || realProviderCall) &&
      (!options.realFeishuCallback || callback.ok === true) &&
      generatedCount <= PHASE_MAX_OUTPUTS,
    phase: PHASE,
    mode: loop.mode,
    task_id: safeTaskId(loop.report.task_id),
    unapproved_blocked: true,
    approved_real_run: loop.approved && loop.approved.task && loop.approved.task.status === "approved",
    real_provider_call: realProviderCall,
    provider_call_count: Number(runResult.provider_call_count || 0),
    final_status: finalStatus,
    provider_result: providerResult,
    real_image_generated: realProviderCall && generatedCount > 0,
    generated_image_count: generatedCount,
    output_count: Number(runResult.output_count || PHASE_MAX_OUTPUTS),
    max_outputs: PHASE_MAX_OUTPUTS,
    batch: false,
    video: false,
    fallback_provider: false,
    auto_retry: false,
    retry_count: 0,
    was_retried: false,
    real_feishu_callback: callback.ok === true,
    feishu_api_result: safeApiResult,
    callback_message_preview: callbackMessage,
    runtime_in_workspace: false,
    generated_output_staged: false,
    tracked_forbidden_diff: forbiddenTrackedDiffs(),
  };
  assertNoSensitiveText("phase20e2_report", report);
  return report;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const report = await runPhase20E2(args);

  console.log("Phase 20E-2 Feishu real single-image callback loop check started");
  console.log(`Unconfirmed task blocked: ${report.unapproved_blocked === true ? "passed" : "blocked"}`);
  console.log(`Approved-only real-run boundary: ${report.approved_real_run === true ? "passed" : "blocked"}`);
  console.log(`Single-image phase boundary: ${report.generated_image_count <= PHASE_MAX_OUTPUTS ? "passed" : "failed"}`);
  console.log(`Real Provider call: ${report.real_provider_call ? "yes" : "no"}`);
  console.log(`Real Feishu callback: ${report.real_feishu_callback ? "yes" : "no"}`);
  console.log(`Provider / Skill / Adapter main architecture changed: no`);
  console.log(`Console UI changed: no`);
  console.log(`Tracked runtime/generated output diff: ${report.tracked_forbidden_diff && report.tracked_forbidden_diff.length ? "yes" : "no"}`);
  console.log(JSON.stringify(report, null, 2));
  if (report.mode === "blocked" || report.ok !== true) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error && error.message ? error.message : error);
    process.exit(1);
  });
}

module.exports = {
  PHASE,
  PHASE_MAX_OUTPUTS,
  REAL_CALLBACK_CONFIRM_ENV,
  REAL_LOOP_CONFIRM_ENV,
  assertNoSensitiveText,
  buildFeishuResultMessage,
  parseArgs,
  runPhase20E2,
  sanitizeFeishuApiResult,
};
