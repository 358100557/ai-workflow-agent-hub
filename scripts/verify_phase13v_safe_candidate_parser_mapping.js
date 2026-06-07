const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const rootDir = path.resolve(__dirname, "..");
const outputDir = "hermes_console/data/video_real_runs/mock_video_task_001";
const checkedFiles = [
  "docs/phase13v_safe_candidate_parser_mapping.md",
  "scripts/videoSafeCandidateParser.js",
  "scripts/verify_phase13v_safe_candidate_parser_mapping.js",
  "docs/examples/video_safe_candidate_parser_input.success.json",
  "docs/examples/video_safe_candidate_parser_input.no_direct_link.json",
  "docs/examples/video_safe_candidate_parser_input.failed.json",
  "docs/examples/video_safe_candidate_parser_output.success.json",
  "docs/examples/video_safe_candidate_parser_output.no_direct_link.json",
  "docs/examples/video_safe_candidate_parser_output.failed.json",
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

const report = {
  checked_files: checkedFiles,
  module_export_result: [],
  json_parse_result: [],
  success_normalize_result: [],
  no_direct_link_normalize_result: [],
  failed_normalize_result: [],
  field_candidate_result: [],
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

function parseJson(relativePath) {
  const value = JSON.parse(readText(relativePath));
  push("json_parse_result", relativePath, true, "valid JSON");
  return value;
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

function verifyModuleExports(parser) {
  const expectedFunctions = [
    "getVideoLinkCandidateFields",
    "getWebTaskLinkCandidateFields",
    "getStatusCandidateFields",
    "findSafeCandidateFields",
    "normalizeSafeVideoCandidateResult",
    "buildSafeVideoParserMappingReport",
  ];
  for (const name of expectedFunctions) {
    assertCondition(typeof parser[name] === "function", `${name} export missing`);
  }
  push("module_export_result", "scripts/videoSafeCandidateParser.js", true, "all expected exports exist");
}

function verifyNoValuesInCandidates(candidates) {
  for (const group of Object.values(candidates)) {
    assertCondition(Array.isArray(group), "candidate group must be an array");
    for (const item of group) {
      const keys = Object.keys(item).sort();
      assertCondition(keys.join(",") === "field,path", `candidate returned non path/field keys: ${keys.join(",")}`);
      assertCondition(typeof item.path === "string", "candidate path must be string");
      assertCondition(typeof item.field === "string", "candidate field must be string");
    }
  }
}

function verifyExpectedOutput(actual, expected, label) {
  assertCondition(actual.schema_version === "13V-8C", `${label} schema_version mismatch`);
  assertCondition(actual.status === expected.status, `${label} status mismatch`);
  assertCondition(actual.raw_blocked === true, `${label} raw_blocked must be true`);
  assertCondition(actual.completed_video_link_obtained_by_hermes === expected.completed_video_link_obtained_by_hermes, `${label} completed link mismatch`);
  assertCondition(actual.direct_video_url === expected.direct_video_url, `${label} direct_video_url mismatch`);
  assertCondition(actual.web_task_url_preserved === expected.web_task_url_preserved, `${label} web task preservation mismatch`);
  assertCondition(actual.safe_outputs.videos.length === expected.safe_outputs.videos.length, `${label} video count mismatch`);
}

function run() {
  let failed = false;
  const examples = {};
  let parser = null;

  try {
    parser = require("./videoSafeCandidateParser");
    verifyModuleExports(parser);
  } catch (error) {
    failed = true;
    push("module_export_result", "scripts/videoSafeCandidateParser.js", false, error.message);
  }

  for (const relativePath of checkedFiles) {
    try {
      verifyBrandScan(relativePath);
      if (relativePath.endsWith(".json")) {
        examples[relativePath] = parseJson(relativePath);
        verifySensitiveObject(relativePath, examples[relativePath]);
      } else {
        push("sensitive_field_scan_result", relativePath, true, "documentation/script mentions are allowed for rules");
      }
    } catch (error) {
      failed = true;
      push("brand_scan_result", relativePath, false, error.message);
    }
  }

  try {
    const successInput = examples["docs/examples/video_safe_candidate_parser_input.success.json"];
    const successExpected = examples["docs/examples/video_safe_candidate_parser_output.success.json"];
    const successActual = parser.normalizeSafeVideoCandidateResult(successInput);
    verifyExpectedOutput(successActual, successExpected, "success");
    assertCondition(successActual.safe_outputs.videos.length === 1, "success must include one safe video");
    push("success_normalize_result", "docs/examples/video_safe_candidate_parser_input.success.json", true, "success normalization valid");

    const noDirectInput = examples["docs/examples/video_safe_candidate_parser_input.no_direct_link.json"];
    const noDirectExpected = examples["docs/examples/video_safe_candidate_parser_output.no_direct_link.json"];
    const noDirectActual = parser.normalizeSafeVideoCandidateResult(noDirectInput);
    verifyExpectedOutput(noDirectActual, noDirectExpected, "no_direct_link");
    assertCondition(noDirectActual.parser_needs_fix_or_external_link_only === true, "no direct link must set parser flag");
    push("no_direct_link_normalize_result", "docs/examples/video_safe_candidate_parser_input.no_direct_link.json", true, "no direct link normalization valid");

    const failedInput = examples["docs/examples/video_safe_candidate_parser_input.failed.json"];
    const failedExpected = examples["docs/examples/video_safe_candidate_parser_output.failed.json"];
    const failedActual = parser.normalizeSafeVideoCandidateResult(failedInput);
    verifyExpectedOutput(failedActual, failedExpected, "failed");
    assertCondition(failedActual.ok === false, "failed normalization must have ok=false");
    assertCondition(failedActual.failure_review, "failed normalization must preserve failure_review");
    push("failed_normalize_result", "docs/examples/video_safe_candidate_parser_input.failed.json", true, "failed normalization valid");

    const candidates = parser.findSafeCandidateFields(successInput);
    verifyNoValuesInCandidates(candidates);
    assertCondition(candidates.video_link_candidates.length >= 1, "expected video link candidate");
    assertCondition(candidates.web_task_link_candidates.length >= 1, "expected web task candidate");
    assertCondition(candidates.status_candidates.length >= 1, "expected status candidate");
    push("field_candidate_result", "scripts/videoSafeCandidateParser.js", true, "candidate finder returns path and field only");
  } catch (error) {
    failed = true;
    push("field_candidate_result", "scripts/videoSafeCandidateParser.js", false, error.message);
  }

  try {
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
