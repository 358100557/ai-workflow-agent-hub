const fs = require("fs");
const path = require("path");
const { validatePreflight } = require("./preflightValidator");

const rootDir = path.resolve(__dirname, "..");

const docFile = "docs/phase13v_single_video_dry_run_preflight.md";
const preflightFiles = [
  "docs/examples/video_preflight.accepted.text_to_video.json",
  "docs/examples/video_preflight.accepted.image_to_video.json",
  "docs/examples/video_preflight.rejected.manual_gate.json",
  "docs/examples/video_preflight.rejected.duration.json",
  "docs/examples/video_preflight.rejected.batch_video.json",
  "docs/examples/video_preflight.rejected.sensitive_field.json",
];
const dryRunPlanFiles = [
  "docs/examples/video_dry_run_plan.text_to_video.json",
  "docs/examples/video_dry_run_plan.image_to_video.json",
];
const imagePreflightFiles = [
  "docs/examples/preflight.accepted.image_generation.json",
  "docs/examples/preflight.rejected.manual_gate.json",
  "docs/examples/preflight.rejected.output_count.json",
  "docs/examples/preflight.rejected.batch.json",
  "docs/examples/preflight.rejected.video.json",
  "docs/examples/preflight.rejected.sensitive_field.json",
  "docs/examples/preflight.rejected.provider_not_capable.json",
];
const checkedFiles = [
  "scripts/preflightValidator.js",
  "scripts/verify_phase13v_single_video_preflight.js",
  docFile,
  ...preflightFiles,
  ...dryRunPlanFiles,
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
  json_parse_result: [],
  video_dry_run_accepted_result: [],
  video_rejected_cases_result: [],
  dry_run_plan_result: [],
  image_preflight_compatibility_result: [],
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

function parseJson(relativePath) {
  const text = readText(relativePath);
  const value = JSON.parse(text);
  push("json_parse_result", relativePath, true, "valid JSON");
  return { text, value };
}

function collectKeyValues(value, prefix = "") {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => collectKeyValues(item, `${prefix}[${index}]`));
  }
  const pairs = [];
  for (const [key, child] of Object.entries(value)) {
    const next = prefix ? `${prefix}.${key}` : key;
    pairs.push({ key, path: next, value: child });
    pairs.push(...collectKeyValues(child, next));
  }
  return pairs;
}

function verifyBrandScan(relativePath, text) {
  const hits = brandTerms.filter((term) => text.includes(term));
  assertCondition(hits.length === 0, `blocked brand terms found: ${hits.join(", ")}`);
  push("brand_scan_result", relativePath, true, "no blocked brand terms");
}

function verifySensitiveExample(relativePath, value, text) {
  const providerHits = concreteProviderNames.filter((term) => text.includes(term));
  assertCondition(providerHits.length === 0, `concrete external provider names found: ${providerHits.join(", ")}`);
  const sensitiveHits = [];
  for (const pair of collectKeyValues(value)) {
    const key = String(pair.key).toLowerCase();
    if (!blockedJsonKeys.includes(key)) continue;
    const allowedAccessKeyCase =
      relativePath.endsWith("video_preflight.rejected.sensitive_field.json") &&
      key === "access_key" &&
      pair.value === "REDACTED_TEST_VALUE";
    if (!allowedAccessKeyCase) sensitiveHits.push(pair.path);
  }
  assertCondition(sensitiveHits.length === 0, `blocked sensitive JSON keys found: ${sensitiveHits.join(", ")}`);
  push("sensitive_field_scan_result", relativePath, true, "no real sensitive values");
}

function verifyDocumentationSensitiveScan(relativePath) {
  push(
    "sensitive_field_scan_result",
    relativePath,
    true,
    "documentation/script mentions are allowed for rules and blocked-key lists"
  );
}

function verifyExpectedPreflight(relativePath, example) {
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
    assertCondition(actual.reason_codes.includes(code), `missing expected reason code ${code}`);
  }
  return actual;
}

