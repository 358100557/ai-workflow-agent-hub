"use strict";

const {
  LOCAL_PREVIEW_BASE_URL_ENV,
  buildImpactChecklist,
  buildWaitingApprovalResultFixture,
  inspectLatestPhase21AResult,
  latestPhase21AResultRecord,
  resolveResultLink,
  resultWithPublicUrl,
  resultWithRelativeArtifact,
  resultWithSensitiveUrl,
  resultWithUnsafeLocalPath,
  runResultLinkCallbackLite,
} = require("./phase_21d1_result_link_callback_lite");

function parseArgs(argv) {
  const args = {
    realFeishuLinkCallback: false,
    localPreviewBaseUrl: process.env[LOCAL_PREVIEW_BASE_URL_ENV] || "",
  };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === "--real-feishu-link-callback") args.realFeishuLinkCallback = true;
    else if (item === "--local-preview-base-url") {
      args.localPreviewBaseUrl = argv[index + 1] || "";
      index += 1;
    } else if (item.startsWith("--local-preview-base-url=")) {
      args.localPreviewBaseUrl = item.slice("--local-preview-base-url=".length);
    }
  }
  return args;
}

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function captureSender() {
  const state = { calls: 0, lastText: "" };
  state.sender = async (text) => {
    state.calls += 1;
    state.lastText = text;
    return {
      ok: true,
      api_result: {
        code: 0,
        msg: "mock_sent",
        data: {
          message_id: "phase21d1_mock_message",
          msg_type: "text",
          create_time: "mock_time",
        },
      },
    };
  };
  return state;
}

function printCase(label, summary) {
  console.log(`${label}: ${summary.result}`);
  console.log(`- result_link_available: ${summary.result_link_available}`);
  console.log(`- result_link_safe: ${summary.result_link_safe}`);
  console.log(`- result_link_scope: ${summary.result_link_scope}`);
  console.log(`- fallback_text_callback: ${summary.fallback_text_callback === true}`);
  console.log(`- feishu_callback_sent: ${summary.feishu_callback_sent}`);
  console.log(`- callback_sent_once: ${summary.callback_sent_once}`);
  if (summary.block_reason) console.log(`- block_reason: ${summary.block_reason}`);
}

function printImpactChecklist() {
  console.log("Impact Checklist");
  for (const [key, value] of Object.entries(buildImpactChecklist())) {
    console.log(`- ${key}: ${value}`);
  }
}

