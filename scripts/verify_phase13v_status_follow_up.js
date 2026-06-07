const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const rootDir = path.resolve(__dirname, "..");
const outputDir = "hermes_console/data/video_real_runs/mock_video_task_001";
const statusFollowUpFile = `${outputDir}/status_follow_up.json`;
const safeResultFollowUpFile = `${outputDir}/safe_result.follow_up.json`;
const safeAdapterFollowUpFile = `${outputDir}/safe_adapter_result.follow_up.json`;
const failureReviewFollowUpFile = `${outputDir}/failure_review.follow_up.json`;
const checkedFiles = [
  "docs/phase13v_status_follow_up.md",
  "scripts/follow_up_phase13v_video_status.js",
  "scripts/xiaoyunqueVideoRealRunAdapter.js",
  statusFollowUpFile,
  safeResultFollowUpFile,
  safeAdapterFollowUpFile,
];

if (fs.existsSync(path.join(rootDir, failureReviewFollowUpFile))) checkedFiles.push(failureReviewFollowUpFile);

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

const report = {
  checked_files: checkedFiles,
  status_follow_up_parse_result: [],
  safe_result_parse_result: [],
  safe_adapter_result_parse_result: [],
  failure_review_parse: [],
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

function parseJson(relativePath, group) {
  const value = JSON.parse(readText(relativePath));
  push(group, relativePath, true, "valid JSON");
  return value;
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
    .map((pair) => pair.path);
  assertCondition(providerHits.length === 0, `concrete external provider names found: ${providerHits.join(", ")}`);
  assertCondition(keyHits.length === 0, `blocked sensitive JSON keys found: ${keyHits.join(", ")}`);
  push("sensitive_field_scan_result", relativePath, true, "no real sensitive values");
}

function verifyNoRawFiles() {
  const names = fs.readdirSync(filePath(outputDir));
  const rawFiles = names.filter((name) => /raw/i.test(name));
  assertCondition(rawFiles.length === 0, `raw files are forbidden: ${rawFiles.join(", ")}`);
  assertCondition(!names.includes("raw_result.json"), "raw_result.json is forbidden");
  assertCondition(!names.includes("raw_status.json"), "raw_status.json is forbidden");
  push("raw_file_absence_check", outputDir, true, "no raw result or raw status files");
}

function verifyEnvLocalGitSafety() {
  const status = execFileSync("git", ["status", "--short", ".env.local"], { cwd: rootDir, encoding: "utf8" }).trim();
  const tracked = execFileSync("git", ["ls-files", ".env.local"], { cwd: rootDir, encoding: "utf8" }).trim();
  assertCondition(status === "", ".env.local must not appear in git status");
  assertCondition(tracked === "", ".env.local must not be tracked");
  push("env_local_git_safety_check", ".env.local", true, "not staged or tracked");
}

function verifyFollowUpSemantics(statusFollowUp, safeAdapter, failureReview) {
  assertCondition(statusFollowUp.raw_blocked === true, "status follow-up raw_blocked must be true");
  assertCondition(statusFollowUp.safe_to_display === true, "status follow-up must be safe to display");
  assertCondition(safeAdapter.raw_blocked === true, "safe adapter raw_blocked must be true");
  const status = safeAdapter.status;
  if (status === "succeeded" || status === "success") {
    assertCondition(safeAdapter.ok === true, "succeeded result must be ok");
    assertCondition(Array.isArray(safeAdapter.safe_outputs?.videos), "succeeded videos must be an array");
    assertCondition(safeAdapter.safe_outputs.videos.length >= 1, "succeeded result requires a safe video link");
    return;
  }
  if (status === "queued" || status === "running") {
    assertCondition(safeAdapter.ok === true, "queued/running result must be ok");
    assertCondition(Array.isArray(safeAdapter.safe_outputs?.videos), "queued/running videos must be an array");
    assertCondition(safeAdapter.safe_outputs.videos.length === 0, "queued/running result must not fake a video link");
    assertCondition(safeAdapter.status_info, "queued/running result requires status_info");
    return;
  }
  if (status === "failed") {
    assertCondition(safeAdapter.ok === false, "failed result must not be ok");
    assertCondition(Array.isArray(safeAdapter.errors) && safeAdapter.errors.length >= 1, "failed result requires errors");
    assertCondition(Boolean(failureReview), "failed result requires failure review file");
    return;
  }
  throw new Error(`unsupported follow-up status: ${status}`);
}

function verifyFollowUpScriptBoundary() {
  const text = readText("scripts/follow_up_phase13v_video_status.js");
  assertCondition(!text.includes("/submit_run"), "follow-up script must not call submit endpoint");
  assertCondition(!text.includes("submit_run.py"), "follow-up script must not call submit wrapper");
  push("sensitive_field_scan_result", "scripts/follow_up_phase13v_video_status.js", true, "status script avoids submit endpoint");
}

function run() {
  let failed = false;
  let statusFollowUp = null;
  let safeAdapter = null;
  let failureReview = null;

  for (const relativePath of checkedFiles) {
    try {
      verifyBrandScan(relativePath);
      if (relativePath.endsWith(".json")) {
        const group =
          relativePath === statusFollowUpFile
            ? "status_follow_up_parse_result"
            : relativePath === safeResultFollowUpFile
              ? "safe_result_parse_result"
              : relativePath === safeAdapterFollowUpFile
                ? "safe_adapter_result_parse_result"
                : "failure_review_parse";
        const value = parseJson(relativePath, group);
        verifySensitiveObject(relativePath, value);
        if (relativePath === statusFollowUpFile) statusFollowUp = value;
        if (relativePath === safeAdapterFollowUpFile) safeAdapter = value;
        if (relativePath === failureReviewFollowUpFile) failureReview = value;
      } else {
        push("sensitive_field_scan_result", relativePath, true, "documentation/script mentions are allowed for rules");
      }
    } catch (error) {
      failed = true;
      push("brand_scan_result", relativePath, false, error.message);
    }
  }

  try {
    execFileSync(process.execPath, ["--check", filePath("scripts/follow_up_phase13v_video_status.js")], { cwd: rootDir });
    execFileSync(process.execPath, ["--check", filePath("scripts/xiaoyunqueVideoRealRunAdapter.js")], { cwd: rootDir });
    verifyFollowUpScriptBoundary();
    verifyFollowUpSemantics(statusFollowUp, safeAdapter, failureReview);
    verifyNoRawFiles();
    verifyEnvLocalGitSafety();
  } catch (error) {
    failed = true;
    push("raw_file_absence_check", outputDir, false, error.message);
  }

  console.log(JSON.stringify(report, null, 2));
  if (failed) {
    console.error("final FAIL");
    process.exit(1);
  }
  console.log("final PASS");
}

run();
