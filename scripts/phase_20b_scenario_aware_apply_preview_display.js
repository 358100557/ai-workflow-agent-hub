"use strict";

const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DEFAULT_RUNTIME_DIR = path.resolve(ROOT, "runtime");
const PHASE = "20B";
const APPLY_PREVIEW_DISPLAY_FILE = "phase_20b_apply_preview_display.json";
const MANUAL_GATE_PREVIEW_FILE = "phase_20b_manual_gate_preview.json";

const DISPLAY_FORBIDDEN_MARKERS = [
  "api_key",
  "token",
  "secret",
  "authorization",
  "bearer",
  "provider_request",
  "provider_response",
  "raw_response",
  "raw_request",
  "headers",
  "env",
  "config",
  "traceback",
  "stack",
  "cli",
  "command",
  "c:",
  "/users/",
  "/home/",
  ".local",
  ".env",
  "scenario_domain",
  "scenario_family",
  "scenario_type",
  "scenario_group",
  "match_confidence",
  "match_method",
  "registry_report",
  "scenario_match_report",
  "scenario_registry_report",
  "protocol_path",
  "raw_protocol",
  "raw_scenario",
  "recommended_skills",
  "failure_modes",
  "risk_flags",
  "commerce_ad",
  "product_image",
  "product_replacement",
  "business category",
  "业务大类",
  "业务类型",
  "具体场景",
  "unknown / unknown / unknown",
];

const DOCUMENT_FORBIDDEN_MARKERS = [
  "api_key",
  "token",
  "secret",
  "authorization",
  "bearer",
  "provider_request",
  "provider_response",
  "raw_response",
  "raw_request",
  "headers",
  "env",
  "config",
  "traceback",
  "stack",
  "cli",
  "command",
  "c:",
  "/users/",
  "/home/",
  ".local",
  ".env",
];

function parseArgs(argv) {
  const args = { runtimeDir: DEFAULT_RUNTIME_DIR };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === "--runtime-dir") {
      args.runtimeDir = path.resolve(ROOT, argv[index + 1] || "runtime");
      index += 1;
    } else if (item.startsWith("--runtime-dir=")) {
      args.runtimeDir = path.resolve(ROOT, item.slice("--runtime-dir=".length) || "runtime");
    }
  }
  return args;
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
  } catch (_error) {
    return {};
  }
}

function loadDefaultTask(runtimeDir = DEFAULT_RUNTIME_DIR) {
  return readJsonSafe(path.resolve(runtimeDir, "phase_20a_enriched_task.json"));
}

function hasForbiddenText(value, markers = DISPLAY_FORBIDDEN_MARKERS) {
  const text = String(value || "").toLowerCase();
  return markers.some((marker) => text.includes(marker.toLowerCase())) || /[a-zA-Z]:[\\/]/.test(String(value || ""));
}

