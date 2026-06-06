const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { validatePreflight } = require("./preflightValidator");

const rootDir = path.resolve(__dirname, "..");
const regressionDir = path.join(rootDir, "docs", "examples", "regression");

const childChecks = [
  ["Provider Capability", "scripts/verify_provider_capabilities.js"],
  ["Skill Contract", "scripts/verify_skill_contract.js"],
  ["Adapter Result Schema", "scripts/verify_adapter_result_schema.js"],
  ["Preflight Validator", "scripts/verify_preflight_validator.js"],
];

const expectedCases = [
  "phase13.success.single_image_real_run.json",
  "phase13.rejected.manual_gate.json",
  "phase13.rejected.output_count.json",
  "phase13.rejected.batch.json",
  "phase13.rejected.video.json",
  "phase13.rejected.sensitive_field.json",
  "phase13.rejected.provider_not_capable.json",
  "phase13.failed.safe_failure_review.json",
];

const brandTerms = ["\u5c0f\u7c73", "S" + "U7", "xia" + "omi", "Xia" + "omi"];
const sensitiveKeys = [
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
  child_checks: [],
  regression_cases: [],
  json_parse: [],
  brand_scan: [],
  sensitive_scan: [],
};

function relativePath(...parts) {
  return path.join(...parts).replace(/\\/g, "/");
}

function filePath(relative) {
  return path.join(rootDir, relative);
}

function assertCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function readText(relative) {
  return fs.readFileSync(filePath(relative), "utf8");
}

function parseJson(relative) {
  const text = readText(relative);
  const value = JSON.parse(text);
  report.json_parse.push({ file: relative, ok: true, detail: "valid JSON" });
  return { value, text };
}

function collectPairs(value, pathPrefix = "") {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => collectPairs(item, `${pathPrefix}[${index}]`));
  }
  const pairs = [];
  for (const [key, child] of Object.entries(value)) {
    const nextPath = pathPrefix ? `${pathPrefix}.${key}` : key;
    pairs.push({ key, path: nextPath, value: child });
    pairs.push(...collectPairs(child, nextPath));
  }
  return pairs;
}

function runChildChecks() {
  let ok = true;
  for (const [name, script] of childChecks) {
    const result = spawnSync(process.execPath, [filePath(script)], {
      cwd: rootDir,
      encoding: "utf8",
      windowsHide: true,
    });
    const passed = result.status === 0;
    report.child_checks.push({
      name,
      ok: passed,
      script,
      summary: passed ? "PASS" : (result.stderr || result.stdout || "FAILED").trim().slice(0, 500),
    });
    if (!passed) ok = false;
  }
  return ok;
}

function verifyBrandScan(files) {
  let ok = true;
  for (const relative of files) {
    const text = readText(relative);
    const hits = brandTerms.filter((term) => text.includes(term));
    report.brand_scan.push({ file: relative, ok: hits.length === 0, detail: hits.length ? hits.join(", ") : "no blocked brand terms" });
    if (hits.length) ok = false;
  }
  return ok;
}

function verifySensitiveScan(relative, value, text) {
  const concreteHits = concreteProviderNames.filter((term) => text.includes(term));
  const sensitiveHits = [];
  for (const pair of collectPairs(value)) {
    const key = String(pair.key).toLowerCase();
    if (!sensitiveKeys.includes(key)) continue;
    const allowedTokenCase =
      relative.endsWith("phase13.rejected.sensitive_field.json") &&
      key === "token" &&
      pair.value === "REDACTED_TEST_VALUE";
    if (!allowedTokenCase) sensitiveHits.push(pair.path);
  }
  const ok = concreteHits.length === 0 && sensitiveHits.length === 0;
  report.sensitive_scan.push({
    file: relative,
    ok,
    detail: ok ? "no real sensitive values" : [...concreteHits, ...sensitiveHits].join(", "),
  });
  return ok;
}

function verifyPreflight(relative, sample) {
  assertCondition(sample.case_id, "case_id is required");
  assertCondition(sample.expected_preflight, "expected_preflight is required");
  assertCondition(sample.expected_safety, "expected_safety is required");
  assertCondition(sample.preflight_input, "preflight_input is required");

  const input = {
    ...sample.preflight_input,
    skill_request: sample.preflight_input.skill_request || sample.skill_request,
  };
  const actual = validatePreflight(input);
  const expected = sample.expected_preflight;
  assertCondition(actual.ok === expected.ok, `expected ok=${expected.ok}, got ${actual.ok}`);
  assertCondition(actual.status === expected.status, `expected status=${expected.status}, got ${actual.status}`);
  assertCondition(
    actual.safe_to_execute === expected.safe_to_execute,
    `expected safe_to_execute=${expected.safe_to_execute}, got ${actual.safe_to_execute}`
  );
  for (const code of expected.reason_codes || []) {
    assertCondition(actual.reason_codes.includes(code), `missing reason code ${code}`);
  }
  return actual.reason_codes.join(", ");
}

