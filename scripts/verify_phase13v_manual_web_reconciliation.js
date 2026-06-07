const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const rootDir = path.resolve(__dirname, "..");
const outputDir = "hermes_console/data/video_real_runs/mock_video_task_001";
const reconciliationFile = `${outputDir}/manual_web_reconciliation.json`;
const checkedFiles = [
  "docs/phase13v_manual_web_success_reconciliation.md",
  reconciliationFile,
  "scripts/verify_phase13v_manual_web_reconciliation.js",
];

const brandTerms = ["\u5c0f\u7c73", "S" + "U7", "xia" + "omi", "Xia" + "omi"];
const blockedJsonKeys = [
  "access_key",
  "token",
  "api_key",
  "secret",
  "stdout",
  "stderr",
  "internal_path",
  "raw_payload",
  "request_body",
  "headers",
];

const report = {
  checked_files: checkedFiles,
  reconciliation_parse_result: [],
  reconciliation_field_result: [],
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
  push("reconciliation_parse_result", relativePath, true, "valid JSON");
  return value;
}

function verifyFields(value) {
  assertCondition(value.schema_version === "13V-7B", "schema_version must be 13V-7B");
  assertCondition(value.task_id === "mock_video_task_001", "task_id mismatch");
  assertCondition(value.skill_type === "video_generation", "skill_type mismatch");
  assertCondition(value.video_task_type === "text_to_video", "video_task_type mismatch");
  assertCondition(value.manual_web_status === "succeeded", "manual_web_status must be succeeded");
  assertCondition(value.hermes_follow_up_status === "failed", "hermes follow-up status must be failed");
  assertCondition(value.hermes_follow_up_reason === "SAFE_PROVIDER_REJECTED", "follow-up reason mismatch");
  assertCondition(value.completed_video_link_obtained_by_hermes === false, "Hermes must not have completed link");
  assertCondition(value.safe_web_task_link_preserved === true, "safe web task link must be preserved");
  assertCondition(value.direct_video_url === null, "direct_video_url must be null");
  assertCondition(value.status_query_parser_needs_fix === true, "parser diagnosis flag must be true");
  assertCondition(value.new_submit_triggered === false, "new submit must be false");
  assertCondition(value.retry_triggered === false, "retry must be false");
  assertCondition(value.raw_blocked === true, "raw_blocked must be true");
  push("reconciliation_field_result", reconciliationFile, true, "reconciliation fields valid");
}

function verifyBrandScan(relativePath) {
  const text = readText(relativePath);
  const hits = brandTerms.filter((term) => text.includes(term));
  assertCondition(hits.length === 0, `blocked brand terms found: ${hits.join(", ")}`);
  push("brand_scan_result", relativePath, true, "no blocked brand terms");
}

function verifySensitiveObject(relativePath, value) {
  const keyHits = collectPairs(value)
    .filter((pair) => blockedJsonKeys.includes(String(pair.key).toLowerCase()))
    .map((pair) => pair.path);
  assertCondition(keyHits.length === 0, `blocked sensitive JSON keys found: ${keyHits.join(", ")}`);
  push("sensitive_field_scan_result", relativePath, true, "no real sensitive values");
}

function verifyNoRawFiles() {
  const names = fs.readdirSync(filePath(outputDir));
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
  let reconciliation = null;

  for (const relativePath of checkedFiles) {
    try {
      verifyBrandScan(relativePath);
      if (relativePath.endsWith(".json")) {
        reconciliation = parseJson(relativePath);
        verifySensitiveObject(relativePath, reconciliation);
      } else {
        push("sensitive_field_scan_result", relativePath, true, "documentation/script mentions are allowed for rules");
      }
    } catch (error) {
      failed = true;
      push("brand_scan_result", relativePath, false, error.message);
    }
  }

  try {
    verifyFields(reconciliation);
    verifyNoRawFiles();
    verifyEnvLocalGitSafety();
  } catch (error) {
    failed = true;
    push("reconciliation_field_result", reconciliationFile, false, error.message);
  }

  console.log(JSON.stringify(report, null, 2));
  if (failed) {
    console.error("final FAIL");
    process.exit(1);
  }
  console.log("final PASS");
}

run();
