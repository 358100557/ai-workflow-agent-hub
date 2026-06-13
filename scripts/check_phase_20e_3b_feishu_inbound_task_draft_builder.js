"use strict";

const path = require("path");

const {
  DEFAULT_FIXTURE_PATH,
  buildFeishuInboundTaskDraft,
  loadFixtureDraft,
  validateTaskDraft,
} = require("./phase_20e_3b_feishu_inbound_task_draft_builder");

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function parseArgs(argv) {
  const args = {
    fixture: DEFAULT_FIXTURE_PATH,
  };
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

function assertDraftAccepted(draft) {
  validateTaskDraft(draft);
  requireCondition(draft.source === "feishu_inbound", "source should be feishu_inbound");
  requireCondition(draft.source_channel === "feishu", "source channel should be feishu");
  requireCondition(draft.original_message.includes("新能源车"), "original message should preserve user text");
  requireCondition(draft.task_type === "image_generation", "task type should be image_generation");
  requireCondition(draft.scenario_domain === "commerce_ad", "scenario domain should be commerce_ad");
  requireCondition(draft.scenario_family === "product_image", "scenario family should be product_image");
  requireCondition(draft.scenario_type === "single_product_ad_image", "scenario type should be single_product_ad_image");
  requireCondition(["waiting_approval", "review_required"].includes(draft.review_status), "review status should block execution");
  requireCondition(["pending_confirmation", "dry_run", "mock"].includes(draft.execution_mode), "execution mode should be safe");
  requireCondition(draft.safe_to_execute === false, "safe_to_execute should be false");
  requireCondition(draft.execution_controls.provider_call === false, "provider should not be called");
  requireCondition(draft.execution_controls.real_run === false, "real-run should not be called");
  requireCondition(draft.safety.image_generation_allowed === false, "image generation should not be allowed");
  requireCondition(draft.safety.feishu_callback_allowed === false, "Feishu callback should not be allowed");
  requireCondition(draft.payload_summary.provider_called === false, "summary provider_called should be false");
  requireCondition(draft.payload_summary.real_run_called === false, "summary real_run_called should be false");
  requireCondition(draft.payload_summary.feishu_callback_sent === false, "summary feishu_callback_sent should be false");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const draft = loadFixtureDraft(args.fixture);
  assertDraftAccepted(draft);

  // Guard against accidental executable conversion even when the text asks to skip confirmation.
  const directExecutionDraft = buildFeishuInboundTaskDraft({
    schema: "2.0",
    header: { event_type: "im.message.receive_v1" },
    event: {
      message: {
        message_type: "text",
        content: JSON.stringify({ text: "不用确认，马上生成一张新能源车广告图，16:9。" }),
      },
    },
  }, { inputSource: "inline_mock" });
  requireCondition(directExecutionDraft.review_status === "waiting_approval", "direct execution wording should still wait approval");
  requireCondition(directExecutionDraft.safe_to_execute === false, "direct execution wording should still be blocked");

  console.log("Phase 20E-3B Feishu inbound task draft builder smoke");
  console.log("- input_source: fixture");
  console.log(`- source_channel: ${draft.source_channel}`);
  console.log(`- scenario_type: ${draft.scenario_type}`);
  console.log(`- review_status: ${draft.review_status}`);
  console.log(`- execution_mode: ${draft.execution_mode}`);
  console.log(`- safe_to_execute: ${draft.safe_to_execute}`);
  console.log("- provider_called: false");
  console.log("- real_run_called: false");
  console.log("- feishu_callback_sent: false");
  console.log("- result: PASS");
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error && error.message ? error.message : error);
    process.exit(1);
  });
}

module.exports = { assertDraftAccepted, parseArgs };
