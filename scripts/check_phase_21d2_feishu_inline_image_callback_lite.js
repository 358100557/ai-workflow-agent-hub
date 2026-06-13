"use strict";

const fs = require("fs");
const path = require("path");

const {
  REAL_IMAGE_CALLBACK_CONFIRM_ENV,
  buildImpactChecklist,
  buildImageCallbackEligibility,
  buildWaitingApprovalResultFixture,
  latestPhase21AResultRecord,
  resultWithImageArtifact,
  resultWithPlaceholderArtifact,
  runFeishuInlineImageCallbackLite,
} = require("./phase_21d2_feishu_inline_image_callback_lite");

const ROOT = path.resolve(__dirname, "..");
const DEFAULT_STATE_PATH = path.resolve(ROOT, "runtime", "phase21d2_inline_image_callback_state.json");

function parseArgs(argv) {
  return {
    realFeishuImageCallback: argv.includes("--real-feishu-image-callback"),
  };
}

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function createMockArtifact(name = "image-001.png") {
  const dir = path.resolve(ROOT, "output", "phase21d2_mock_artifacts");
  fs.mkdirSync(dir, { recursive: true });
  const fullPath = path.resolve(dir, name);
  fs.writeFileSync(fullPath, Buffer.from("89504e470d0a1a0a", "hex"));
  return path.relative(ROOT, fullPath).replace(/\\/g, "/");
}

function cleanupMockArtifacts() {
  fs.rmSync(path.resolve(ROOT, "output", "phase21d2_mock_artifacts"), { recursive: true, force: true });
}

function readRealCallbackState() {
  try {
    const payload = JSON.parse(fs.readFileSync(DEFAULT_STATE_PATH, "utf8"));
    return {
      sentTaskIds: new Set(Array.isArray(payload.sent_task_ids) ? payload.sent_task_ids : []),
    };
  } catch (_error) {
    return { sentTaskIds: new Set() };
  }
}

