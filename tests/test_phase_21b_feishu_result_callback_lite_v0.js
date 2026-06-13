"use strict";

const {
  REAL_CALLBACK_CONFIRM_ENV,
  assertNoSensitiveText,
  buildCallbackEligibility,
  buildFeishuResultCallbackMessage,
  buildPhase21AFailedResultFixture,
  buildPhase21ASuccessResultFixture,
  buildWaitingApprovalResultFixture,
  runFeishuResultCallbackLite,
  sanitizeFeishuApiResult,
} = require("../scripts/phase_21b_feishu_result_callback_lite");

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function withEnv(updates, callback) {
  const oldValues = {};
  for (const key of Object.keys(updates)) {
    oldValues[key] = process.env[key];
    if (updates[key] === undefined) delete process.env[key];
    else process.env[key] = updates[key];
  }
  return Promise.resolve()
    .then(callback)
    .finally(() => {
      for (const key of Object.keys(updates)) {
        if (oldValues[key] === undefined) delete process.env[key];
        else process.env[key] = oldValues[key];
      }
    });
}

function countingSender() {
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
          message_id: "phase21b_mock_message",
          msg_type: "text",
          create_time: "mock_time",
        },
      },
    };
  };
  return state;
}

async function testSuccessCallbackPayloadGenerated() {
  const sender = countingSender();
  const summary = await runFeishuResultCallbackLite(buildPhase21ASuccessResultFixture(), {
    sender: sender.sender,
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(summary.result === "PASS", "success callback should pass");
  requireCondition(summary.callback_type === "result_success", "success callback type required");
  requireCondition(summary.callback_status === "sent", "success callback should be sent in mock");
  requireCondition(summary.feishu_callback_sent === true, "success callback sent flag required");
  requireCondition(summary.callback_sent_once === true, "success callback should be sent once");
  requireCondition(sender.calls === 1, "mock sender should be called once");
  requireCondition(sender.lastText.includes("Hermes"), "callback text should identify Hermes");
  requireCondition(sender.lastText.includes("1"), "callback text should include output count");
  assertNoSensitiveText("success callback text", sender.lastText);
}

async function testFailedCallbackPayloadGenerated() {
  const sender = countingSender();
  const summary = await runFeishuResultCallbackLite(buildPhase21AFailedResultFixture(), {
    sender: sender.sender,
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(summary.result === "PASS", "failed callback mock should pass");
  requireCondition(summary.callback_type === "result_failed", "failed callback type required");
  requireCondition(summary.callback_status === "sent", "failed callback should be sent in mock");
  requireCondition(summary.feishu_callback_sent === true, "failed callback sent flag required");
  requireCondition(summary.callback_sent_once === true, "failed callback should be sent once");
  requireCondition(sender.calls === 1, "mock sender should be called once for failed callback");
  requireCondition(sender.lastText.includes("provider_error"), "failed callback should include safe error summary");
  assertNoSensitiveText("failed callback text", sender.lastText);
}

async function testWaitingApprovalCallbackBlocked() {
  const sender = countingSender();
  const summary = await runFeishuResultCallbackLite(buildWaitingApprovalResultFixture(), {
    sender: sender.sender,
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(summary.result === "BLOCKED", "waiting callback should be blocked");
  requireCondition(summary.block_reason === "waiting_approval_callback_blocked", "waiting block reason required");
  requireCondition(summary.feishu_callback_sent === false, "waiting callback must not send");
  requireCondition(summary.callback_blocked === true, "waiting callback should be blocked");
  requireCondition(sender.calls === 0, "waiting callback must not call sender");
}

async function testDuplicateCallbackBlocked() {
  const sender = countingSender();
  const callbackState = { sentTaskIds: new Set() };
  const first = await runFeishuResultCallbackLite(buildPhase21ASuccessResultFixture(), {
    sender: sender.sender,
    callbackState,
  });
  const second = await runFeishuResultCallbackLite(buildPhase21ASuccessResultFixture(), {
    sender: sender.sender,
    callbackState,
  });
  requireCondition(first.result === "PASS", "first callback should pass");
  requireCondition(second.result === "BLOCKED", "duplicate callback should be blocked");
  requireCondition(second.block_reason === "duplicate_callback_blocked", "duplicate block reason required");
  requireCondition(second.callback_sent_once === true, "duplicate guard should prove prior send");
  requireCondition(sender.calls === 1, "sender should only be called once");
}

async function testRealCallbackRequiresExplicitEnv() {
  await withEnv({ [REAL_CALLBACK_CONFIRM_ENV]: undefined }, async () => {
    const sender = countingSender();
    const summary = await runFeishuResultCallbackLite(buildPhase21ASuccessResultFixture(), {
      sender: sender.sender,
      realFeishuCallback: true,
      callbackState: { sentTaskIds: new Set() },
    });
    requireCondition(summary.result === "BLOCKED", "real callback should be blocked without env");
    requireCondition(summary.block_reason === "real_callback_confirm_missing", "env block reason required");
    requireCondition(summary.feishu_callback_sent === false, "blocked real callback should not send");
    requireCondition(sender.calls === 0, "blocked real callback must not call injected sender");
  });
}

function testMessageRedaction() {
  const message = buildFeishuResultCallbackMessage(buildPhase21ASuccessResultFixture({
    original_message_summary: "api_key=abc C:\\secret\\image.png /home/me/.env",
  }), "result_success");
  requireCondition(!message.toLowerCase().includes("abc"), "message should remove key value");
  requireCondition(!message.includes("C:\\secret"), "message should remove windows path");
  requireCondition(!message.includes("/home/me"), "message should remove unix path");
  assertNoSensitiveText("redacted callback message", message);
}

function testEligibilityRules() {
  const success = buildCallbackEligibility(buildPhase21ASuccessResultFixture());
  requireCondition(success.allowed === true && success.callback_type === "result_success", "success should be eligible");
  const failed = buildCallbackEligibility(buildPhase21AFailedResultFixture());
  requireCondition(failed.allowed === true && failed.callback_type === "result_failed", "failed should be eligible");
  const waiting = buildCallbackEligibility(buildWaitingApprovalResultFixture());
  requireCondition(waiting.allowed === false && waiting.block_reason === "waiting_approval_callback_blocked", "waiting should be blocked");
}

function testApiResultSanitized() {
  const result = sanitizeFeishuApiResult({
    code: 0,
    msg: "success",
    data: {
      message_id: "om_safe",
      chat_id: "oc_secret_chat",
      tenant_key: "tenant_secret",
      msg_type: "text",
      create_time: "123",
    },
  });
  requireCondition(result.code === 0, "code should be kept");
  requireCondition(result.message_id === "om_safe", "message id should be kept");
  requireCondition(!JSON.stringify(result).includes("oc_secret_chat"), "chat id should not be kept");
  requireCondition(!JSON.stringify(result).includes("tenant_secret"), "tenant key should not be kept");
  assertNoSensitiveText("sanitized API result", result);
}

async function runChecks() {
  await testSuccessCallbackPayloadGenerated();
  await testFailedCallbackPayloadGenerated();
  await testWaitingApprovalCallbackBlocked();
  await testDuplicateCallbackBlocked();
  await testRealCallbackRequiresExplicitEnv();
  testMessageRedaction();
  testEligibilityRules();
  testApiResultSanitized();
}

if (require.main === module) {
  runChecks()
    .then(() => {
      console.log("Phase 21B Feishu Result Callback Lite tests passed.");
    })
    .catch((error) => {
      console.error(error && error.message ? error.message : error);
      process.exit(1);
    });
}

module.exports = { runChecks };
