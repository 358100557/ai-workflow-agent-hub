"use strict";

const {
  buildWaitingApprovalResultFixture,
  resolveResultLink,
  resultWithPublicUrl,
  resultWithRelativeArtifact,
  resultWithSensitiveUrl,
  resultWithUnsafeLocalPath,
  runResultLinkCallbackLite,
} = require("../scripts/phase_21d1_result_link_callback_lite");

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
          message_id: "phase21d1_test_message",
          msg_type: "text",
          create_time: "mock_time",
        },
      },
    };
  };
  return state;
}

async function testSuccessPublicLinkCallback() {
  const sender = captureSender();
  const summary = await runResultLinkCallbackLite(resultWithPublicUrl(), {
    sender: sender.sender,
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(summary.result === "PASS", "public link callback should pass");
  requireCondition(summary.result_link_available === true, "public link should be available");
  requireCondition(summary.result_link_safe === true, "public link should be safe");
  requireCondition(summary.result_link_scope === "public", "public link scope required");
  requireCondition(summary.public_access === true, "public access should be true");
  requireCondition(summary.result_link_sent === true, "public link should be sent");
  requireCondition(summary.feishu_callback_sent === true, "mock callback should be sent");
  requireCondition(summary.callback_sent_once === true, "callback should be sent once");
  requireCondition(sender.calls === 1, "sender should be called once");
  requireCondition(sender.lastText.includes("https://example.com/hermes/results/image-001.png"), "callback should contain public URL");
}

async function testSuccessLocalPreviewLinkCallback() {
  const sender = captureSender();
  const summary = await runResultLinkCallbackLite(resultWithRelativeArtifact(), {
    localPreviewBaseUrl: "http://localhost:5173",
    sender: sender.sender,
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(summary.result === "PASS", "local preview callback should pass");
  requireCondition(summary.result_link_available === true, "local preview link should be available");
  requireCondition(summary.result_link_safe === true, "local preview link should be safe");
  requireCondition(summary.result_link_scope === "local_preview", "local preview scope required");
  requireCondition(summary.public_access === false, "local preview should not be public");
  requireCondition(summary.feishu_mobile_access_may_fail === true, "local preview mobile warning required");
  requireCondition(sender.lastText.includes("http://localhost:5173/output/phase21a_feishu_real_runs/task/generated/image-001.png"), "local preview URL should be sent");
  requireCondition(sender.lastText.includes("\u624b\u673a\u7aef\u53ef\u80fd\u65e0\u6cd5\u6253\u5f00"), "local preview note should be sent");
}

async function testNoUrlFallback() {
  const sender = captureSender();
  const summary = await runResultLinkCallbackLite(resultWithRelativeArtifact(), {
    sender: sender.sender,
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(summary.result === "PASS", "no URL fallback should still generate callback");
  requireCondition(summary.result_link_available === false, "no URL should be unavailable");
  requireCondition(summary.result_link_safe === true, "no URL fallback is safe");
  requireCondition(summary.fallback_text_callback === true, "fallback text required");
  requireCondition(sender.calls === 1, "fallback sender should be called once in mock");
  requireCondition(!sender.lastText.includes("output/phase21a"), "fallback callback must not expose local path");
}

async function testUnsafeLocalAbsolutePathBlocked() {
  const sender = captureSender();
  const summary = await runResultLinkCallbackLite(resultWithUnsafeLocalPath(), {
    sender: sender.sender,
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(summary.result === "PASS", "unsafe path should fallback without failing");
  requireCondition(summary.result_link_available === false, "unsafe path should not be available");
  requireCondition(summary.result_link_safe === false, "unsafe path should be marked unsafe");
  requireCondition(summary.fallback_text_callback === true, "unsafe path should fallback");
  requireCondition(!sender.lastText.includes("C:"), "callback must not include local absolute path");
}

async function testSensitiveUrlBlocked() {
  const sender = captureSender();
  const summary = await runResultLinkCallbackLite(resultWithSensitiveUrl(), {
    sender: sender.sender,
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(summary.result === "PASS", "sensitive URL should fallback without failing");
  requireCondition(summary.result_link_available === false, "sensitive URL should not be available");
  requireCondition(summary.result_link_safe === false, "sensitive URL should be marked unsafe");
  requireCondition(summary.fallback_text_callback === true, "sensitive URL should fallback");
  requireCondition(!sender.lastText.includes("token="), "callback must not include sensitive URL");
}

async function testWaitingApprovalBlocked() {
  const sender = captureSender();
  const summary = await runResultLinkCallbackLite(buildWaitingApprovalResultFixture(), {
    localPreviewBaseUrl: "http://localhost:5173",
    sender: sender.sender,
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(summary.result === "BLOCKED", "waiting callback should be blocked");
  requireCondition(summary.block_reason === "waiting_approval_callback_blocked", "waiting block reason required");
  requireCondition(summary.feishu_callback_sent === false, "waiting callback must not send");
  requireCondition(sender.calls === 0, "waiting callback must not call sender");
}

async function testDuplicateCallbackBlocked() {
  const sender = captureSender();
  const callbackState = { sentTaskIds: new Set() };
  const first = await runResultLinkCallbackLite(resultWithPublicUrl(), {
    sender: sender.sender,
    callbackState,
  });
  const second = await runResultLinkCallbackLite(resultWithPublicUrl(), {
    sender: sender.sender,
    callbackState,
  });
  requireCondition(first.result === "PASS", "first callback should pass");
  requireCondition(second.result === "BLOCKED", "duplicate callback should be blocked");
  requireCondition(second.block_reason === "duplicate_callback_blocked", "duplicate block reason required");
  requireCondition(second.callback_sent_once === true, "duplicate guard should prove one prior send");
  requireCondition(sender.calls === 1, "sender should only be called once");
}

function testResolverSafety() {
  const publicLink = resolveResultLink(resultWithPublicUrl());
  requireCondition(publicLink.result_link_scope === "public", "resolver should detect public URL");
  const localLink = resolveResultLink(resultWithRelativeArtifact(), {
    localPreviewBaseUrl: "http://localhost:5173",
  });
  requireCondition(localLink.result_link_scope === "local_preview", "resolver should detect local preview URL");
  const sensitiveLink = resolveResultLink(resultWithSensitiveUrl());
  requireCondition(sensitiveLink.result_link_safe === false, "resolver should reject sensitive URL");
  const unsafeLink = resolveResultLink(resultWithUnsafeLocalPath());
  requireCondition(unsafeLink.result_link_safe === false, "resolver should reject local absolute path");
}

async function runChecks() {
  testResolverSafety();
  await testSuccessPublicLinkCallback();
  await testSuccessLocalPreviewLinkCallback();
  await testNoUrlFallback();
  await testUnsafeLocalAbsolutePathBlocked();
  await testSensitiveUrlBlocked();
  await testWaitingApprovalBlocked();
  await testDuplicateCallbackBlocked();
}

if (require.main === module) {
  runChecks()
    .then(() => {
      console.log("Phase 21D-1 Result Link Callback Lite tests passed.");
    })
    .catch((error) => {
      console.error(error && error.message ? error.message : error);
      process.exit(1);
    });
}

module.exports = { runChecks };
