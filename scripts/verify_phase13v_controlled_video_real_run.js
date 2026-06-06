const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const rootDir = path.resolve(__dirname, "..");
const outputDir = "hermes_console/data/video_real_runs/mock_video_task_001";
const safeResultFile = `${outputDir}/safe_result.json`;
const safeAdapterFile = `${outputDir}/safe_adapter_result.json`;
const statusFile = `${outputDir}/status.json`;
const failureReviewFile = `${outputDir}/failure_review.json`;
const checkedFiles = [
  "docs/phase13v_controlled_video_real_run.md",
  "scripts/xiaoyunqueVideoRealRunAdapter.js",
  "scripts/run_phase13v_single_video_real_run.js",
  safeResultFile,
  safeAdapterFile,
  statusFile,
];

if (fs.existsSync(path.join(rootDir, failureReviewFile))) checkedFiles.push(failureReviewFile);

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
  safe_result_parse: [],
  safe_adapter_result_parse: [],
  status_parse: [],
  failure_review_parse: [],
  env_local_git_safety: [],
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

function parseJson(relativePath, group) {
  const value = JSON.parse(readText(relativePath));
  push(group, relativePath, true, "valid JSON");
  return value;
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

function verifySafeAdapterResult(value) {
  assertCondition(value.raw_blocked === true, "raw_blocked must be true");
  if (value.ok === true) {
    const hasVideo = Array.isArray(value.safe_outputs?.videos) && value.safe_outputs.videos.length >= 1;
    const hasAsyncTask = (value.status === "queued" || value.status === "running") && Boolean(value.status_info?.web_task_url);
    assertCondition(hasVideo || hasAsyncTask, "success must have safe video output or async web task url");
  } else {
    assertCondition(value.failure_review, "failed result requires failure_review");
    assertCondition(Array.isArray(value.errors) && value.errors.length >= 1, "failed result requires errors");
  }
}

function verifyEnvLocalGitSafety() {
  const status = execFileSync("git", ["status", "--short", ".env.local"], { cwd: rootDir, encoding: "utf8" }).trim();
  const tracked = execFileSync("git", ["ls-files", ".env.local"], { cwd: rootDir, encoding: "utf8" }).trim();
  assertCondition(status === "", ".env.local must not appear in git status");
  assertCondition(tracked === "", ".env.local must not be tracked");
  push("env_local_git_safety", ".env.local", true, "not staged or tracked");

  const rawFiles = fs.readdirSync(filePath(outputDir)).filter((name) => /raw/i.test(name));
  assertCondition(rawFiles.length === 0, `raw result files are forbidden: ${rawFiles.join(", ")}`);
  push("env_local_git_safety", outputDir, true, "no raw result files");
}

function run() {
  let failed = false;
  let safeAdapter = null;

  for (const relativePath of checkedFiles) {
    try {
      verifyBrandScan(relativePath);
      if (relativePath.endsWith(".json")) {
        const group =
          relativePath === safeResultFile
            ? "safe_result_parse"
            : relativePath === safeAdapterFile
              ? "safe_adapter_result_parse"
              : relativePath === statusFile
                ? "status_parse"
                : "failure_review_parse";
        const value = parseJson(relativePath, group);
        verifySensitiveObject(relativePath, value);
        if (relativePath === safeAdapterFile) safeAdapter = value;
      } else {
        push("sensitive_field_scan_result", relativePath, true, "documentation/script mentions are allowed for rules");
      }
    } catch (error) {
      failed = true;
      push("brand_scan_result", relativePath, false, error.message);
    }
  }

  try {
    verifySafeAdapterResult(safeAdapter);
  } catch (error) {
    failed = true;
    push("safe_adapter_result_parse", safeAdapterFile, false, error.message);
  }

  try {
    execFileSync(process.execPath, ["--check", filePath("scripts/xiaoyunqueVideoRealRunAdapter.js")], { cwd: rootDir });
    execFileSync(process.execPath, ["--check", filePath("scripts/run_phase13v_single_video_real_run.js")], { cwd: rootDir });
    verifyEnvLocalGitSafety();
  } catch (error) {
    failed = true;
    push("env_local_git_safety", ".env.local", false, error.message);
  }

  console.log(JSON.stringify(report, null, 2));
  if (failed) {
    console.error("final FAIL");
    process.exit(1);
  }
  console.log("final PASS");
}

run();
