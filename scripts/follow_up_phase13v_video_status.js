const fs = require("fs");
const path = require("path");
const {
  followUpXiaoyunqueVideoStatus,
  buildSafeVideoStatusFollowUp,
} = require("./xiaoyunqueVideoRealRunAdapter");

const SCHEMA_VERSION = "13V-7A";
const TASK_ID = "mock_video_task_001";
const OUTPUT_DIR = path.join(__dirname, "..", "hermes_console", "data", "video_real_runs", TASK_ID);
const BASE_SAFE_RESULT = path.join(OUTPUT_DIR, "safe_result.json");
const BASE_SAFE_ADAPTER_RESULT = path.join(OUTPUT_DIR, "safe_adapter_result.json");
const BASE_STATUS = path.join(OUTPUT_DIR, "status.json");
const STATUS_FOLLOW_UP = path.join(OUTPUT_DIR, "status_follow_up.json");
const SAFE_RESULT_FOLLOW_UP = path.join(OUTPUT_DIR, "safe_result.follow_up.json");
const SAFE_ADAPTER_RESULT_FOLLOW_UP = path.join(OUTPUT_DIR, "safe_adapter_result.follow_up.json");
const FAILURE_REVIEW_FOLLOW_UP = path.join(OUTPUT_DIR, "failure_review.follow_up.json");

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function extractThreadId(webTaskUrl) {
  if (!webTaskUrl || typeof webTaskUrl !== "string") return "";
  try {
    const parsed = new URL(webTaskUrl);
    return parsed.searchParams.get("thread_id") || "";
  } catch (_error) {
    return "";
  }
}

function resolveWebTaskUrl(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.startsWith("https://")) return value;
  }
  return "";
}

function buildStatusFollowUp(safeAdapterResult) {
  return {
    schema_version: SCHEMA_VERSION,
    task_id: TASK_ID,
    skill_type: "video_generation",
    video_task_type: "text_to_video",
    status: safeAdapterResult.status,
    safe_to_display: true,
    safe_message: safeAdapterResult.status_info?.safe_message || "Safe video status follow-up completed.",
    web_task_url: safeAdapterResult.status_info?.web_task_url || "",
    completed_video_link_present: Array.isArray(safeAdapterResult.safe_outputs?.videos)
      && safeAdapterResult.safe_outputs.videos.length > 0,
    raw_blocked: true,
  };
}

function buildSafeResultFollowUp(safeAdapterResult) {
  return {
    schema_version: SCHEMA_VERSION,
    task_id: TASK_ID,
    skill_type: "video_generation",
    video_task_type: "text_to_video",
    ok: safeAdapterResult.ok,
    status: safeAdapterResult.status,
    safe_outputs: safeAdapterResult.safe_outputs,
    status_info: safeAdapterResult.status_info,
    failure_review: safeAdapterResult.failure_review || null,
    raw_blocked: true,
  };
}

function buildSafeFailureAdapterResult(code, webTaskUrl = "") {
  return {
    schema_version: SCHEMA_VERSION,
    task_id: TASK_ID,
    skill_type: "video_generation",
    video_task_type: "text_to_video",
    ok: false,
    status: "failed",
    items: [],
    safe_outputs: { videos: [] },
    status_info: {
      status: "failed",
      safe_message: "Video status follow-up failed without exposing raw details.",
      web_task_url: webTaskUrl,
    },
    warnings: [],
    errors: [
      {
        code,
        message: "Safe status follow-up did not return a usable status.",
      },
    ],
    failure_review: {
      summary: "The existing video task status follow-up did not complete safely.",
      safe_reason: code,
      next_action: "Review the existing web task privately before planning any later action.",
      retryable: false,
      error_codes: [code],
    },
    raw_blocked: true,
  };
}

function safeErrorCode(error) {
  const code = error?.message || "";
  return /^[A-Z0-9_]+$/.test(code) ? code : "SAFE_STATUS_FOLLOW_UP_FAILED";
}

async function main() {
  const baseSafeResult = readJson(BASE_SAFE_RESULT);
  const baseSafeAdapterResult = readJson(BASE_SAFE_ADAPTER_RESULT);
  const baseStatus = readJson(BASE_STATUS);
  const webTaskUrl = resolveWebTaskUrl(
    baseStatus.web_task_url,
    baseSafeAdapterResult.status_info?.web_task_url,
    baseSafeResult.status_info?.web_task_url
  );
  const threadId = extractThreadId(webTaskUrl);

  console.log(
    JSON.stringify(
      {
        task_id: TASK_ID,
        status_query_only: true,
        new_task_submitted: false,
        thread_id_present: Boolean(threadId),
        web_task_url_present: Boolean(webTaskUrl),
        raw_output_blocked: true,
      },
      null,
      2
    )
  );

  let safeAdapterResult;
  try {
    if (!threadId) throw new Error("SAFE_THREAD_ID_REQUIRED");
    const followUp = await followUpXiaoyunqueVideoStatus({
      thread_id: threadId,
      run_id: "",
      after_seq: 0,
      web_task_url: webTaskUrl,
    });
    safeAdapterResult = followUp.safe_adapter_result;
  } catch (error) {
    safeAdapterResult = buildSafeFailureAdapterResult(safeErrorCode(error), webTaskUrl);
  }

  const statusFollowUp = buildStatusFollowUp(safeAdapterResult);
  const safeResultFollowUp = buildSafeResultFollowUp(safeAdapterResult);
  writeJson(STATUS_FOLLOW_UP, statusFollowUp);
  writeJson(SAFE_RESULT_FOLLOW_UP, safeResultFollowUp);
  writeJson(SAFE_ADAPTER_RESULT_FOLLOW_UP, safeAdapterResult);
  if (safeAdapterResult.status === "failed" && safeAdapterResult.failure_review) {
    writeJson(FAILURE_REVIEW_FOLLOW_UP, {
      schema_version: SCHEMA_VERSION,
      task_id: TASK_ID,
      skill_type: "video_generation",
      video_task_type: "text_to_video",
      failure_review: safeAdapterResult.failure_review,
      raw_blocked: true,
    });
  }

  console.log(
    JSON.stringify(
      {
        ok: safeAdapterResult.ok,
        status: safeAdapterResult.status,
        video_count: safeAdapterResult.safe_outputs?.videos?.length || 0,
        web_task_url_present: Boolean(safeAdapterResult.status_info?.web_task_url),
        raw_blocked: safeAdapterResult.raw_blocked === true,
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  const safeAdapterResult = buildSafeFailureAdapterResult(safeErrorCode(error), "");
  writeJson(STATUS_FOLLOW_UP, buildStatusFollowUp(safeAdapterResult));
  writeJson(SAFE_RESULT_FOLLOW_UP, buildSafeResultFollowUp(safeAdapterResult));
  writeJson(SAFE_ADAPTER_RESULT_FOLLOW_UP, safeAdapterResult);
  writeJson(FAILURE_REVIEW_FOLLOW_UP, {
    schema_version: SCHEMA_VERSION,
    task_id: TASK_ID,
    skill_type: "video_generation",
    video_task_type: "text_to_video",
    failure_review: safeAdapterResult.failure_review,
    raw_blocked: true,
  });
  console.error("safe status follow-up failed");
  process.exit(1);
});
