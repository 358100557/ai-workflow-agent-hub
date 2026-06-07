const fs = require("fs");
const path = require("path");

const SCHEMA_VERSION = "13V-8B";
const TASK_ID = "mock_video_task_001";
const rootDir = path.resolve(__dirname, "..");
const outputDir = path.join(rootDir, "hermes_console", "data", "video_real_runs", TASK_ID);
const sourceArtifacts = [
  "safe_result.json",
  "safe_adapter_result.json",
  "status.json",
  "safe_result.follow_up.json",
  "safe_adapter_result.follow_up.json",
  "status_follow_up.json",
  "manual_web_reconciliation.json",
  "parser_diagnosis.json",
];
const outputFile = path.join(outputDir, "safe_field_name_diagnosis.json");

function readJson(name) {
  return JSON.parse(fs.readFileSync(path.join(outputDir, name), "utf8"));
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function collectFieldPaths(value, prefix = "") {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) {
    if (!prefix) return [];
    return [prefix];
  }
  const paths = [];
  for (const [key, child] of Object.entries(value)) {
    const next = prefix ? `${prefix}.${key}` : key;
    paths.push(next);
    paths.push(...collectFieldPaths(child, next));
  }
  return paths;
}

function uniqueSorted(values) {
  return Array.from(new Set(values)).sort((a, b) => a.localeCompare(b));
}

function main() {
  const artifacts = Object.fromEntries(sourceArtifacts.map((name) => [name, readJson(name)]));
  const manual = artifacts["manual_web_reconciliation.json"];
  const parserDiagnosis = artifacts["parser_diagnosis.json"];
  const fieldPathsObserved = uniqueSorted(
    Object.values(artifacts).flatMap((artifact) => collectFieldPaths(artifact))
  );

  const diagnosis = {
    schema_version: SCHEMA_VERSION,
    task_id: TASK_ID,
    mode: "field_name_only",
    source_artifacts: sourceArtifacts,
    manual_web_status: manual.manual_web_status,
    hermes_follow_up_status: manual.hermes_follow_up_status,
    completed_video_link_obtained_by_hermes: manual.completed_video_link_obtained_by_hermes,
    direct_video_url: null,
    field_paths_observed: fieldPathsObserved,
    candidate_video_link_field_names: [
      "video_url",
      "result_url",
      "download_url",
      "asset_url",
      "file_url",
      "media_url",
      "play_url",
      "video_download_url",
      "output_url"
    ],
    candidate_web_task_field_names: [
      "web_task_url",
      "task_url",
      "thread_url",
      "workspace_url"
    ],
    candidate_status_field_names: [
      "status",
      "state",
      "task_status",
      "generation_status",
      "progress_status"
    ],
    diagnosis: {
      parser_needs_candidate_mapping: Boolean(parserDiagnosis.diagnosis?.parser_needs_fix),
      raw_values_recorded: false,
      raw_result_saved: false,
      raw_status_saved: false,
      requires_new_submit: false,
      requires_retry: false
    },
    recommended_next_steps: [
      "Add safe candidate field mapping to parser.",
      "If future safe status query returns one of the candidate fields, normalize it into safe_outputs.videos[].url.",
      "Keep web_task_url as fallback when direct video link is unavailable.",
      "Do not fabricate direct_video_url."
    ],
    raw_blocked: true
  };

  writeJson(outputFile, diagnosis);
  console.log(
    JSON.stringify(
      {
        task_id: TASK_ID,
        mode: diagnosis.mode,
        field_path_count: diagnosis.field_paths_observed.length,
        raw_values_recorded: diagnosis.diagnosis.raw_values_recorded,
        raw_blocked: diagnosis.raw_blocked,
        new_submit_triggered: false,
        retry_triggered: false
      },
      null,
      2
    )
  );
}

main();
