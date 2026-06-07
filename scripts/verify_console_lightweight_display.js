const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const rootDir = path.resolve(__dirname, "..");
const checkedFiles = [
  "docs/console_ui_principles.md",
  "hermes_console/app.js",
  "hermes_console/workflowDataAdapter.js",
  "hermes_console/style.css",
  "hermes_console/data/mock_task_001.json",
  "hermes_console/data/recent_tasks.json",
  "hermes_console/data/video_real_runs/mock_video_task_001/manual_web_reconciliation.json",
  "hermes_console/data/video_real_runs/mock_video_task_001/parser_diagnosis.json",
  "hermes_console/data/video_real_runs/mock_video_task_001/safe_field_name_diagnosis.json",
];

const codeFiles = [
  "hermes_console/app.js",
  "hermes_console/workflowDataAdapter.js",
  "hermes_console/style.css",
];

const jsonFiles = checkedFiles.filter((file) => file.endsWith(".json"));
const forbiddenDemoTerms = [
  "新能源汽车户外场景图已生成",
  "山间公路",
  "湖畔雪山",
  "沙漠峡谷",
  "森林木屋",
  "一辆流线型新能源轿跑",
  "夕阳沿海公路",
];

const blockedUiTerms = [
  "Access Key",
  "raw_result",
  "raw_status",
  "raw_payload",
  "request_body",
  "internal_path",
  "stdout",
  "stderr",
];

const report = {
  checked_files: checkedFiles,
  syntax_reference_result: [],
  json_parse_result: [],
  lightweight_ui_result: [],
  advanced_info_result: [],
  demo_copy_scan_result: [],
  sensitive_ui_scan_result: [],
  env_local_git_safety_check: [],
  raw_file_absence_check: [],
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

function parseJson(relativePath) {
  JSON.parse(readText(relativePath));
  push("json_parse_result", relativePath, true, "valid JSON");
}

function verifyCodeStructure() {
  const app = readText("hermes_console/app.js");
  const adapter = readText("hermes_console/workflowDataAdapter.js");
  const css = readText("hermes_console/style.css");

  assertCondition(app.includes("function renderLightweightTaskFlow"), "renderLightweightTaskFlow missing");
  assertCondition(app.includes("function renderAdvancedInformation"), "renderAdvancedInformation missing");
  assertCondition(app.includes("details class=\"advanced-info\""), "advanced details wrapper missing");
  assertCondition(app.includes("lightweightTaskDisplay"), "lightweight display builder missing");
  assertCondition(app.includes("描述你想生成的广告素材"), "neutral composer placeholder missing");
  assertCondition(adapter.includes("function normalizeLightweightDisplay"), "normalizeLightweightDisplay missing");
  assertCondition(adapter.includes("lightweightDisplay"), "lightweightDisplay view model field missing");
  assertCondition(css.includes(".light-task-flow"), "light task flow styles missing");
  assertCondition(css.includes(".advanced-info"), "advanced info styles missing");
  push("lightweight_ui_result", "hermes_console/app.js", true, "lightweight display structure present");
  push("advanced_info_result", "hermes_console/app.js", true, "advanced information is collapsed by default");
}

function verifySyntaxReferences() {
  for (const file of [
    "hermes_console/app.js",
    "hermes_console/workflowDataAdapter.js",
    "hermes_console/readonlyApiServer.js",
    "scripts/verify_console_lightweight_display.js",
  ]) {
    execFileSync("node", ["--check", file], { cwd: rootDir, encoding: "utf8" });
    push("syntax_reference_result", file, true, "node --check passed");
  }
}

function verifyDemoCopyScan() {
  for (const file of codeFiles) {
    const text = readText(file);
    const hits = forbiddenDemoTerms.filter((term) => text.includes(term));
    assertCondition(hits.length === 0, `specific demo copy found in generic code: ${hits.join(", ")}`);
    push("demo_copy_scan_result", file, true, "no blocked specific demo copy in generic code");
  }
}

function verifySensitiveUiScan() {
  const app = readText("hermes_console/app.js");
  const lightStart = app.indexOf("function renderLightweightTaskFlow");
  const lightEnd = app.indexOf("function stepHtml");
  const lightweightBlock = lightStart >= 0 && lightEnd > lightStart ? app.slice(lightStart, lightEnd) : "";
  const hits = blockedUiTerms.filter((term) => lightweightBlock.includes(term));
  assertCondition(hits.length === 0, `sensitive terms found in default lightweight UI: ${hits.join(", ")}`);
  push("sensitive_ui_scan_result", "hermes_console/app.js", true, "default lightweight UI contains no blocked sensitive terms");
}

function verifyEnvLocalGitSafety() {
  const status = execFileSync("git", ["status", "--short", ".env.local"], { cwd: rootDir, encoding: "utf8" }).trim();
  const tracked = execFileSync("git", ["ls-files", ".env.local"], { cwd: rootDir, encoding: "utf8" }).trim();
  assertCondition(status === "", ".env.local must not appear in git status");
  assertCondition(tracked === "", ".env.local must not be tracked");
  push("env_local_git_safety_check", ".env.local", true, "not staged or tracked");
}

function verifyNoRawFiles() {
  const outputDir = filePath("hermes_console/data/video_real_runs/mock_video_task_001");
  const names = fs.readdirSync(outputDir);
  const rawFiles = names.filter((name) => /raw/i.test(name));
  assertCondition(!names.includes("raw_result.json"), "raw_result.json is forbidden");
  assertCondition(!names.includes("raw_status.json"), "raw_status.json is forbidden");
  assertCondition(rawFiles.length === 0, `raw files are forbidden: ${rawFiles.join(", ")}`);
  push("raw_file_absence_check", "hermes_console/data/video_real_runs/mock_video_task_001", true, "no raw result or raw status files");
}

function run() {
  let failed = false;

  for (const file of jsonFiles) {
    try {
      parseJson(file);
    } catch (error) {
      failed = true;
      push("json_parse_result", file, false, error.message);
    }
  }

  for (const verify of [
    verifySyntaxReferences,
    verifyCodeStructure,
    verifyDemoCopyScan,
    verifySensitiveUiScan,
    verifyEnvLocalGitSafety,
    verifyNoRawFiles,
  ]) {
    try {
      verify();
    } catch (error) {
      failed = true;
      push("lightweight_ui_result", "verify_console_lightweight_display", false, error.message);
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
