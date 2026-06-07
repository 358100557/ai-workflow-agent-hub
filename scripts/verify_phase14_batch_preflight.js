const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const rootDir = path.resolve(__dirname, "..");
const checkedFiles = [
  "docs/phase14_batch_preflight.md",
  "scripts/batchPreflightValidator.js",
  "docs/examples/batch_preflight.accepted.json",
  "docs/examples/batch_preflight.rejected.manual_gate.json",
  "docs/examples/batch_preflight.rejected.too_many_items.json",
  "docs/examples/batch_preflight.rejected.video_item.json",
  "docs/examples/batch_preflight.rejected.output_count.json",
  "docs/examples/batch_preflight.rejected.sensitive_field.json",
  "docs/examples/batch_preflight.rejected.ui_direct_provider.json",
];

const exampleFiles = checkedFiles.filter((file) => file.endsWith(".json"));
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
  "Open" + "AI",
  "Running" + "Hub",
  "Run" + "way",
  "K" + "ling",
  "V" + "eo",
  "Ban" + "ana",
  "Ji" + "meng",
];

const cases = [
  {
    file: "docs/examples/batch_preflight.accepted.json",
    group: "accepted_case_result",
    expectedReasons: ["BATCH_PREFLIGHT_ACCEPTED"],
  },
  {
    file: "docs/examples/batch_preflight.rejected.manual_gate.json",
    group: "rejected_cases_result",
    expectedReasons: ["BATCH_MANUAL_GATE_NOT_CONFIRMED"],
  },
  {
    file: "docs/examples/batch_preflight.rejected.too_many_items.json",
    group: "rejected_cases_result",
    expectedReasons: ["BATCH_ITEM_COUNT_EXCEEDED"],
  },
  {
    file: "docs/examples/batch_preflight.rejected.video_item.json",
    group: "rejected_cases_result",
    expectedAnyReason: ["BATCH_VIDEO_ITEM_BLOCKED", "BATCH_UNSUPPORTED_ITEM_SKILL_TYPE"],
  },
  {
    file: "docs/examples/batch_preflight.rejected.output_count.json",
    group: "rejected_cases_result",
    expectedReasons: ["BATCH_OUTPUT_COUNT_EXCEEDED"],
  },
  {
    file: "docs/examples/batch_preflight.rejected.sensitive_field.json",
    group: "rejected_cases_result",
    expectedReasons: ["BATCH_SENSITIVE_FIELD_BLOCKED"],
  },
  {
    file: "docs/examples/batch_preflight.rejected.ui_direct_provider.json",
    group: "rejected_cases_result",
    expectedReasons: ["BATCH_UI_DIRECT_PROVIDER_BLOCKED"],
  },
];

const report = {
  checked_files: checkedFiles,
  json_parse_result: [],
  module_result: [],
  accepted_case_result: [],
  rejected_cases_result: [],
  initial_limit_wording_check: [],
  brand_scan_result: [],
  sensitive_field_scan_result: [],
  env_local_git_safety_check: [],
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
  const parsed = JSON.parse(readText(relativePath));
  push("json_parse_result", relativePath, true, "valid JSON");
  return parsed;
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
  const keyHits = collectPairs(value).filter((pair) => blockedJsonKeys.includes(String(pair.key).toLowerCase()));
  const nonAllowedHits = keyHits.filter((pair) => {
    if (relativePath === "docs/examples/batch_preflight.rejected.sensitive_field.json" && pair.key === "token") {
      return pair.value !== "REDACTED_TEST_VALUE";
    }
    return true;
  });
  assertCondition(providerHits.length === 0, `concrete external provider names found: ${providerHits.join(", ")}`);
  assertCondition(nonAllowedHits.length === 0, `blocked sensitive JSON keys found: ${nonAllowedHits.map((hit) => hit.path).join(", ")}`);
  push("sensitive_field_scan_result", relativePath, true, "no real sensitive values");
}

function verifyModule() {
  const validator = require("./batchPreflightValidator");
  assertCondition(typeof validator.validateBatchPreflight === "function", "validateBatchPreflight export missing");
  push("module_result", "scripts/batchPreflightValidator.js", true, "validateBatchPreflight exists");
  return validator;
}

function verifyCase(validator, relativePath, parsed, group, expectedReasons, expectedAnyReason) {
  const actual = validator.validateBatchPreflight(parsed);
  const expected = parsed.expected_result;
  assertCondition(actual.ok === expected.ok, `${relativePath} ok mismatch`);
  assertCondition(actual.status === expected.status, `${relativePath} status mismatch`);
  assertCondition(actual.safe_to_execute === expected.safe_to_execute, `${relativePath} safe_to_execute mismatch`);
  for (const reason of expectedReasons || []) {
    assertCondition(actual.reason_codes.includes(reason), `${relativePath} missing reason ${reason}`);
  }
  if (expectedAnyReason) {
    assertCondition(expectedAnyReason.some((reason) => actual.reason_codes.includes(reason)), `${relativePath} missing any expected reason`);
  }
  for (const reason of expected.reason_codes || []) {
    assertCondition(actual.reason_codes.includes(reason), `${relativePath} missing expected_result reason ${reason}`);
  }
  push(group, relativePath, true, `matched ${actual.reason_codes.join(", ")}`);
}

function verifyInitialLimitWording() {
  const doc = readText("docs/phase14_batch_preflight.md");
  assertCondition(doc.includes("not a permanent Hermes batch limit"), "document must state initial limit is not permanent");
  assertCondition(doc.includes("8, 12, 20+"), "document must mention future configurable larger limits");
  assertCondition(!doc.includes("Hermes can only generate four images"), "document must not state a permanent four image limit");
  for (const file of exampleFiles) {
    const text = readText(file);
    assertCondition(!text.includes("\"max_batch_items\""), `${file} must use initial_max_batch_items, not max_batch_items`);
  }
  push("initial_limit_wording_check", "docs/phase14_batch_preflight.md", true, "initial limit wording is temporary and configurable later");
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
  const parsed = {};
  let validator = null;

  try {
    validator = verifyModule();
  } catch (error) {
    failed = true;
    push("module_result", "scripts/batchPreflightValidator.js", false, error.message);
  }

  for (const file of checkedFiles) {
    try {
      assertCondition(fs.existsSync(filePath(file)), `${file} missing`);
      verifyBrandScan(file);
      if (file.endsWith(".json")) {
        parsed[file] = parseJson(file);
        assertCondition(parsed[file].schema_version === "14-2A", `${file} schema_version must be 14-2A`);
        verifySensitiveObject(file, parsed[file]);
      } else {
        push("sensitive_field_scan_result", file, true, "documentation/script mentions are allowed for rules");
      }
    } catch (error) {
      failed = true;
      push("json_parse_result", file, false, error.message);
    }
  }

  for (const testCase of cases) {
    try {
      verifyCase(
        validator,
        testCase.file,
        parsed[testCase.file],
        testCase.group,
        testCase.expectedReasons,
        testCase.expectedAnyReason
      );
    } catch (error) {
      failed = true;
      push(testCase.group, testCase.file, false, error.message);
    }
  }

  try {
    verifyInitialLimitWording();
    verifyEnvLocalGitSafety();
  } catch (error) {
    failed = true;
    push("initial_limit_wording_check", "phase14_batch_preflight", false, error.message);
  }

  console.log(JSON.stringify(report, null, 2));
  if (failed) {
    console.error("final FAIL");
    process.exit(1);
  }
  console.log("final PASS");
}

run();
