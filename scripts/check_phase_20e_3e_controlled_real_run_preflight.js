"use strict";

const fs = require("fs");
const path = require("path");

const {
  confirmFixtureApplyPreview,
  validateExecutionHandoff,
} = require("./phase_20e_3d_apply_preview_manual_gate_confirm_bridge");

const ROOT = path.resolve(__dirname, "..");
const PHASE = "20E-3E";
const PROVIDER_CAPABILITIES_PATH = path.resolve(ROOT, "hermes_console", "data", "provider_capabilities.json");
const OUTPUT_COUNT_LIMIT = 1;
const SAFE_HANDOFF_EXECUTION_MODES = new Set(["approved_for_handoff", "pending_execution", "dry_run_handoff"]);
const DANGEROUS_EXECUTION_MODES = new Set(["real_run", "auto_run", "direct_execute"]);
const REQUIRED_SCENARIO_FIELDS = ["scenario_group", "scenario_domain", "scenario_family", "scenario_type"];

const SENSITIVE_MARKERS = [
  "api_key",
  "app_secret",
  "authorization",
  "bearer",
  "chat_id",
  "encrypt_key",
  "feishu_encrypt_key",
  "feishu_verification_token",
  "headers",
  "open_id",
  "provider_request",
  "provider_response",
  "raw_request",
  "raw_response",
  "receive_id",
  "secret",
  "signature",
  "tenant_access_token",
  "token",
  "union_id",
  "user_id",
  "webhook",
  ".env",
  ".local",
];

function isObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function normalizeText(value) {
  return String(value || "").replace(/\r/g, " ").replace(/\n/g, " ").replace(/\s+/g, " ").trim();
}

function assertNoSensitiveText(label, value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const lowered = String(text || "").toLowerCase();
  for (const marker of SENSITIVE_MARKERS) {
    if (lowered.includes(marker.toLowerCase())) {
      throw new Error(`${label} leaked sensitive marker: ${marker}`);
    }
  }
  if (/[a-zA-Z]:[\\/]/.test(String(text || ""))) {
    throw new Error(`${label} leaked a local absolute path`);
  }
}

function readJsonFile(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
}

function defaultProviderConfigCheck(options = {}) {
  const registryPath = path.resolve(options.registryPath || PROVIDER_CAPABILITIES_PATH);
  if (options.providerConfigChecked === false) {
    return {
      checked: false,
      available: false,
      capable: false,
      max_output_count: null,
      provider_key_printed: false,
      reason: "provider_preflight_check_missing",
    };
  }

  try {
    const registry = options.providerRegistry || readJsonFile(registryPath);
    const providers = Array.isArray(registry.providers) ? registry.providers : [];
    const provider = providers.find((item) => item && item.provider_id === registry.default_provider_id) || providers[0] || {};
    const capabilities = isObject(provider.capabilities) ? provider.capabilities : {};
    const limits = isObject(provider.limits) ? provider.limits : {};
    const safety = isObject(provider.safety) ? provider.safety : {};
    const capable = provider.enabled === true &&
      capabilities.image_generation === true &&
      capabilities.real_run === true &&
      capabilities.output_count === true &&
      Number(limits.max_output_count || 0) <= OUTPUT_COUNT_LIMIT &&
      safety.requires_manual_gate === true &&
      safety.ui_direct_call_allowed === false &&
      safety.allow_batch_real_run === false &&
      safety.allow_video_real_run === false;
    return {
      checked: true,
      available: true,
      capable,
      max_output_count: Number.isFinite(Number(limits.max_output_count)) ? Number(limits.max_output_count) : null,
      provider_key_printed: false,
      reason: capable ? "" : "provider_not_capable_for_single_image_real_run",
    };
  } catch (_error) {
    return {
      checked: true,
      available: false,
      capable: false,
      max_output_count: null,
      provider_key_printed: false,
      reason: "provider_config_unavailable",
    };
  }
}

function requestedOutputCount(handoff, options = {}) {
  const payload = isObject(handoff.payload_summary) ? handoff.payload_summary : {};
  const value = options.outputCount ?? handoff.output_count ?? handoff.max_outputs ?? payload.output_count ?? OUTPUT_COUNT_LIMIT;
  const count = Number(value);
  return Number.isFinite(count) ? count : OUTPUT_COUNT_LIMIT;
}

function hasScenarioFields(handoff) {
  return REQUIRED_SCENARIO_FIELDS.every((field) => Object.prototype.hasOwnProperty.call(handoff, field));
}