function verifySuccessCase(sample) {
  assertCondition(sample.skill_request?.input?.output_count === 1, "success skill_request output_count must be 1");
  assertCondition(sample.adapter_result?.ok === true, "success adapter_result.ok must be true");
  assertCondition(sample.safe_adapter_result?.ok === true, "success safe_adapter_result.ok must be true");
  assertCondition(sample.adapter_result?.raw_blocked === true, "success adapter_result.raw_blocked must be true");
  assertCondition(sample.safe_adapter_result?.raw_blocked === true, "success safe_adapter_result.raw_blocked must be true");
  assertCondition(
    Array.isArray(sample.safe_adapter_result?.safe_outputs?.images) &&
      sample.safe_adapter_result.safe_outputs.images.length === 1,
    "success safe_adapter_result.safe_outputs.images length must be 1"
  );
}

function verifyFailedReviewCase(sample) {
  assertCondition(sample.adapter_result?.ok === false, "failed adapter_result.ok must be false");
  assertCondition(sample.safe_adapter_result?.ok === false, "failed safe_adapter_result.ok must be false");
  assertCondition(sample.adapter_result?.status === "failed", "failed adapter_result.status must be failed");
  assertCondition(sample.safe_adapter_result?.status === "failed", "failed safe_adapter_result.status must be failed");
  assertCondition(sample.adapter_result?.raw_blocked === true, "failed adapter_result.raw_blocked must be true");
  assertCondition(sample.safe_adapter_result?.raw_blocked === true, "failed safe_adapter_result.raw_blocked must be true");
  assertCondition(sample.safe_adapter_result?.failure_review, "failed safe_adapter_result.failure_review is required");
  assertCondition(
    Array.isArray(sample.safe_adapter_result?.errors) && sample.safe_adapter_result.errors.length >= 1,
    "failed safe_adapter_result.errors length must be >= 1"
  );
}

function verifyRegressionCases() {
  let ok = true;
  for (const fileName of expectedCases) {
    const relative = relativePath("docs", "examples", "regression", fileName);
    try {
      const parsed = parseJson(relative);
      const sample = parsed.value;
      const safetyOk = verifySensitiveScan(relative, sample, parsed.text);
      if (!safetyOk) ok = false;
      const reasonSummary = verifyPreflight(relative, sample);
      if (fileName.includes("success.single_image_real_run")) verifySuccessCase(sample);
      if (fileName.includes("failed.safe_failure_review")) verifyFailedReviewCase(sample);
      report.regression_cases.push({ file: relative, ok: true, detail: reasonSummary });
    } catch (error) {
      ok = false;
      report.regression_cases.push({ file: relativePath("docs", "examples", "regression", fileName), ok: false, detail: error.message });
    }
  }
  return ok;
}

function verifyDemoJsonSafety() {
  const demoFiles = [
    "hermes_console/data/provider_capabilities.json",
    "hermes_console/data/mock_task_001.json",
    "hermes_console/data/recent_tasks.json",
  ];
  let ok = true;
  for (const relative of demoFiles) {
    try {
      parseJson(relative);
    } catch (error) {
      ok = false;
      report.json_parse.push({ file: relative, ok: false, detail: error.message });
    }
  }
  return ok;
}

function main() {
  const scanFiles = [
    "docs/phase13_regression_checklist.md",
    "scripts/verify_phase13_regression.js",
    ...expectedCases.map((fileName) => relativePath("docs", "examples", "regression", fileName)),
    "docs/provider_capability_registry.md",
    "docs/skill_contract.md",
    "docs/adapter_result_schema.md",
    "docs/preflight_validator.md",
  ];

  const childOk = runChildChecks();
  const demoJsonOk = verifyDemoJsonSafety();
  const regressionOk = verifyRegressionCases();
  const brandOk = verifyBrandScan(scanFiles);

  console.log(JSON.stringify(report, null, 2));
  if (!childOk || !demoJsonOk || !regressionOk || !brandOk || report.sensitive_scan.some((item) => !item.ok)) {
    console.error("FAIL");
    process.exit(1);
  }
  console.log("PASS");
}

main();