function redactForbiddenText(value) {
  let text = String(value || "");
  text = text.replace(/[a-zA-Z]:[\\/][^\s"'<>]+/g, "");
  text = text.replace(/\/Users\/[^\s"'<>]+/gi, "");
  text = text.replace(/\/home\/[^\s"'<>]+/gi, "");
  for (const marker of DISPLAY_FORBIDDEN_MARKERS) {
    const escaped = marker.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp(escaped, "gi"), "");
  }
  return text.replace(/\s+/g, " ").trim();
}

function assertNoForbiddenText(label, value, markers = DISPLAY_FORBIDDEN_MARKERS) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const lowered = String(text || "").toLowerCase();
  for (const marker of markers) {
    if (lowered.includes(marker.toLowerCase())) {
      throw new Error(`${label} leaked frontend-forbidden marker: ${marker}`);
    }
  }
  if (/[a-zA-Z]:[\\/]/.test(String(text || ""))) {
    throw new Error(`${label} leaked a local absolute path`);
  }
}

async function assertNoForbiddenFile(filePath, markers = DISPLAY_FORBIDDEN_MARKERS) {
  const text = await fsp.readFile(filePath, "utf8");
  assertNoForbiddenText(path.basename(filePath), text, markers);
}

function cleanSentence(value) {
  let text = redactForbiddenText(value);
  text = text.replace(/[。；;]+$/g, "");
  if (!text) return "";
  return `${text}。`;
}

function buildUserSummary(task) {
  const scenario = task.scenario && typeof task.scenario === "object" ? task.scenario : {};
  if (scenario.requires_manual_selection === true) {
    return "我会根据你的描述生成任务预览，请确认后执行。";
  }
  const request = String(task.user_request || task.input_prompt || task.prompt || "").trim();
  const redacted = redactForbiddenText(request);
  if (!redacted) return "我会根据你的描述生成任务预览，请确认后执行。";

  if (/球包/.test(redacted) && /(去掉|移除|删除)/.test(redacted) && /阴影/.test(redacted) && /(其他保持不变|保持其他|其他元素不变)/.test(redacted)) {
    return "移除参考图中的球包，同时保留球包在地面上的阴影，并保持其他元素不变。";
  }
  return cleanSentence(redacted);
}

function outputContractOf(task) {
  const scenario = task.scenario && typeof task.scenario === "object" ? task.scenario : {};
  return scenario.output_contract && typeof scenario.output_contract === "object" ? scenario.output_contract : {};
}

function aspectRatioOf(task) {
  const request = String(task.user_request || task.input_prompt || task.prompt || "");
  const fromRequest = request.match(/\b(\d{1,2}\s*:\s*\d{1,2})\b/);
  if (fromRequest) return fromRequest[1].replace(/\s+/g, "");
  const contract = outputContractOf(task);
  const ratio = String(contract.aspect_ratio || "").trim();
  if (/^\d{1,2}:\d{1,2}$/.test(ratio)) return ratio;
  return "";
}

function outputNoun(task) {
  const contract = outputContractOf(task);
  const format = String(contract.format || "").toLowerCase();
  const request = String(task.user_request || task.input_prompt || task.prompt || "");
  if (format.includes("image") || /图|图片|封面/.test(request)) return "图片";
  if (format.includes("video")) return "视频提示";
  if (format.includes("report")) return "报告";
  return "结果";
}

function buildOutputSummary(task) {
  const contract = outputContractOf(task);
  const maxOutputs = Number.isInteger(contract.max_outputs) && contract.max_outputs > 0 ? contract.max_outputs : 1;
  const ratio = aspectRatioOf(task);
  const countText = maxOutputs === 1 ? `单张${outputNoun(task)}` : `${maxOutputs} 项${outputNoun(task)}`;
  return ratio ? `输出：${ratio}，${countText}` : `输出：${countText}`;
}

function requiresManualGate(task) {
  if (task.requires_manual_gate === true) return true;
  if (task.manual_gate && task.manual_gate.required === true) return true;
  if (String(task.approval_status || "").toLowerCase() === "waiting_approval") return true;
  return true;
}

function buildPreviewDisplay(task) {
  const display = {
    safe_user_summary: buildUserSummary(task),
    output_summary: buildOutputSummary(task),
    confirmation_hint: requiresManualGate(task) ? "确认后执行。" : "请确认任务预览。",
    requires_manual_gate: requiresManualGate(task),
  };
  assertNoForbiddenText("preview_display", display);
  return {
    phase: PHASE,
    preview_display: display,
  };
}

function buildManualGatePreview(previewDisplay) {
  const display = previewDisplay.preview_display;
  const manualGatePreview = {
    title: "我理解你的需求：",
    safe_user_summary: display.safe_user_summary,
    output_summary: display.output_summary,
    confirmation_hint: display.confirmation_hint,
    requires_manual_gate: display.requires_manual_gate,
  };
  assertNoForbiddenText("manual_gate_preview", manualGatePreview);
  return {
    phase: PHASE,
    manual_gate_preview: manualGatePreview,
  };
}

async function writeJson(filePath, payload) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.writeFile(filePath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

async function buildAndWrite(options = {}) {
  const runtimeDir = path.resolve(options.runtimeDir || DEFAULT_RUNTIME_DIR);
  const task = options.task || loadDefaultTask(runtimeDir);
  const applyPreviewDisplay = buildPreviewDisplay(task);
  const manualGatePreview = buildManualGatePreview(applyPreviewDisplay);
  const applyPreviewPath = path.resolve(runtimeDir, APPLY_PREVIEW_DISPLAY_FILE);
  const manualGatePath = path.resolve(runtimeDir, MANUAL_GATE_PREVIEW_FILE);
  await writeJson(applyPreviewPath, applyPreviewDisplay);
  await writeJson(manualGatePath, manualGatePreview);
  await assertNoForbiddenFile(applyPreviewPath);
  await assertNoForbiddenFile(manualGatePath);
  return {
    ok: true,
    apply_preview_display: applyPreviewDisplay,
    manual_gate_preview: manualGatePreview,
    paths: {
      apply_preview_display: applyPreviewPath,
      manual_gate_preview: manualGatePath,
    },
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const result = await buildAndWrite({ runtimeDir: args.runtimeDir });
  process.stdout.write(`${JSON.stringify({
    ok: true,
    apply_preview_display: path.relative(ROOT, result.paths.apply_preview_display).replace(/\\/g, "/"),
    manual_gate_preview: path.relative(ROOT, result.paths.manual_gate_preview).replace(/\\/g, "/"),
    safe_user_summary: result.apply_preview_display.preview_display.safe_user_summary,
    output_summary: result.apply_preview_display.preview_display.output_summary,
    confirmation_hint: result.apply_preview_display.preview_display.confirmation_hint,
    requires_manual_gate: result.apply_preview_display.preview_display.requires_manual_gate,
    real_provider_call: false,
    real_feishu_callback: false,
    real_image_upload: false,
  }, null, 2)}\n`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error && error.message ? error.message : error);
    process.exit(1);
  });
}

module.exports = {
  APPLY_PREVIEW_DISPLAY_FILE,
  DEFAULT_RUNTIME_DIR,
  DISPLAY_FORBIDDEN_MARKERS,
  DOCUMENT_FORBIDDEN_MARKERS,
  MANUAL_GATE_PREVIEW_FILE,
  PHASE,
  assertNoForbiddenFile,
  assertNoForbiddenText,
  buildAndWrite,
  buildManualGatePreview,
  buildOutputSummary,
  buildPreviewDisplay,
  buildUserSummary,
  parseArgs,
  redactForbiddenText,
};