function isSingleImageTask(handoff) {
  const scenarioType = normalizeText(handoff.scenario_type).toLowerCase();
  const original = normalizeText(handoff.original_message).toLowerCase();
  const summary = normalizeText(handoff.user_intent_summary).toLowerCase();
  return scenarioType.includes("image") ||
    scenarioType.includes("single_product_ad_image") ||
    original.includes("image") ||
    summary.includes("image") ||
    original.includes("广告图") ||
    summary.includes("广告图");
}

function hasAutoExecuteSignal(handoff, options = {}) {
  return options.autoExecute === true ||
    handoff.auto_execute === true ||
    handoff.auto_run === true ||
    handoff.direct_execute === true ||
    handoff.blocked_auto_execute !== true;
}

function validateHandoffShape(handoff) {
  try {
    validateExecutionHandoff(handoff);
    return true;
  } catch (_error) {
    return false;
  }
}

function buildBlockReasons(handoff, options = {}) {
  const reasons = [];
  const mode = normalizeText(handoff.execution_mode).toLowerCase();
  const providerConfig = options.providerConfig || defaultProviderConfigCheck(options);
  const outputCount = requestedOutputCount(handoff, options);

  if (!validateHandoffShape(handoff)) reasons.push("invalid_safe_handoff_shape");
  if (handoff.review_status !== "approved") reasons.push("review_status_not_approved");
  if (handoff.manual_gate_required !== true) reasons.push("manual_gate_required_not_true");
  if (handoff.manual_gate_decision !== "approved") reasons.push("manual_gate_decision_not_approved");
  if (handoff.safe_to_execute !== true) reasons.push("safe_to_execute_not_true");
  if (!SAFE_HANDOFF_EXECUTION_MODES.has(mode)) reasons.push("execution_mode_not_safe_handoff");
  if (DANGEROUS_EXECUTION_MODES.has(mode)) reasons.push("dangerous_execution_mode");
  if (handoff.blocked_auto_execute !== true) reasons.push("blocked_auto_execute_not_true");
  if (!hasScenarioFields(handoff)) reasons.push("scenario_fields_missing");
  if (!normalizeText(handoff.original_message)) reasons.push("original_message_missing");
  if (!normalizeText(handoff.user_intent_summary)) reasons.push("user_intent_summary_missing");
  if (!isSingleImageTask(handoff)) reasons.push("single_image_task_not_detected");
  if (!Number.isFinite(outputCount) || outputCount > OUTPUT_COUNT_LIMIT || outputCount < 1) reasons.push("output_count_exceeds_single_image_limit");
  if (providerConfig.checked !== true) reasons.push("provider_preflight_check_missing");
  if (providerConfig.available !== true || providerConfig.capable !== true) reasons.push(providerConfig.reason || "provider_config_not_capable");
  if (hasAutoExecuteSignal(handoff, options)) reasons.push("auto_execute_attempt_blocked");
  if (options.wouldCallProvider === true || handoff.provider_called === true) reasons.push("provider_call_would_be_triggered");
  if (options.wouldEnterRealRun === true || handoff.real_run_called === true) reasons.push("real_run_would_be_triggered");
  if (options.wouldGenerateImage === true || handoff.image_generated === true) reasons.push("image_generation_would_be_triggered");
  if (options.wouldSendFeishuCallback === true || handoff.feishu_callback_sent === true) reasons.push("feishu_callback_would_be_sent");
  if (options.frontendModified === true) reasons.push("frontend_would_be_modified");
  if (options.runtimeResultWritten === true) reasons.push("runtime_result_would_be_written");

  return {
    block_reasons: Array.from(new Set(reasons)),
    provider_config: providerConfig,
    output_count: outputCount,
  };
}

