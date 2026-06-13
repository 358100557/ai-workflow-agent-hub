"use strict";

const path = require("path");

const {
  DEFAULT_FIXTURE_PATH,
  confirmFixtureApplyPreview,
  validateExecutionHandoff,
} = require("./phase_20e_3d_apply_preview_manual_gate_confirm_bridge");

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
  requireCondition(result.handoff_created === true, "approved decision should create handoff");
  requireCondition(result.execution_handoff !== null, "execution handoff should exist");
  validateExecutionHandoff(result.execution_handoff);
  requireCondition(result.execution_handoff.execution_mode === "approved_for_handoff", "execution mode should be approved_for_handoff");
  requireCondition(result.execution_handoff.safe_to_execute === true, "approved handoff should be safe_to_execute");
  requireCondition(result.execution_handoff.blocked_auto_execute === true, "auto execute should be blocked");
  requireCondition(result.execution_handoff.provider_called === false, "provider should not be called");
  requireCondition(result.execution_handoff.real_run_called === false, "real-run should not be called");
  requireCondition(result.execution_handoff.feishu_callback_sent === false, "Feishu callback should not be sent");
  requireCondition(result.execution_handoff.image_generated === false, "image should not be generated");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const decision = {
    decision: "approved",
    confirmed_by: "local_manual_gate_mock",
    confirm_source: "mock_console_or_feishu_confirm",
    confirmed_at: "mock_timestamp",
  };
  const result = confirmFixtureApplyPreview(decision, { fixturePath: args.fixture });
  assertSmokeResult(result);
  const handoff = result.execution_handoff;

  console.log("Phase 20E-3D Apply Preview Manual Gate Confirm Bridge smoke");
  console.log("- input_source: phase_20e_3c_apply_preview_mock");
  console.log(`- source_channel: ${handoff.source_channel}`);
  console.log(`- scenario_type: ${handoff.scenario_type}`);
  console.log(`- before_review_status: ${result.before_review_status}`);
  console.log(`- manual_gate_required: ${handoff.manual_gate_required}`);
  console.log(`- manual_gate_decision: ${handoff.manual_gate_decision}`);
  console.log(`- after_review_status: ${handoff.review_status}`);
  console.log(`- safe_to_execute: ${handoff.safe_to_execute}`);
  console.log(`- execution_mode: ${handoff.execution_mode}`);
  console.log(`- blocked_auto_execute: ${handoff.blocked_auto_execute}`);
  console.log("- provider_called: false");
  console.log("- real_run_called: false");
  console.log("- feishu_callback_sent: false");
  console.log("- image_generated: false");
  console.log("- result: PASS");
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error && error.message ? error.message : error);
    process.exit(1);
  });
}

module.exports = { assertSmokeResult, parseArgs };
