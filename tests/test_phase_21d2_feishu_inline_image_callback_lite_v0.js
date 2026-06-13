"use strict";

const fs = require("fs");
const path = require("path");

const {
  buildImageCallbackEligibility,
  buildWaitingApprovalResultFixture,
  resultWithImageArtifact,
  resultWithPlaceholderArtifact,
  runFeishuInlineImageCallbackLite,
} = require("../scripts/phase_21d2_feishu_inline_image_callback_lite");

const ROOT = path.resolve(__dirname, "..");

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function createMockArtifact(name = "image-001.png") {
  const dir = path.resolve(ROOT, "output", "phase21d2_test_artifacts");
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.resolve(dir, name);
  fs.writeFileSync(filePath, Buffer.from("89504e470d0a1a0a", "hex"));
  return path.relative(ROOT, filePath).replace(/\\/g, "/");
}

function cleanupMockArtifacts() {
  fs.rmSync(path.resolve(ROOT, "output", "phase21d2_test_artifacts"), { recursive: true, force: true });
}

function mockSenderSuccess(state = { calls: 0 }) {
  return async () => {
    state.calls += 1;
    return {
      ok: true,
      api_result: {
        upload: {
          code: 0,
          msg: "mock_image_uploaded",
          data: { image_key: "phase21d2_test_image_key" },
        },
        message: {
          code: 0,
          msg: "mock_image_sent",
          data: {
            message_id: "phase21d2_test_message",
            msg_type: "image",
            create_time: "mock_time",
          },
        },
      },
    };
  };
}

function mockSenderFailure(state = { calls: 0 }) {
  return async () => {
    state.calls += 1;
    return {
      ok: false,
      api_result: {
        upload: { code: 999, msg: "mock_upload_failed" },
        message: { code: -1, msg: "not_sent" },
      },
    };
  };
}

