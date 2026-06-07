const fs = require("fs");
const path = require("path");

const SCHEMA_VERSION = "13V-8A";
const TASK_ID = "mock_video_task_001";
const rootDir = path.resolve(__dirname, "..");
const outputDir = path.join(rootDir, "hermes_console", "data", "video_real_runs", TASK_ID);
const safeArtifactFiles = {
  safeResult: "safe_result.json",
  safeAdapterResult: "safe_adapter_result.json",
  status: "status.json",
  safeResultFollowUp: "safe_result.follow_up.json",
  safeAdapterResultFollowUp: "safe_adapter_result.follow_up.json",
  statusFollowUp: "status_follow_up.json",
  manualWebReconciliation: "manual_web_reconciliation.json",
};
const parserDiagnosisPath = path.join(outputDir, "parser_diagnosis.json");

function readJson(name) {
  return JSON.parse(fs.readFileSync(path.join(outputDir, name), "utf8"));
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function hasSafeWebTaskLink(...values) {
  return values.some((value) => {
    if (!value || typeof value !== "object") return false;
    const webTaskUrl = value.web_task_url || value.status_info?.web_task_url;
    return typeof webTaskUrl === "string" && webTaskUrl.startsWith("https://");
  });
}

function hasCompletedVideoLink(...values) {
  return values.some((value) => Array.isArray(value?.safe_outputs?.videos) && value.safe_outputs.videos.length > 0);
}

function buildDiagnosis(artifacts) {
  const manual = artifacts.manualWebReconciliation;
  const followUp = artifacts.safeAdapterResultFollowUp;
  const statusFollowUp = artifacts.statusFollowUp;
  const initialSafe = artifacts.safeResult;
  const initialAdapter = artifacts.safeAdapterResult;
  const completedLinkObtained = hasCompletedVideoLink(initialSafe, initialAdapter, artifacts.safeResultFollowUp, followUp);

  return {
    schema_version: SCHEMA_VERSION,
    task_id: TASK_ID,
    manual_web_status: manual.manual_web_status,
    hermes_follow_up_status: followUp.status || statusFollowUp.status,
    hermes_follow_up_reason: manual.hermes_follow_up_reason || followUp.failure_review?.safe_reason || "",
    completed_video_link_obtained_by_hermes: completedLinkObtained,
    safe_web_task_link_preserved: hasSafeWebTaskLink(initialSafe, initialAdapter, artifacts.status, followUp, statusFollowUp),
    direct_video_url: null,
    diagnosis: {
      likely_issue: "status_query_or_parser_did_not_extract_completed_video_link",
      possible_causes: [
        "status_query returned no completed video field",
        "status_query response schema differs from expected parser mapping",
        "web task succeeded but wrapper status endpoint does not expose direct video url",
        "Hermes parser only checked limited field names",
        "status query may need a different thread/task id field"
      ],
      parser_needs_fix: true,
      requires_new_submit: false,
      requires_retry: false,
      requires_raw_result_storage: false
    },
    recommended_next_steps: [
      "Add safe parser field mapping candidates for video_url/result_url/download_url/asset_url if available in safe response.",
      "Add a no-raw diagnostic mode that records only field names, not values.",
      "Keep web_task_url as safe fallback display link.",
      "Do not fabricate direct video_url."
    ],
    raw_blocked: true
  };
}

function main() {
  const artifacts = Object.fromEntries(
    Object.entries(safeArtifactFiles).map(([key, name]) => [key, readJson(name)])
  );
  const diagnosis = buildDiagnosis(artifacts);
  writeJson(parserDiagnosisPath, diagnosis);
  console.log(
    JSON.stringify(
      {
        task_id: TASK_ID,
        new_submit_triggered: false,
        retry_triggered: false,
        manual_web_status: diagnosis.manual_web_status,
        hermes_follow_up_status: diagnosis.hermes_follow_up_status,
        completed_video_link_obtained_by_hermes: diagnosis.completed_video_link_obtained_by_hermes,
        parser_needs_fix: diagnosis.diagnosis.parser_needs_fix,
        raw_blocked: diagnosis.raw_blocked
      },
      null,
      2
    )
  );
}

main();
