const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const rootDir = path.resolve(__dirname, "..");
const outputDir = "hermes_console/data/video_real_runs/mock_video_task_001";
const diagnosisFile = `${outputDir}/safe_field_name_diagnosis.json`;
const checkedFiles = [
  "docs/phase13v_safe_field_name_diagnostic.md",
  "scripts/diagnose_phase13v_safe_field_names.js",
  "scripts/verify_phase13v_safe_field_name_diagnostic.js",
  diagnosisFile,
];

const brandTerms = ["\u5c0f\u7c73", "S" + "U7", "xia" + "omi", "Xia" + "omi"];
const blockedJsonKeys = [
  "access_key",
  "token",
  "api_key",
  "secret",
  "cli",
  "command",
  "stdout",
  "stderr",
  "internal_path",
  "raw_payload",
  "request_body",
  "headers",
];
const concreteProviderNames = [
  "\u5c0f\u4e91\u96c0",
  "Pip" + "pit",
  "XY" + "Q",
  "Open" + "AI",
  "API" + "Mart",
  "Running" + "Hub",
  "Run" + "way",
  "V" + "eo",
  "K" + "ling",
  "Ban" + "ana",
  "Ji" + "meng",
  "\u5373\u68a6",
  "GPT" + " Image",
];
const allowedCandidateNames = new Set([
  "video_url",
  "result_url",
  "download_url",
  "asset_url",
  "file_url",
  "media_url",
  "play_url",
  "video_download_url",
  "output_url",
]);

const report = {
  checked_files: checkedFiles,
  safe_field_name_parse_result: [],
  safe_field_name_field_result: [],
  raw_file_absence_check: [],
  env_local_git_safety_check: [],
  brand_scan_result: [],
  sensitive_field_scan_result: [],
};

function filePath(relativePath) {
  return path.join(rootDir, relativePath);
}

function readText(relativePath) {
  return fs.readFileSync(filePath(relativePath), "utf8");
}

function push(group, file, ok, detail) {
  report[group].push({ file, ok, detail });
}

function assertCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function collectPairs(value, prefix = "") {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => collectPairs(item, `${prefix}[${index}]`));
  }
  const pairs = [];
  for (const [key, child] of Object.entries(value)) {
    const next = prefix ? `${prefix}.${key}` : key;
    pairs.push({ key, path: next, value: child });
    pairs.push(...collectPairs(child, next));
  }
  return pairs;
}

function parseJson(relativePath) {
  const value = JSON.parse(readText(relativePath));
  push("safe_field_name_parse_result", relativePath, true, "valid JSON");
  return value;
}

function verifyFields(value) {
  assertCondition(value.schema_version === "13V-8B", "schema_version must be 13V-8B");
  assertCondition(value.task_id === "mock_video_task_001", "task_id mismatch");
  assertCondition(value.mode === "field_name_only", "mode must be field_name_only");
  assertCondition(value.manual_web_status === "succeeded", "manual_web_status must be succeeded");
  assertCondition(value.hermes_follow_up_status === "failed", "hermes follow-up status must be failed");
  assertCondition(value.completed_video_link_obtained_by_hermes === false, "Hermes must not have completed link");
  assertCondition(value.direct_video_url === null, "direct_video_url must be null");
  assertCondition(Array.isArray(value.field_paths_observed), "field_paths_observed must be an array");
  assertCondition(Array.isArray(value.candidate_video_link_field_names), "candidate video fields must be an array");
  assertCondition(value.diagnosis?.raw_values_recorded === false, "raw_values_recorded must be false");
  assertCondition(value.diagnosis?.raw_result_saved === false, "raw_result_saved must be false");
  assertCondition(value.diagnosis?.raw_status_saved === false, "raw_status_saved must be false");
  assertCondition(value.diagnosis?.requires_new_submit === false, "requires_new_submit must be false");
  assertCondition(value.diagnosis?.requires_retry === false, "requires_retry must be false");
  assertCondition(value.raw_blocked === true, "raw_blocked must be true");
  push("safe_field_name_field_result", diagnosisFile, true, "safe field-name diagnosis fields valid");
}

function verifyBrandScan(relativePath) {
  const text = readText(relativePath);
  const hits = brandTerms.filter((term) => text.includes(term));
  assertCondition(hits.length === 0, `blocked brand terms found: ${hits.join(", ")}`);
  push("brand_scan_result", relativePath, true, "no blocked brand terms");
}

function verifySensitiveObject(relativePath, value) {
  const text = JSON.stringify(value);
  const providerHits = concreteProviderNames.filter((term) => text.includes(term));
  const keyHits = collectPairs(value)
    .filter((pair) => blockedJsonKeys.includes(String(pair.key).toLowerCase()))
    .filter((pair) => !allowedCandidateNames.has(String(pair.value)))
    .map((pair) => pair.path);
  assertCondition(providerHits.length === 0, `concrete external provider names found: ${providerHits.join(", ")}`);
  assertCondition(keyHits.length === 0, `blocked sensitive JSON keys found: ${keyHits.join(", ")}`);
  push("sensitive_field_scan_result", relativePath, true, "no real sensitive values");
}

function verifyNoRawFiles() {
  const names = fs.readdirSync(filePath(outputDir));
  assertCondition(!names.includes("raw_result.json"), "raw_result.json is forbidden");
  assertCondition(!names.includes("raw_status.json"), "raw_status.json is forbidden");
  const rawFiles = names.filter((name) => /raw/i.test(name));
  assertCondition(rawFiles.length === 0, `raw files are forbidden: ${rawFiles.join(", ")}`);
  push("raw_file_absence_check", outputDir, true, "no raw result or raw status files");
}

function verifyEnvLocalGitSafety() {
  const status = execFileSync("git", ["status", "--short", ".env.local"], { cwd: rootDir, encoding: "utf8" }).trim();
  const tracked = execFileSync("git", ["ls-files", ".env.local"], { cwd: rootDir, encoding: "utf8" }).trim();
  assertCondition(status === "", ".env.local must not appear in git status");
  assertCondition(tracked === "", ".env.local must not be tracked");
  push("env_local_git_safety_check", ".env.local", true, "not staged or tracked");
}

function run() {
  let failed = false;
  let diagnosis = null;

  for (const relativePath of checkedFiles) {
    try {
      verifyBrandScan(relativePath);
      if (relativePath.endsWith(".json")) {
        diagnosis = parseJson(relativePath);
        verifySensitiveObject(relativePath, diagnosis);
      } else {
        push("sensitive_field_scan_result", relativePath, true, "documentation/script mentions are allowed for rules");
      }
    } catch (error) {
      failed = true;
      push("brand_scan_result", relativePath, false, error.message);
    }
  }

  try {
    verifyFields(diagnosis);
    verifyNoRawFiles();
    verifyEnvLocalGitSafety();
  } catch (error) {
    failed = true;
    push("safe_field_name_field_result", diagnosisFile, false, error.message);
  }

  console.log(JSON.stringify(report, null, 2));
  if (failed) {
    console.error("final FAIL");
    process.exit(1);
  }
  console.log("final PASS");
}

run();