async function testSuccessInlineImageCallback() {
  const artifactPath = createMockArtifact();
  const callState = { calls: 0 };
  const summary = await runFeishuInlineImageCallbackLite(resultWithImageArtifact(artifactPath), {
    sender: mockSenderSuccess(callState),
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(summary.result === "PASS", "success inline image callback should pass");
  requireCondition(summary.artifact_file_exists === true, "artifact should exist");
  requireCondition(summary.artifact_file_size_bytes > 0, "artifact size should be positive");
  requireCondition(summary.artifact_source === "real_provider", "artifact source should be real provider");
  requireCondition(summary.is_placeholder === false, "artifact should not be placeholder");
  requireCondition(summary.image_uploaded === true, "image should be uploaded in mock");
  requireCondition(summary.image_key_present === true, "image key should be present in mock");
  requireCondition(summary.feishu_image_callback_sent === true, "image callback should be sent in mock");
  requireCondition(summary.callback_type === "result_image", "callback type should be result image");
  requireCondition(summary.uploaded_image_count === 1, "one image should be uploaded");
  requireCondition(summary.callback_sent_once === true, "callback should be sent once");
  requireCondition(summary.rich_card_sent === false, "rich card must not be sent");
  requireCondition(summary.frontend_modified === false, "frontend must not be modified");
  requireCondition(summary.provider_called_by_callback === false, "callback must not call provider");
  requireCondition(summary.real_run_called_by_callback === false, "callback must not call real-run");
  requireCondition(callState.calls === 1, "sender should be called once");
}

async function testWaitingApprovalBlocked() {
  const callState = { calls: 0 };
  const summary = await runFeishuInlineImageCallbackLite(buildWaitingApprovalResultFixture(), {
    sender: mockSenderSuccess(callState),
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(summary.result === "BLOCKED", "waiting approval should be blocked");
  requireCondition(summary.block_reason === "waiting_approval_image_callback_blocked", "waiting block reason required");
  requireCondition(summary.image_uploaded === false, "waiting should not upload");
  requireCondition(summary.feishu_image_callback_sent === false, "waiting should not send image callback");
  requireCondition(callState.calls === 0, "waiting should not call sender");
}

async function testPlaceholderBlocked() {
  const artifactPath = createMockArtifact("placeholder.png");
  const callState = { calls: 0 };
  const summary = await runFeishuInlineImageCallbackLite(resultWithPlaceholderArtifact(artifactPath), {
    sender: mockSenderSuccess(callState),
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(summary.result === "BLOCKED", "placeholder should be blocked");
  requireCondition(summary.block_reason === "placeholder_image_blocked", "placeholder block reason required");
  requireCondition(summary.fallback_text_callback_available === true, "placeholder fallback should be available");
  requireCondition(callState.calls === 0, "placeholder should not call sender");
}

async function testMissingArtifactBlocked() {
  const callState = { calls: 0 };
  const summary = await runFeishuInlineImageCallbackLite(resultWithImageArtifact("output/phase21d2_test_artifacts/missing.png"), {
    sender: mockSenderSuccess(callState),
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(summary.result === "BLOCKED", "missing artifact should be blocked");
  requireCondition(summary.block_reason === "artifact_file_missing", "missing artifact reason required");
  requireCondition(summary.fallback_text_callback_available === true, "missing fallback should be available");
  requireCondition(callState.calls === 0, "missing artifact should not call sender");
}

async function testDuplicateBlocked() {
  const artifactPath = createMockArtifact("duplicate.png");
  const callState = { calls: 0 };
  const callbackState = { sentTaskIds: new Set() };
  const first = await runFeishuInlineImageCallbackLite(resultWithImageArtifact(artifactPath), {
    sender: mockSenderSuccess(callState),
    callbackState,
  });
  const second = await runFeishuInlineImageCallbackLite(resultWithImageArtifact(artifactPath), {
    sender: mockSenderSuccess(callState),
    callbackState,
  });
  requireCondition(first.result === "PASS", "first callback should pass");
  requireCondition(second.result === "BLOCKED", "duplicate should be blocked");
  requireCondition(second.block_reason === "duplicate_image_callback_blocked", "duplicate reason required");
  requireCondition(second.callback_sent_once === true, "duplicate should prove prior send");
  requireCondition(callState.calls === 1, "sender should only be called once");
}

async function testUploadFailureSafeFail() {
  const artifactPath = createMockArtifact("upload-failure.png");
  const callState = { calls: 0 };
  const summary = await runFeishuInlineImageCallbackLite(resultWithImageArtifact(artifactPath), {
    sender: mockSenderFailure(callState),
    callbackState: { sentTaskIds: new Set() },
  });
  requireCondition(summary.result === "SAFE_FAIL", "upload failure should be safe fail");
  requireCondition(summary.image_upload_failed === true, "upload failure flag required");
  requireCondition(summary.image_uploaded === false, "failed upload should not mark image uploaded");
  requireCondition(summary.feishu_image_callback_sent === false, "failed upload should not mark callback sent");
  requireCondition(summary.fallback_text_callback_available === true, "failure fallback should be available");
  requireCondition(summary.frontend_modified === false, "failure must not modify frontend");
  requireCondition(summary.real_run_called_by_callback === false, "failure must not call real-run");
  requireCondition(callState.calls === 1, "failure sender should be called once");
}

function testEligibilityRejectsInvalidArtifacts() {
  const artifactPath = createMockArtifact("eligibility.png");
  const multi = buildImageCallbackEligibility(resultWithImageArtifact(artifactPath, {
    generated_images_count: 2,
    outputs_images_length: 2,
    outputs: {
      images: [
        {
          filename: "image-001.png",
          relative_path: artifactPath,
          path: artifactPath,
          source: "real_provider",
          is_placeholder: false,
          persisted: true,
        },
        {
          filename: "image-002.png",
          relative_path: artifactPath,
          path: artifactPath,
          source: "real_provider",
          is_placeholder: false,
          persisted: true,
        },
      ],
    },
  }));
  requireCondition(multi.allowed === false && multi.block_reason === "image_count_not_one", "multi image should be blocked");

  const mockSource = buildImageCallbackEligibility(resultWithImageArtifact(artifactPath, {
    outputs: {
      images: [
        {
          filename: "image-001.png",
          relative_path: artifactPath,
          path: artifactPath,
          source: "mock_provider",
          is_placeholder: false,
          persisted: true,
        },
      ],
    },
  }));
  requireCondition(mockSource.allowed === false && mockSource.block_reason === "artifact_source_not_real_provider", "mock source should be blocked");
}

async function runChecks() {
  cleanupMockArtifacts();
  testEligibilityRejectsInvalidArtifacts();
  await testSuccessInlineImageCallback();
  await testWaitingApprovalBlocked();
  await testPlaceholderBlocked();
  await testMissingArtifactBlocked();
  await testDuplicateBlocked();
  await testUploadFailureSafeFail();
  cleanupMockArtifacts();
}

if (require.main === module) {
  runChecks()
    .then(() => {
      console.log("Phase 21D-2 Feishu Inline Image Callback Lite tests passed.");
    })
    .catch((error) => {
      cleanupMockArtifacts();
      console.error(error && error.message ? error.message : error);
      process.exit(1);
    });
}

module.exports = { runChecks };
