const fs = require("fs");
const path = require("path");
const { validatePreflight } = require("./preflightValidator");

const rootDir = path.resolve(__dirname, "..");

const checkedFiles = [
  "scripts/preflightValidator.js",
  "docs/preflight_validator.md",
  "docs/examples/preflight.accepted.image_generation.json",
  "docs/examples/preflight.rejected.manual_gate.json",
  "docs/examples/preflight.rejected.output_count.json",
  "docs/examples/preflight.rejected.batch.json",
  "docs/examples/preflight.rejected.video.json",
  "docs/examples/preflight.rejected.sensitive_field.json",
  "docs/examples/preflight.rejected.provider_not_capable.json",
];

const exampleFiles = checkedFiles.filter((file) => file.endsWith(".json"));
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
  checked_files: checkedFiles,
  json_parse: [],
  preflight_results: [],
  safety_scan: [],
  brand_scan: [],
};

function filePath(relativePath) {
  return path.join(rootDir, relativePath);
}

function pushResult(group, file, ok, detail) {
  report[group].push({ file, ok, detail });
}

function assertCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function readText(relativePath) {
  return fs.readFileSync(filePath(relativePath), "utf8");
}

function parseJson(relativePath) {
  const text = readText(relativePath);
  try {
    const value = JSON.parse(text);
    pushResult("json_parse", relativePath, true, "valid JSON");
    return { value, text };
  } catch (error) {
    pushResult("json_parse", relativePath, false, error.message);
    throw error;
  }
}

function verifyBrandScan(relativePath, text) {
  const hits = brandTerms.filter((term) => text.includes(term));
  assertCondition(hits.length === 0, `blocked brand terms found: ${hits.join(", ")}`);
  pushResult("brand_scan", relativePath, true, "no blocked brand terms");
}

function collectKeyValues(value, pathPrefix = "") {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => collectKeyValues(item, `${pathPrefix}[${index}]`));
  }
  const pairs = [];
  for (const [key, child] of Object.entries(value)) {
    const nextPath = pathPrefix ? `${pathPrefix}.${key}` : key;
    pairs.push({ key, path: nextPath, value: child });
    pairs.push(...collectKeyValues(child, nextPath));
  }
  return pairs;
}

function verifyExampleSafety(relativePath, value, text) {
  const concreteHits = concreteProviderNames.filter((term) => text.includes(term));
  assertCondition(concreteHits.length === 0, `concrete provider service names found: ${concreteHits.join(", ")}`);
  const sensitiveHits = [];
  for (const pair of collectKeyValues(value)) {
    const key = String(pair.key).toLowerCase();
    if (!sensitiveKeys.includes(key)) continue;
    const allowedTokenCase =
      relativePath.endsWith("preflight.rejected.sensitive_field.json") &&
      key === "token" &&
      pair.value === "REDACTED_TEST_VALUE";
    if (!allowedTokenCase) sensitiveHits.push(pair.path);
  }
  assertCondition(sensitiveHits.length === 0, `sensitive keys with non-test values found: ${sensitiveHits.join(", ")}`);
  pushResult("safety_scan", relativePath, true, "no real sensitive values");
}

function verifyTextSafety(relativePath, text) {
  const concreteHits = concreteProviderNames.filter((term) => text.includes(term));
  assertCondition(concreteHits.length === 0, `concrete provider service names found: ${concreteHits.join(", ")}`);
  const documentationHits = sensitiveKeys.filter((term) => text.includes(term));
  pushResult(
    "safety_scan",
    relativePath,
    true,
    documentationHits.length ? `blocked-key documentation mention: ${documentationHits.join(", ")}` : "no blocked-key documentation mentions"
  );
}

function verifyExpectedResult(relativePath, example) {
  assertCondition(example.schema_version, "schema_version is required");
  assertCondition(example.input && typeof example.input === "object", "input is required");
  assertCondition(example.expected_result && typeof example.expected_result === "object", "expected_result is required");

  const actual = validatePreflight(example.input);
  const expected = example.expected_result;
  assertCondition(actual.ok === expected.ok, `expected ok=${expected.ok}, got ${actual.ok}`);
  assertCondition(actual.status === expected.status, `expected status=${expected.status}, got ${actual.status}`);
  assertCondition(
    actual.safe_to_execute === expected.safe_to_execute,
    `expected safe_to_execute=${expected.safe_to_execute}, got ${actual.safe_to_execute}`
  );
  for (const code of expected.reason_codes || []) {
    assertCondition(actual.reason_codes.includes(code), `missing expected reason code: ${code}`);
  }
  pushResult("preflight_results", relativePath, true, actual.reason_codes.join(", "));
}

function run() {
  let failed = false;

  for (const relativePath of checkedFiles) {
    try {
      const text = readText(relativePath);
      verifyBrandScan(relativePath, text);
      if (relativePath.endsWith(".json")) {
        const parsed = parseJson(relativePath);
        verifyExampleSafety(relativePath, parsed.value, parsed.text);
        verifyExpectedResult(relativePath, parsed.value);
      } else {
        verifyTextSafety(relativePath, text);
      }
    } catch (error) {
      failed = true;
      const group = relativePath.endsWith(".json") ? "preflight_results" : "safety_scan";
      pushResult(group, relativePath, false, error.message);
    }
  }

  console.log(JSON.stringify(report, null, 2));
  if (failed) {
    console.error("FAIL");
    process.exit(1);
  }
  console.log("PASS");
}

run();
