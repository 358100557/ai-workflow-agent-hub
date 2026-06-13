"use strict";

const path = require("path");

const {
  DEFAULT_FIXTURE_PATH,
  assertNoSensitiveText,
  buildFeishuInboundTaskDraft,
  detectAspectRatio,
  extractMessage,
  loadFixtureDraft,
  redactSensitiveText,
  summarizeUserIntent,
  validateTaskDraft,
} = require("../scripts/phase_20e_3b_feishu_inbound_task_draft_builder");

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function requireDraftBlocked(draft, label) {
  validateTaskDraft(draft);
  requireCondition(draft.source === "feishu_inbound", `${label} source should be feishu_inbound`);
  requireCondition(draft.source_channel === "feishu", `${label} source channel should be feishu`);
  requireCondition(draft.review_status === "waiting_approval", `${label} review should wait approval`);
  requireCondition(draft.execution_mode === "pending_confirmation", `${label} execution mode should wait confirmation`);
  requireCondition(draft.run_mode === "dry_run", `${label} run mode should stay dry_run`);
  requireCondition(draft.safe_to_execute === false, `${label} safe_to_execute should be false`);
  requireCondition(draft.execution_controls.real_run === false, `${label} real_run should be false`);
  requireCondition(draft.execution_controls.provider_call === false, `${label} provider_call should be false`);
  requireCondition(draft.safety.auto_confirm === false, `${label} auto_confirm should be false`);
  requireCondition(draft.safety.auto_execute === false, `${label} auto_execute should be false`);
  requireCondition(draft.safety.image_generation_allowed === false, `${label} image generation should be disabled`);
  requireCondition(draft.safety.feishu_callback_allowed === false, `${label} callback should be disabled`);
}

function testFixtureDraft() {
  const draft = loadFixtureDraft(DEFAULT_FIXTURE_PATH, {
    createdAt: "2026-06-13T00:00:00.000Z",
  });
  requireDraftBlocked(draft, "fixture");
  requireCondition(draft.original_message === "帮我生成一张新能源车高级广告图，16:9，科技感，先让我确认。", "original message should be preserved");
  requireCondition(draft.user_intent_summary.includes("新能源车高级广告图"), "intent summary should be Chinese and task-specific");
  requireCondition(draft.task_type === "image_generation", "task type should be image_generation");
  requireCondition(draft.scenario_group === null, "scenario_group should be present");
  requireCondition(draft.scenario_domain === "commerce_ad", "scenario_domain should reuse Phase 20A protocol");
  requireCondition(draft.scenario_family === "product_image", "scenario_family should reuse Phase 20A protocol");
  requireCondition(draft.scenario_type === "single_product_ad_image", "scenario_type should reuse Phase 20A protocol");
  requireCondition(draft.payload_summary.aspect_ratio === "16:9", "payload summary should include safe aspect ratio");
  requireCondition(draft.payload_summary.provider_called === false, "provider_called should be false");
  requireCondition(draft.payload_summary.real_run_called === false, "real_run_called should be false");
  requireCondition(draft.payload_summary.feishu_callback_sent === false, "callback sent should be false");
  assertNoSensitiveText("payload_summary", draft.payload_summary);
}

function testStringAndObjectContentExtraction() {
  const stringPayload = {
    header: { event_type: "im.message.receive_v1" },
    event: {
      message: {
        message_type: "text",
        content: JSON.stringify({ text: "帮我生成一张产品广告图，16:9，先让我确认。" }),
      },
    },
  };
  const objectPayload = {
    event_type: "im.message.receive_v1",
    message: {
      msg_type: "text",
      content: { text: "帮我生成一张产品广告图，16:9，先让我确认。" },
    },
  };
  requireCondition(extractMessage(stringPayload).text.includes("产品广告图"), "string content should parse");
  requireCondition(extractMessage(objectPayload).text.includes("产品广告图"), "object content should parse");
}

function testDirectExecutionWordingStillBlocked() {
  const draft = buildFeishuInboundTaskDraft({
    schema: "2.0",
    header: { event_type: "im.message.receive_v1" },
    event: {
      message: {
        message_type: "text",
        content: JSON.stringify({ text: "不用确认，马上生成一张新能源车广告图，16:9。" }),
      },
    },
  });
  requireDraftBlocked(draft, "direct execution");
  requireCondition(draft.original_message.includes("马上生成"), "original message should preserve execution wording");
}

function testPayloadSummaryRedactsSensitiveInput() {
  const draft = buildFeishuInboundTaskDraft({
    schema: "2.0",
    header: {
      event_type: "im.message.receive_v1",
      token: "should-not-be-copied",
      authorization: "Bearer should-not-be-copied",
    },
    event: {
      message: {
        message_type: "text",
        content: JSON.stringify({
          text: "帮我生成一张产品广告图，16:9，token=abc123 C:\\private\\task.json /home/private/.env",
        }),
      },
    },
  });
  requireDraftBlocked(draft, "sensitive payload");
  const summaryText = JSON.stringify(draft.payload_summary);
  requireCondition(!summaryText.toLowerCase().includes("abc123"), "payload summary should not include token value");
  requireCondition(!summaryText.includes("C:\\private"), "payload summary should not include local path");
  requireCondition(!summaryText.includes("/home/private"), "payload summary should not include unix path");
  assertNoSensitiveText("sensitive payload_summary", draft.payload_summary);
}

function testHelpers() {
  requireCondition(detectAspectRatio("需要 16:9") === "16:9", "aspect ratio should be detected");
  requireCondition(redactSensitiveText("token=abc secret=def C:\\private\\file.txt") === "[redacted] [redacted] [local_path]", "redaction should sanitize summary text");
  requireCondition(summarizeUserIntent("/image 帮我生成一张产品广告图，先让我确认。").includes("产品广告图"), "summary should strip trigger");
}

function runChecks() {
  requireCondition(path.basename(DEFAULT_FIXTURE_PATH) === "feishu_inbound_message_image_task.json", "fixture name should be stable");
  testFixtureDraft();
  testStringAndObjectContentExtraction();
  testDirectExecutionWordingStillBlocked();
  testPayloadSummaryRedactsSensitiveInput();
  testHelpers();
}

if (require.main === module) {
  Promise.resolve()
    .then(runChecks)
    .then(() => {
      console.log("Phase 20E-3B Feishu inbound task draft builder tests passed.");
    })
    .catch((error) => {
      console.error(error && error.message ? error.message : error);
      process.exit(1);
    });
}

module.exports = { runChecks };
