"use strict";

const {
  DEFAULT_PROVIDER,
  PHASE,
  REAL_RUN_CONFIRM_ENV,
  buildImpactChecklist,
  runPhase21A,
} = require("./phase_21a_feishu_approved_single_image_real_run_bridge");

function parseArgs(argv) {
  const args = {
    approve: false,
    manualConfirm: false,
    realRun: false,
    realProvider: false,
    provider: DEFAULT_PROVIDER,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === "--approve") args.approve = true;
    else if (item === "--manual-confirm") args.manualConfirm = true;
    else if (item === "--real-run") args.realRun = true;
    else if (item === "--real-provider") args.realProvider = true;
    else if (item === "--provider") {
      args.provider = argv[index + 1] || args.provider;
      index += 1;
    } else if (item.startsWith("--provider=")) {
      args.provider = item.slice("--provider=".length) || args.provider;
    }
  }
  return args;
}

function mockProviderRunner() {
  return async () => ({
    ok: true,
    status: "succeeded",
    imagePath: "phase21a_safe_mock_image_001",
  });
}

function printSummary(summary, options = {}) {
  console.log("Phase 21A Feishu approved single-image real-run bridge");
  console.log(`- source_channel: ${summary.source_channel}`);
  console.log(`- waiting_review_status: ${summary.waiting_review_status}`);
  console.log(`- waiting_safe_to_execute: ${summary.waiting_safe_to_execute}`);
  console.log(`- approved_review_status: ${summary.approved_review_status}`);
  console.log(`- approved_safe_to_execute: ${summary.approved_safe_to_execute}`);
  console.log(`- provider_mode: ${options.realProvider ? "real" : "mock"}`);
  console.log(`- provider_called: ${summary.provider_called}`);
  console.log(`- provider_call_count: ${summary.provider_call_count}`);
  console.log(`- provider_called_once: ${summary.provider_called_once}`);
  console.log(`- real_run_called: ${summary.real_run_called}`);
  console.log(`- real_run_called_once: ${summary.real_run_called_once}`);
  console.log(`- generated_images_count: ${summary.generated_images_count}`);
  console.log(`- outputs_images_length: ${summary.outputs_images_length}`);
  console.log(`- output_count: ${summary.output_count}`);
  console.log(`- task_status: ${summary.task_status}`);
  console.log(`- artifact_status: ${summary.artifact_status}`);
  console.log(`- feishu_callback_sent: ${summary.feishu_callback_sent}`);
  console.log(`- frontend_modified: ${summary.frontend_modified}`);
  console.log(`- result: ${summary.result}`);
  if (summary.error_summary) {
    console.log(`- error_summary: ${summary.error_summary}`);
  }
  if (!options.realProvider) {
    console.log("- note: mock provider path; no external Provider call was made.");
  } else if (String(process.env[REAL_RUN_CONFIRM_ENV] || "").toLowerCase() !== "true") {
    console.log(`- note: set ${REAL_RUN_CONFIRM_ENV}=true to allow the single real provider smoke.`);
  }
}

function printImpactChecklist() {
  const checklist = buildImpactChecklist();
  console.log("Impact Checklist");
  for (const [key, value] of Object.entries(checklist)) {
    console.log(`- ${key}: ${value}`);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const options = {
    approve: args.approve,
    manualConfirm: args.manualConfirm,
    realRun: args.realRun,
    realProvider: args.realProvider,
    provider: args.provider,
  };
  if (!args.realProvider) {
    options.providerRunner = mockProviderRunner();
  }
  const summary = await runPhase21A(options);
  printSummary(summary, args);
  printImpactChecklist();
  if (summary.result === "FAIL") process.exit(1);
  if (args.realProvider && summary.result === "BLOCKED") process.exit(1);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error && error.message ? error.message : error);
    process.exit(1);
  });
}

module.exports = {
  parseArgs,
  printSummary,
};
