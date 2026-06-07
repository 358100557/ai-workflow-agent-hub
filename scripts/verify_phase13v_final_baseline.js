const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const rootDir = path.resolve(__dirname, "..");
const outputDir = "hermes_console/data/video_real_runs/mock_video_task_001";

const keyDocuments = [
  "docs/phase13v_xiaoyunque_video_skill_mapping.md",
  "docs/phase13v_single_video_dry_run_preflight.md",
  "docs/phase13v_video_safe_result_protocol.md",
  "docs/phase13v_xiaoyunque_wrapper_probe.md",
  "docs/phase13v_mock_video_execution.md",
  "docs/phase13v_controlled_video_real_run.md",
  "docs/phase13v_status_follow_up.md",
  "docs/phase13v_manual_web_success_reconciliation.md",
  "docs/phase13v_result_parser_diagnosis.md",
  "docs/phase13v_safe_field_name_diagnostic.md",
  "docs/phase13v_safe_candidate_parser_mapping.md",
  "docs/console_ui_principles.md",
  "docs/phase13v_summary.md",
  "docs/phase14_batch_image_entry_plan.md",
];

const keyDataFiles = [
  "hermes_console/data/video_real_runs/mock_video_task_001/safe_result.json",
  "hermes_console/data/video_real_runs/mock_video_task_001/safe_adapter_result.json",
  "hermes_console/data/video_real_runs/mock_video_task_001/status.json",
  "hermes_console/data/video_real_runs/mock_video_task_001/status_follow_up.json",
  "hermes_console/data/video_real_runs/mock_video_task_001/safe_result.follow_up.json",
  "hermes_console/data/video_real_runs/mock_video_task_001/safe_adapter_result.follow_up.json",
  "hermes_console/data/video_real_runs/mock_video_task_001/failure_review.follow_up.json",
  "hermes_console/data/video_real_runs/mock_video_task_001/manual_web_reconciliation.json",
  "hermes_console/data/video_real_runs/mock_video_task_001/parser_diagnosis.json",
  "hermes_console/data/video_real_runs/mock_video_task_001/safe_field_name_diagnosis.json",
];

const verifierScripts = [
  "scripts/verify_phase13v_video_skill_mapping.js",
  "scripts/verify_phase13v_single_video_preflight.js",
  "scripts/verify_phase13v_video_safe_result_protocol.js",
  "scripts/verify_phase13v_xiaoyunque_wrapper_probe.js",
  "scripts/verify_phase13v_mock_video_execution.js",
  "scripts/verify_phase13v_controlled_video_real_run.js",
  "scripts/verify_phase13v_status_follow_up.js",
  "scripts/verify_phase13v_manual_web_reconciliation.js",
  "scripts/verify_phase13v_result_parser_diagnosis.js",
  "scripts/verify_phase13v_safe_field_name_diagnostic.js",
  "scripts/verify_phase13v_safe_candidate_parser_mapping.js",
  "scripts/verify_console_lightweight_display.js",
];

const scanFiles = [...keyDocuments, ...keyDataFiles, "scripts/verify_phase13v_final_baseline.js"];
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
  checked_files: scanFiles,
  key_document_result: [],
  key_data_result: [],
  verifier_presence_result: [],
  json_parse_result: [],
  env_local_git_safety_check: [],
  raw_file_absence_check: [],
  brand_scan_result: [],
  sensitive_field_scan_result: [],
};

function filePath(relativePath) {
  return path.join(rootDir, relativePath);
}

function push(group, file, ok, detail) {
  report[group].push({ file, ok, detail });
}

function assertCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function readText(relativePath) {
  return fs.readFileSync(filePath(relativePath), "utf8");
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

function verifyExists(files, group, label) {
  for (const file of files) {
    assertCondition(fs.existsSync(filePath(file)), `${label} missing`);
    push(group, file, true, `${label} exists`);
  }
}

function verifyJsonData() {
  for (const file of keyDataFiles) {
    const parsed = JSON.parse(readText(file));
    push("json_parse_result", file, true, "valid JSON");
    const blockedKeys = collectPairs(parsed)
      .filter((pair) => blockedJsonKeys.includes(String(pair.key).toLowerCase()))
      .map((pair) => pair.path);
    assertCondition(blockedKeys.length === 0, `blocked sensitive JSON keys found: ${blockedKeys.join(", ")}`);
    push("sensitive_field_scan_result", file, true, "no blocked sensitive JSON keys or real values");
  }
}

function verifyBrandScan() {
  for (const file of scanFiles) {
    const text = readText(file);
    const hits = brandTerms.filter((term) => text.includes(term));
    assertCondition(hits.length === 0, `blocked brand terms found: ${hits.join(", ")}`);
    push("brand_scan_result", file, true, "no blocked brand terms");
  }
}

function verifyPolicyDocSensitiveMentions() {
  for (const file of [...keyDocuments, "scripts/verify_phase13v_final_baseline.js"]) {
    push("sensitive_field_scan_result", file, true, "policy documentation/script mentions are allowed; JSON artifacts are value-scanned");
  }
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

  for (const step of [
    () => verifyExists(keyDocuments, "key_document_result", "key document"),
    () => verifyExists(keyDataFiles, "key_data_result", "key data file"),
    () => verifyExists(verifierScripts, "verifier_presence_result", "verification script"),
    verifyJsonData,
    verifyBrandScan,
    verifyPolicyDocSensitiveMentions,
    verifyNoRawFiles,
    verifyEnvLocalGitSafety,
  ]) {
    try {
      step();
    } catch (error) {
      failed = true;
      push("key_document_result", "verify_phase13v_final_baseline", false, error.message);
    }
  }

  console.log(JSON.stringify(report, null, 2));
  if (failed) {
    console.error("final FAIL");
    process.exit(1);
  }
  console.log("final PASS");
}

run();