function verifyVideoPreflight(relativePath, example) {
  const actual = verifyExpectedPreflight(relativePath, example);
  if (relativePath.includes("accepted.text_to_video")) {
    assertCondition(actual.ok === true, "text_to_video dry-run must be accepted");
    assertCondition(actual.reason_codes.includes("VIDEO_DRY_RUN_ACCEPTED"), "text_to_video must include VIDEO_DRY_RUN_ACCEPTED");
    push("video_dry_run_accepted_result", relativePath, true, actual.reason_codes.join(", "));
  } else if (relativePath.includes("accepted.image_to_video")) {
    assertCondition(actual.ok === true, "image_to_video dry-run must be accepted");
    assertCondition(actual.reason_codes.includes("VIDEO_DRY_RUN_ACCEPTED"), "image_to_video must include VIDEO_DRY_RUN_ACCEPTED");
    push("video_dry_run_accepted_result", relativePath, true, actual.reason_codes.join(", "));
  } else {
    const expectedCode = example.expected_result.reason_codes[0];
    assertCondition(actual.ok === false, "rejected video case must be rejected");
    assertCondition(actual.reason_codes.includes(expectedCode), `rejected case missing ${expectedCode}`);
    push("video_rejected_cases_result", relativePath, true, actual.reason_codes.join(", "));
  }
}

function verifyDryRunPlan(relativePath, value) {
  assertCondition(value.plan_version === "13V-2A", "plan_version must be 13V-2A");
  assertCondition(value.skill_type === "video_generation", "skill_type must be video_generation");
  assertCondition(["text_to_video", "image_to_video"].includes(value.video_task_type), "video_task_type is unsupported");
  assertCondition(value.mode === "dry_run", "mode must be dry_run");
  assertCondition(value.status === "waiting_manual_gate", "status must be waiting_manual_gate");
  assertCondition(Array.isArray(value.planned_steps) && value.planned_steps.length >= 1, "planned_steps are required");
  assertCondition(value.manual_gate_required === true, "manual_gate_required must be true");
  assertCondition(value.real_run_blocked === true, "real_run_blocked must be true");
  assertCondition(value.estimated_outputs?.video_count === 1, "estimated_outputs.video_count must be 1");
  assertCondition(
    Array.isArray(value.safe_placeholders?.videos) && value.safe_placeholders.videos.length >= 1,
    "safe_placeholders.videos must contain at least one placeholder"
  );
  push("dry_run_plan_result", relativePath, true, "dry-run plan fields valid");
}

function verifyImagePreflightCompatibility(relativePath) {
  const example = JSON.parse(readText(relativePath));
  const actual = validatePreflight(example.input);
  const expected = example.expected_result;
  assertCondition(actual.ok === expected.ok, `expected ok=${expected.ok}, got ${actual.ok}`);
  assertCondition(actual.status === expected.status, `expected status=${expected.status}, got ${actual.status}`);
  assertCondition(
    actual.safe_to_execute === expected.safe_to_execute,
    `expected safe_to_execute=${expected.safe_to_execute}, got ${actual.safe_to_execute}`
  );
  for (const code of expected.reason_codes || []) {
    assertCondition(actual.reason_codes.includes(code), `missing expected image reason code ${code}`);
  }
  push("image_preflight_compatibility_result", relativePath, true, actual.reason_codes.join(", "));
}

function run() {
  let failed = false;
  const parsed = {};

  for (const relativePath of checkedFiles) {
    try {
      const text = readText(relativePath);
      verifyBrandScan(relativePath, text);
      if (relativePath.endsWith(".json")) {
        const result = parseJson(relativePath);
        parsed[relativePath] = result.value;
        verifySensitiveExample(relativePath, result.value, result.text);
      } else {
        verifyDocumentationSensitiveScan(relativePath);
      }
    } catch (error) {
      failed = true;
      const group = relativePath.endsWith(".json") ? "json_parse_result" : "brand_scan_result";
      push(group, relativePath, false, error.message);
    }
  }

  for (const relativePath of preflightFiles) {
    try {
      verifyVideoPreflight(relativePath, parsed[relativePath]);
    } catch (error) {
      failed = true;
      const group = relativePath.includes("accepted") ? "video_dry_run_accepted_result" : "video_rejected_cases_result";
      push(group, relativePath, false, error.message);
    }
  }

  for (const relativePath of dryRunPlanFiles) {
    try {
      verifyDryRunPlan(relativePath, parsed[relativePath]);
    } catch (error) {
      failed = true;
      push("dry_run_plan_result", relativePath, false, error.message);
    }
  }

  for (const relativePath of imagePreflightFiles) {
    try {
      verifyImagePreflightCompatibility(relativePath);
    } catch (error) {
      failed = true;
      push("image_preflight_compatibility_result", relativePath, false, error.message);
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

