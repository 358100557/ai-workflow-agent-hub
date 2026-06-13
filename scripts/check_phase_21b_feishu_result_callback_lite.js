"use strict";

const {
  PHASE,
  buildImpactChecklist,
  buildPhase21AFailedResultFixture,
  buildPhase21ASuccessResultFixture,
  buildWaitingApprovalResultFixture,
  runFeishuResultCallbackLite,
} = require("./phase_21b_feishu_result_callback_lite");

function parseArgs(argv) {
  const args = {
    realFeishuCallback: false,
    mode: "success",
  };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === "--real-feishu-callback") args.realFeishuCallback = true;
    else if (item === "--mode") {
      args.mode = argv[index + 1] || args.mode;
      index += 1;
    } else if (item.startsWith("--mode=")) {
      args.mode = item.slice("--mode=".length) || args.mode;
    }
  }
  return args;
}

function fixtureForMode(mode) {
  if (mode === "failed") return buildPhase21AFailedResultFixture();
  return buildPhase21ASuccessResultFixture();
}

function printOne(label, summary) {
  console.log(`${label}: ${summary.result}`);
  console.log(`- callback_type: ${summary.callback_type}`);
  console.log(`- callback_status: ${summary.callback_status}`);
  console.log(`- feishu_callback_sent: ${summary.feishu_callback_sent}`);
  console.log(`- callback_sent_once: ${summary.callback_sent_once}`);
  if (summary.block_reason) console.log(`- block_reason: ${summary.block_reason}`);
}

function printImpactChecklist() {
  const checklist = buildImpactChecklist();
  console.log("Impact Checklist");
  for (const [key, value] of Object.entries(checklist)) {
    console.log(`- ${key}: ${value}`);
  }
}

async function runMockSuite() {
  const successState = { sentTaskIds: new Set() };
  const success = await runFeishuResultCallbackLite(buildPhase21ASuccessResultFixture(), {
    callbackState: successState,
  });
  const failed = await runFeishuResultCallbackLite(buildPhase21AFailedResultFixture(), {
    callbackState: { sentTaskIds: new Set() },
  });
  const waiting = await runFeishuResultCallbackLite(buildWaitingApprovalResultFixture(), {
    callbackState: { sentTaskIds: new Set() },
  });
  const duplicate = await runFeishuResultCallbackLite({
    ...buildPhase21ASuccessResultFixture(),
    feishu_callback_sent: true,
  }, {
    callbackState: successState,
  });

  console.log("Phase 21B Feishu Result Callback Lite mock checks");
  printOne("- mock success callback", success);
  printOne("- mock failed callback", failed);
  printOne("- mock waiting_approval callback guard", waiting);
  printOne("- mock duplicate callback guard", duplicate);
  printImpactChecklist();

  const ok = success.result === "PASS" &&
    failed.result === "PASS" &&
    waiting.result === "BLOCKED" &&
    waiting.block_reason === "waiting_approval_callback_blocked" &&
    duplicate.result === "BLOCKED" &&
    duplicate.block_reason === "duplicate_callback_blocked";
  if (!ok) process.exitCode = 1;
  return { success, failed, waiting, duplicate };
}

async function runRealSmoke(args) {
  const summary = await runFeishuResultCallbackLite(fixtureForMode(args.mode), {
    realFeishuCallback: true,
    callbackState: { sentTaskIds: new Set() },
  });
  console.log("Phase 21B Feishu Result Callback Lite real callback smoke");
  console.log(`- mode: ${args.mode}`);
  console.log(`- source_channel: ${summary.source_channel}`);
  console.log(`- review_status: ${summary.review_status}`);
  console.log(`- task_status: ${summary.task_status}`);
  console.log(`- artifact_status: ${summary.artifact_status}`);
  console.log(`- image_generated: ${summary.image_generated}`);
  console.log(`- generated_images_count: ${summary.generated_images_count}`);
  console.log(`- feishu_callback_sent: ${summary.feishu_callback_sent}`);
  console.log(`- callback_status: ${summary.callback_status}`);
  console.log(`- callback_type: ${summary.callback_type}`);
  console.log(`- callback_sent_once: ${summary.callback_sent_once}`);
  console.log(`- provider_called_by_callback: ${summary.provider_called_by_callback}`);
  console.log(`- real_run_called_by_callback: ${summary.real_run_called_by_callback}`);
  console.log(`- image_uploaded: ${summary.image_uploaded}`);
  console.log(`- rich_card_sent: ${summary.rich_card_sent}`);
  console.log(`- frontend_modified: ${summary.frontend_modified}`);
  console.log(`- result: ${summary.result}`);
  printImpactChecklist();
  if (summary.result !== "PASS" && summary.result !== "SAFE_FAIL") process.exitCode = 1;
  return summary;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.realFeishuCallback) {
    await runRealSmoke(args);
  } else {
    await runMockSuite();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error && error.message ? error.message : error);
    process.exit(1);
  });
}

module.exports = {
  parseArgs,
  runMockSuite,
  runRealSmoke,
};
