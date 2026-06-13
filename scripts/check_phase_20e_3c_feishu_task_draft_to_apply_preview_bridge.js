"use strict";

const path = require("path");

const {
  DEFAULT_FIXTURE_PATH,
  buildApplyPreviewFromFixture,
  validateApplyPreview,
} = require("./phase_20e_3c_feishu_task_draft_to_apply_preview_bridge");

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function parseArgs(argv) {
  const args = { fixture: DEFAULT_FIXTURE_PATH };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === "--fixture") {
      args.fixture = path.resolve(argv[index + 1] || DEFAULT_FIXTURE_PATH);
      index += 1;
    } else if (item.startsWith("--fixture=")) {
      args.fixture = path.resolve(item.slice("--fixture=".length) || DEFAULT_FIXTURE_PATH);
    }
  }
  return args;
}

function assertSmokeResult(result) {
  requireCondition(result.draft_created === true, "draft should be created");
  requireCondition(result.apply_preview_created === true, "apply preview should be created");
  const preview = result.apply_preview;
  validateApplyPreview(preview);
  requireCondition(preview.source === "feishu_inbound", "source should stay feishu_inbound");
  requireCondition(preview.source_channel === "feishu", "source channel should stay feishu");
  requireCondition(preview.scenario_type === "single_product_ad_image", "scenario should be inherited from draft");
  requireCondition(preview.manual_gate_required === true, "manual gate should be required");
  requireCondition(preview.safe_to_execute === false, "preview should not be executable");
  requireCondition(preview.payload_summary.provider_called === false, "provider should not be called");
  requireCondition(preview.payload_summary.real_run_called === false, "real-run should not be called");
  requireCondition(preview.payload_summary.feishu_callback_sent === false, "Feishu callback should not be sent");
  requireCondition(preview.payload_summary.auto_execute_blocked === true, "auto execute should be blocked");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const result = buildApplyPreviewFromFixture(args.fixture);
  assertSmokeResult(result);
  const preview = result.apply_preview;

  console.log("Phase 20E-3C Feishu task draft to apply preview bridge smoke");
  console.log("- input_source: fixture");
  console.log(`- source_channel: ${preview.source_channel}`);
  console.log(`- scenario_type: ${preview.scenario_type}`);
  console.log(`- draft_created: ${result.draft_created}`);
  console.log(`- apply_preview_created: ${result.apply_preview_created}`);
  console.log(`- manual_gate_required: ${preview.manual_gate_required}`);
  console.log(`- review_status: ${preview.review_status}`);
  console.log(`- execution_mode: ${preview.execution_mode}`);
  console.log(`- safe_to_execute: ${preview.safe_to_execute}`);
  console.log("- provider_called: false");
  console.log("- real_run_called: false");
  console.log("- feishu_callback_sent: false");
  console.log(`- auto_execute_blocked: ${preview.payload_summary.auto_execute_blocked}`);
  console.log("- result: PASS");
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error && error.message ? error.message : error);
    process.exit(1);
  });
}

module.exports = { assertSmokeResult, parseArgs };