function buildPreflightSummary(handoff, options = {}) {
  const { block_reasons: blockReasons, provider_config: providerConfig, output_count: outputCount } = buildBlockReasons(handoff, options);
  const accepted = blockReasons.length === 0;
  const summary = {
    phase: PHASE,
    input_source: "phase_20e_3d_safe_handoff",
    task_id: normalizeText(handoff.task_id),
    source: normalizeText(handoff.source),
    source_channel: normalizeText(handoff.source_channel),
    scenario_type: normalizeText(handoff.scenario_type),
    review_status: normalizeText(handoff.review_status),
    manual_gate_required: handoff.manual_gate_required === true,
    manual_gate_decision: normalizeText(handoff.manual_gate_decision),
    safe_to_execute: handoff.safe_to_execute === true,
    execution_mode: normalizeText(handoff.execution_mode),
    output_count: outputCount,
    output_count_limit: OUTPUT_COUNT_LIMIT,
    provider_config_checked: providerConfig.checked === true,
    provider_config_available: providerConfig.available === true,
    provider_config_capable: providerConfig.capable === true,
    provider_key_printed: false,
    provider_called: false,
    real_run_called: false,
    image_generated: false,
    feishu_callback_sent: false,
    frontend_modified: false,
    runtime_result_written: false,
    block_reasons: blockReasons,
    result: accepted ? "PASS" : "BLOCKED",
    next_action: accepted
      ? "requires explicit user confirmation before single image smoke"
      : "fix blocked preflight reasons before requesting single image smoke",
  };
  assertNoSensitiveText("phase20e3e_preflight_summary", summary);
  return summary;
}

function runControlledRealRunPreflight(handoff, options = {}) {
  if (!isObject(handoff)) throw new Error("safe_handoff_required");
  return buildPreflightSummary(handoff, options);
}

function buildDefaultApprovedHandoff() {
  const result = confirmFixtureApplyPreview({
    decision: "approved",
    confirmed_by: "local_manual_gate_mock",
    confirm_source: "mock_console_or_feishu_confirm",
    confirmed_at: "mock_timestamp",
  });
  return result.execution_handoff;
}

function buildImpactChecklist() {
  return {
    task_schema: "Adds a local Phase 20E-3E preflight summary shape only; existing schemas are not modified.",
    workflow_engine: "Not touched.",
    provider_registry: "Read-only provider capability/config presence check; registry files are not modified.",
    provider_adapter: "Not touched and not called.",
    dry_run_path: "Not executed; preflight only reports readiness.",
    real_run_path: "Not executed; Step 2 remains blocked until explicit user confirmation.",
    apply_preview: "Reads the sealed 20E-3D handoff derived from 20E-3C preview.",
    manual_gate: "Checks approved decision; does not change Manual Gate logic.",
    result_artifacts: "No runtime result artifact is written.",
    adapter_result: "No adapter_result is generated.",
    execution_plan: "No execution_plan is generated.",
    frontend_api_contract: "No frontend or backend API is modified.",
    frontend_state_ui_flow: "No UI files are modified.",
    feishu_notification: "No Feishu callback sender is called or changed.",
    file_output_structure: "Only Phase 20E-3E preflight script/test files are added.",
    logs_error_reporting: "Smoke output prints safe summary fields only.",
    existing_sample_tasks: "Not modified.",
    tests_smoke_checks: "Focused tests cover PASS and BLOCKED preflight cases without Provider or real-run.",
  };
}

function printSummary(summary) {
  console.log("Phase 20E-3E Controlled Real-run Preflight");
  console.log("- input_source: phase_20e_3d_safe_handoff");
  console.log(`- review_status: ${summary.review_status}`);
  console.log(`- manual_gate_required: ${summary.manual_gate_required}`);
  console.log(`- manual_gate_decision: ${summary.manual_gate_decision}`);
  console.log(`- safe_to_execute: ${summary.safe_to_execute}`);
  console.log(`- execution_mode: ${summary.execution_mode}`);
  console.log(`- output_count_limit: ${summary.output_count_limit}`);
  console.log(`- provider_config_checked: ${summary.provider_config_checked}`);
  console.log(`- provider_key_printed: ${summary.provider_key_printed}`);
  console.log(`- provider_called: ${summary.provider_called}`);
  console.log(`- real_run_called: ${summary.real_run_called}`);
  console.log(`- image_generated: ${summary.image_generated}`);
  console.log(`- feishu_callback_sent: ${summary.feishu_callback_sent}`);
  console.log(`- frontend_modified: ${summary.frontend_modified}`);
  console.log(`- result: ${summary.result}`);
  console.log(`- next_action: ${summary.next_action}`);
}

async function main() {
  const summary = runControlledRealRunPreflight(buildDefaultApprovedHandoff());
  printSummary(summary);
  if (summary.result !== "PASS") process.exit(1);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error && error.message ? error.message : error);
    process.exit(1);
  });
}

module.exports = {
  OUTPUT_COUNT_LIMIT,
  PHASE,
  buildDefaultApprovedHandoff,
  buildImpactChecklist,
  buildPreflightSummary,
  defaultProviderConfigCheck,
  runControlledRealRunPreflight,
};