function writeRealCallbackState(callbackState) {
  fs.mkdirSync(path.dirname(DEFAULT_STATE_PATH), { recursive: true });
  const payload = {
    phase: "21D-2",
    sent_task_ids: Array.from(callbackState.sentTaskIds || []),
    updated_at: new Date().toISOString(),
  };
  fs.writeFileSync(DEFAULT_STATE_PATH, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

function mockSenderSuccess() {
  return async () => ({
    ok: true,
    api_result: {
      upload: {
        code: 0,
        msg: "mock_image_uploaded",
        data: { image_key: "phase21d2_mock_image_key" },
      },
      message: {
        code: 0,
        msg: "mock_image_sent",
        data: {
          message_id: "phase21d2_mock_message",
          msg_type: "image",
          create_time: "mock_time",
        },
      },
    },
  });
}

function mockSenderFailure() {
  return async () => ({
    ok: false,
    api_result: {
      upload: { code: 999, msg: "mock_upload_failed" },
      message: { code: -1, msg: "not_sent" },
    },
  });
}

function printCase(label, summary) {
  console.log(`${label}: ${summary.result}`);
  console.log(`- image_uploaded: ${summary.image_uploaded}`);
  console.log(`- feishu_image_callback_sent: ${summary.feishu_image_callback_sent}`);
  console.log(`- callback_status: ${summary.callback_status}`);
  console.log(`- callback_sent_once: ${summary.callback_sent_once}`);
  console.log(`- uploaded_image_count: ${summary.uploaded_image_count}`);
  if (summary.block_reason) console.log(`- block_reason: ${summary.block_reason}`);
  if (summary.error_summary) console.log(`- error_summary: ${summary.error_summary}`);
}

function inspectFeishuImageHelpers() {
  const senderPath = path.resolve(ROOT, "hermes", "notify", "feishu_sender.py");
  const text = fs.existsSync(senderPath) ? fs.readFileSync(senderPath, "utf8") : "";
  return {
    feishu_image_upload_helper_exists: text.includes("def upload_feishu_image"),
    feishu_send_image_message_helper_exists: text.includes("def send_feishu_image_message"),
    feishu_send_transport: "bot_api",
    requires_image_key_or_media_key: true,
  };
}

function printImpactChecklist() {
  console.log("Impact Checklist");
  for (const [key, value] of Object.entries(buildImpactChecklist())) {
    console.log(`- ${key}: ${value}`);
  }
}

async function runMockSuite() {
  cleanupMockArtifacts();
  const artifactPath = createMockArtifact("image-001.png");

  const success = await runFeishuInlineImageCallbackLite(resultWithImageArtifact(artifactPath), {
    sender: mockSenderSuccess(),
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(success.result === "PASS", "success inline image callback should pass");
  requireCondition(success.artifact_file_exists === true, "success artifact should exist");
  requireCondition(success.image_uploaded === true, "mock image upload should be true");
  requireCondition(success.image_key_present === true, "mock image key should be present");
  requireCondition(success.feishu_image_callback_sent === true, "mock image callback should be sent");
  requireCondition(success.uploaded_image_count === 1, "mock should upload one image");
  requireCondition(success.callback_sent_once === true, "mock callback should be sent once");

  const waiting = await runFeishuInlineImageCallbackLite(buildWaitingApprovalResultFixture(), {
    sender: mockSenderSuccess(),
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(waiting.result === "BLOCKED", "waiting should be blocked");
  requireCondition(waiting.block_reason === "waiting_approval_image_callback_blocked", "waiting block reason required");
  requireCondition(waiting.feishu_image_callback_sent === false, "waiting callback must not send");

  const placeholder = await runFeishuInlineImageCallbackLite(resultWithPlaceholderArtifact(artifactPath), {
    sender: mockSenderSuccess(),
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(placeholder.result === "BLOCKED", "placeholder should be blocked");
  requireCondition(placeholder.block_reason === "placeholder_image_blocked", "placeholder block reason required");
  requireCondition(placeholder.fallback_text_callback_available === true, "placeholder fallback should be available");

  const missing = await runFeishuInlineImageCallbackLite(resultWithImageArtifact("output/phase21d2_mock_artifacts/missing.png"), {
    sender: mockSenderSuccess(),
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(missing.result === "BLOCKED", "missing artifact should be blocked");
  requireCondition(missing.block_reason === "artifact_file_missing", "missing artifact reason required");
  requireCondition(missing.fallback_text_callback_available === true, "missing fallback should be available");

  const duplicateState = { sentTaskIds: new Set() };
  const duplicateFirst = await runFeishuInlineImageCallbackLite(resultWithImageArtifact(artifactPath), {
    sender: mockSenderSuccess(),
    callbackState: duplicateState,
  });
  const duplicateSecond = await runFeishuInlineImageCallbackLite(resultWithImageArtifact(artifactPath), {
    sender: mockSenderSuccess(),
    callbackState: duplicateState,
  });
  requireCondition(duplicateFirst.result === "PASS", "first duplicate callback should pass");
  requireCondition(duplicateSecond.result === "BLOCKED", "duplicate image callback should be blocked");
  requireCondition(duplicateSecond.block_reason === "duplicate_image_callback_blocked", "duplicate reason required");
  requireCondition(duplicateSecond.callback_sent_once === true, "duplicate should prove prior send");

  const uploadFailure = await runFeishuInlineImageCallbackLite(resultWithImageArtifact(artifactPath), {
    sender: mockSenderFailure(),
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(uploadFailure.result === "SAFE_FAIL", "upload failure should be safe fail");
  requireCondition(uploadFailure.image_upload_failed === true, "upload failure flag required");
  requireCondition(uploadFailure.feishu_image_callback_sent === false, "failed upload must not send image callback");
  requireCondition(uploadFailure.fallback_text_callback_available === true, "upload failure fallback should be available");

  console.log("Phase 21D-2 Feishu Inline Image Callback Lite mock checks");
  printCase("- mock success inline image callback", success);
  printCase("- mock waiting_approval image callback blocked", waiting);
  printCase("- mock placeholder image blocked", placeholder);
  printCase("- mock missing artifact blocked", missing);
  printCase("- mock duplicate image callback blocked", duplicateSecond);
  printCase("- mock upload failure fallback", uploadFailure);
  printImpactChecklist();
  cleanupMockArtifacts();
  return { success, waiting, placeholder, missing, duplicateSecond, uploadFailure };
}

async function runRealSmoke() {
  const record = latestPhase21AResultRecord();
  if (!record) {
    console.log("Phase 21D-2 real Feishu inline image smoke");
    console.log("- latest_phase21a_result_found: false");
    console.log("- real Feishu image upload smoke: SKIPPED");
    console.log("- result: SAFE_FAIL");
    return { result: "SAFE_FAIL", block_reason: "phase21a_result_not_found" };
  }
  const callbackState = readRealCallbackState();
  const eligibility = buildImageCallbackEligibility(record.result, callbackState);
  if (!eligibility.allowed) {
    console.log("Phase 21D-2 real Feishu inline image smoke");
    console.log("- latest_phase21a_result_found: true");
    console.log(`- block_reason: ${eligibility.block_reason}`);
    console.log("- real Feishu image upload smoke: SKIPPED");
    console.log("- result: SAFE_FAIL");
    return { result: "SAFE_FAIL", block_reason: eligibility.block_reason };
  }

  const summary = await runFeishuInlineImageCallbackLite(record.result, {
    realFeishuImageCallback: true,
    callbackState,
  });
  if (summary.result === "PASS") writeRealCallbackState(callbackState);
  console.log("Phase 21D-2 real Feishu inline image smoke");
  console.log(`- artifact_file_exists: ${summary.artifact_file_exists}`);
  console.log(`- artifact_file_size_bytes: ${summary.artifact_file_size_bytes}`);
  console.log(`- image_uploaded: ${summary.image_uploaded}`);
  console.log(`- image_key_present: ${summary.image_key_present}`);
  console.log(`- feishu_image_callback_sent: ${summary.feishu_image_callback_sent}`);
  console.log(`- callback_type: ${summary.callback_type}`);
  console.log(`- callback_status: ${summary.callback_status}`);
  console.log(`- callback_sent_once: ${summary.callback_sent_once}`);
  console.log(`- uploaded_image_count: ${summary.uploaded_image_count}`);
  console.log(`- rich_card_sent: ${summary.rich_card_sent}`);
  console.log(`- frontend_modified: ${summary.frontend_modified}`);
  console.log(`- provider_called_by_callback: ${summary.provider_called_by_callback}`);
  console.log(`- real_run_called_by_callback: ${summary.real_run_called_by_callback}`);
  if (summary.error_summary) console.log(`- error_summary: ${summary.error_summary}`);
  console.log(`- result: ${summary.result}`);
  return summary;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const helpers = inspectFeishuImageHelpers();
  console.log("Phase 21D-2 Feishu Inline Image Callback Lite helper inspection");
  console.log(`- feishu_image_upload_helper_exists: ${helpers.feishu_image_upload_helper_exists}`);
  console.log(`- feishu_send_image_message_helper_exists: ${helpers.feishu_send_image_message_helper_exists}`);
  console.log(`- feishu_send_transport: ${helpers.feishu_send_transport}`);
  console.log(`- requires_image_key_or_media_key: ${helpers.requires_image_key_or_media_key}`);

  if (args.realFeishuImageCallback) {
    if (String(process.env[REAL_IMAGE_CALLBACK_CONFIRM_ENV] || "").toLowerCase() !== "true") {
      console.log("Phase 21D-2 real Feishu inline image smoke");
      console.log("- real Feishu image upload smoke: SKIPPED");
      console.log("- block_reason: real_image_callback_confirm_missing");
      console.log("- result: SAFE_FAIL");
      return;
    }
    await runRealSmoke();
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