async function runMockSuite() {
  const publicSender = captureSender();
  const publicSummary = await runResultLinkCallbackLite(resultWithPublicUrl(), {
    sender: publicSender.sender,
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(publicSummary.result === "PASS", "public URL callback should pass");
  requireCondition(publicSummary.result_link_scope === "public", "public URL scope required");
  requireCondition(publicSummary.result_link_sent === true, "public URL should be included in callback");
  requireCondition(publicSender.lastText.includes("https://example.com/hermes/results/image-001.png"), "public URL must be present");

  const localSender = captureSender();
  const localSummary = await runResultLinkCallbackLite(resultWithRelativeArtifact(), {
    localPreviewBaseUrl: "http://localhost:5173",
    sender: localSender.sender,
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(localSummary.result === "PASS", "local preview callback should pass");
  requireCondition(localSummary.result_link_scope === "local_preview", "local preview scope required");
  requireCondition(localSummary.public_access === false, "local preview must not be public");
  requireCondition(localSummary.feishu_mobile_access_may_fail === true, "local preview mobile warning required");
  requireCondition(localSender.lastText.includes("http://localhost:5173/output/phase21a_feishu_real_runs/task/generated/image-001.png"), "local preview URL must be present");
  requireCondition(localSender.lastText.includes("\u624b\u673a\u7aef\u53ef\u80fd\u65e0\u6cd5\u6253\u5f00"), "local preview note required");

  const noUrlSender = captureSender();
  const noUrlSummary = await runResultLinkCallbackLite(resultWithRelativeArtifact(), {
    sender: noUrlSender.sender,
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(noUrlSummary.result === "PASS", "no URL fallback should pass");
  requireCondition(noUrlSummary.result_link_available === false, "no URL should be unavailable");
  requireCondition(noUrlSummary.fallback_text_callback === true, "no URL should use fallback text");
  requireCondition(!noUrlSender.lastText.includes("output/phase21a"), "fallback text must not include local relative path");

  const unsafeSender = captureSender();
  const unsafeSummary = await runResultLinkCallbackLite(resultWithUnsafeLocalPath(), {
    sender: unsafeSender.sender,
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(unsafeSummary.result === "PASS", "unsafe local path should fallback without failing");
  requireCondition(unsafeSummary.result_link_safe === false, "unsafe local path must be marked unsafe");
  requireCondition(unsafeSummary.fallback_text_callback === true, "unsafe local path should use fallback text");
  requireCondition(!unsafeSender.lastText.includes("C:"), "unsafe local path must not be sent");

  const sensitiveSender = captureSender();
  const sensitiveSummary = await runResultLinkCallbackLite(resultWithSensitiveUrl(), {
    sender: sensitiveSender.sender,
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(sensitiveSummary.result === "PASS", "sensitive URL should fallback without failing");
  requireCondition(sensitiveSummary.result_link_safe === false, "sensitive URL must be marked unsafe");
  requireCondition(sensitiveSummary.fallback_text_callback === true, "sensitive URL should use fallback text");
  requireCondition(!sensitiveSender.lastText.includes("token="), "sensitive URL must not be sent");

  const waitingSender = captureSender();
  const waitingSummary = await runResultLinkCallbackLite(buildWaitingApprovalResultFixture(), {
    localPreviewBaseUrl: "http://localhost:5173",
    sender: waitingSender.sender,
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(waitingSummary.result === "BLOCKED", "waiting_approval should be blocked");
  requireCondition(waitingSummary.block_reason === "waiting_approval_callback_blocked", "waiting block reason required");
  requireCondition(waitingSummary.feishu_callback_sent === false, "waiting callback must not send");
  requireCondition(waitingSender.calls === 0, "waiting sender must not be called");

  const duplicateSender = captureSender();
  const duplicateState = { sentTaskIds: new Set() };
  const duplicateFirst = await runResultLinkCallbackLite(resultWithPublicUrl(), {
    sender: duplicateSender.sender,
    callbackState: duplicateState,
  });
  const duplicateSecond = await runResultLinkCallbackLite(resultWithPublicUrl(), {
    sender: duplicateSender.sender,
    callbackState: duplicateState,
  });
  requireCondition(duplicateFirst.result === "PASS", "first duplicate test callback should pass");
  requireCondition(duplicateSecond.result === "BLOCKED", "duplicate callback should be blocked");
  requireCondition(duplicateSecond.block_reason === "duplicate_callback_blocked", "duplicate block reason required");
  requireCondition(duplicateSender.calls === 1, "duplicate sender should only be called once");

  console.log("Phase 21D-1 Result Link Callback Lite mock checks");
  printCase("- mock success public link callback", publicSummary);
  printCase("- mock local preview link callback", localSummary);
  printCase("- mock no url fallback", noUrlSummary);
  printCase("- mock unsafe local path blocked", unsafeSummary);
  printCase("- mock sensitive url blocked", sensitiveSummary);
  printCase("- mock waiting_approval link callback blocked", waitingSummary);
  printCase("- mock duplicate link callback blocked", duplicateSecond);
  printImpactChecklist();
  return {
    publicSummary,
    localSummary,
    noUrlSummary,
    unsafeSummary,
    sensitiveSummary,
    waitingSummary,
    duplicateSecond,
  };
}

async function runRealSmoke(args) {
  const record = latestPhase21AResultRecord();
  if (!record) {
    console.log("Phase 21D-1 real Feishu link callback smoke");
    console.log("- latest_phase21a_result_found: false");
    console.log("- real Feishu link callback smoke: SKIPPED");
    console.log("- result: PARTIAL_PASS");
    return { result: "PARTIAL_PASS", block_reason: "phase21a_result_not_found" };
  }
  const resultLink = resolveResultLink(record.result, {
    adapterResult: record.adapterResult,
    localPreviewBaseUrl: args.localPreviewBaseUrl,
  });
  if (resultLink.result_link_available !== true || resultLink.result_link_safe !== true) {
    console.log("Phase 21D-1 real Feishu link callback smoke");
    console.log("- latest_phase21a_result_found: true");
    console.log(`- result_link_available: ${resultLink.result_link_available}`);
    console.log(`- result_link_safe: ${resultLink.result_link_safe}`);
    console.log(`- result_link_scope: ${resultLink.result_link_scope}`);
    console.log(`- result_link_reason: ${resultLink.result_link_reason}`);
    console.log("- real Feishu link callback smoke: SKIPPED");
    console.log("- feishu_callback_sent: false");
    console.log("- result: PARTIAL_PASS");
    return { result: "PARTIAL_PASS", block_reason: resultLink.result_link_reason };
  }

  const summary = await runResultLinkCallbackLite(record.result, {
    adapterResult: record.adapterResult,
    localPreviewBaseUrl: args.localPreviewBaseUrl,
    realFeishuLinkCallback: true,
    callbackState: { sentTaskIds: new Set() },
  });
  console.log("Phase 21D-1 real Feishu link callback smoke");
  console.log(`- result_link_scope: ${summary.result_link_scope}`);
  console.log(`- public_access: ${summary.public_access}`);
  console.log(`- feishu_mobile_access_may_fail: ${summary.feishu_mobile_access_may_fail}`);
  console.log(`- feishu_callback_sent: ${summary.feishu_callback_sent}`);
  console.log(`- callback_status: ${summary.callback_status}`);
  console.log(`- callback_sent_once: ${summary.callback_sent_once}`);
  console.log(`- image_uploaded: ${summary.image_uploaded}`);
  console.log(`- rich_card_sent: ${summary.rich_card_sent}`);
  console.log(`- frontend_modified: ${summary.frontend_modified}`);
  console.log(`- result: ${summary.result_link_scope === "local_preview" && summary.result === "PASS" ? "PASS_LOCAL_PREVIEW" : summary.result}`);
  return summary;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const inspection = inspectLatestPhase21AResult({ localPreviewBaseUrl: args.localPreviewBaseUrl });
  console.log("Phase 21D-1 Result Link Callback Lite structure inspection");
  console.log(`- latest_phase21a_result_found: ${inspection.latest_phase21a_result_found}`);
  console.log(`- public_result_url_exists: ${inspection.public_result_url_exists}`);
  console.log(`- public_result_url_field_path: ${inspection.public_result_url_field_path || ""}`);
  console.log(`- project_relative_artifact_path_only: ${inspection.project_relative_artifact_path_only}`);
  console.log(`- local_preview_url_available: ${inspection.local_preview_url_available}`);
  console.log(`- fallback_text_callback_needed: ${inspection.fallback_text_callback_needed}`);

  if (args.realFeishuLinkCallback) {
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
