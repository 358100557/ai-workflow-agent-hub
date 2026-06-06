const fs = require("fs");
const path = require("path");

const rootDir = path.resolve(__dirname, "..");

const docFile = "docs/phase13v_video_safe_result_protocol.md";
const previewFiles = [
  "docs/examples/video_preview_result.text_to_video.json",
  "docs/examples/video_preview_result.image_to_video.json",
];
const statusFiles = [
  "docs/examples/video_status_placeholder.queued.json",
  "docs/examples/video_status_placeholder.running.json",
  "docs/examples/video_status_placeholder.succeeded.json",
  "docs/examples/video_status_placeholder.failed.json",
];
const safeAdapterPreviewFile = "docs/examples/video_safe_adapter_result.preview.json";
const statusQueryFile = "docs/examples/video_safe_adapter_result.status_query.json";
const futureSuccessFile = "docs/examples/video_safe_adapter_result.future_success.json";
const futureFailedFile = "docs/examples/video_safe_adapter_result.future_failed.json";
const exampleFiles = [
  ...previewFiles,
  ...statusFiles,
  safeAdapterPreviewFile,
  statusQueryFile,
  futureSuccessFile,
  futureFailedFile,
];
const checkedFiles = [
  docFile,
  ...exampleFiles,
  "scripts/verify_phase13v_video_safe_result_protocol.js",
];

const statusValues = new Set(["queued", "running", "succeeded", "failed"]);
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
  preview_result_check: [],
  status_placeholder_check: [],
  safe_adapter_result_check: [],
  future_success_failed_check: [],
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

function verifyCommonExample(relativePath, value) {
  assertCondition(value.schema_version === "13V-3A", "schema_version must be 13V-3A");
  assertCondition(value.skill_type === "video_generation", "skill_type must be video_generation");
}

function verifyBrandScan(relativePath, text) {
  const hits = brandTerms.filter((term) => text.includes(term));
  assertCondition(hits.length === 0, `blocked brand terms found: ${hits.join(", ")}`);
  push("brand_scan_result", relativePath, true, "no blocked brand terms");
}

function verifySensitiveExample(relativePath, value, text) {
  const providerHits = concreteProviderNames.filter((term) => text.includes(term));
  const keyHits = collectPairs(value)
    .filter((pair) => blockedJsonKeys.includes(String(pair.key).toLowerCase()))
    .map((pair) => pair.path);
  assertCondition(providerHits.length === 0, `concrete external provider names found: ${providerHits.join(", ")}`);
  assertCondition(keyHits.length === 0, `blocked sensitive JSON keys found: ${keyHits.join(", ")}`);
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

function verifyPreview(relativePath, value) {
  verifyCommonExample(relativePath, value);
  assertCondition(value.status === "waiting_manual_gate", "preview status must be waiting_manual_gate");
  assertCondition(value.manual_gate_required === true, "manual_gate_required must be true");
  assertCondition(value.real_run_blocked === true, "real_run_blocked must be true");
  assertCondition(value.estimated_outputs?.video_count === 1, "estimated_outputs.video_count must be 1");
  assertCondition(
    Array.isArray(value.safe_placeholders?.videos) && value.safe_placeholders.videos.length >= 1,
    "safe_placeholders.videos must contain at least one placeholder"
  );
  push("preview_result_check", relativePath, true, "preview result fields valid");
}

function verifyStatusPlaceholder(relativePath, value) {
  verifyCommonExample(relativePath, value);
  assertCondition(statusValues.has(value.status), "status placeholder has unsupported status");
  assertCondition(value.safe_to_display === true, "safe_to_display must be true");
  assertCondition(value.raw_blocked === true, "raw_blocked must be true");
  if (value.status === "failed") {
    assertCondition(value.failure_review && typeof value.failure_review === "object", "failed status requires failure_review");
  }
  push("status_placeholder_check", relativePath, true, "status placeholder fields valid");
}

function verifySafeAdapterPreview(relativePath, value) {
  verifyCommonExample(relativePath, value);
  assertCondition(value.ok === true, "preview adapter ok must be true");
  assertCondition(value.status === "preview", "preview adapter status must be preview");
  assertCondition(value.manual_gate_required === true, "manual_gate_required must be true");
  assertCondition(value.real_run_blocked === true, "real_run_blocked must be true");
  assertCondition(value.raw_blocked === true, "raw_blocked must be true");
  push("safe_adapter_result_check", relativePath, true, "safe adapter preview fields valid");
}

function verifyStatusQuery(relativePath, value) {
  verifyCommonExample(relativePath, value);
  assertCondition(value.ok === true, "status query ok must be true");
  assertCondition(value.status === "queued" || value.status === "running", "status query status must be queued or running");
  assertCondition(value.status_info && typeof value.status_info === "object", "status_info is required");
  assertCondition(value.raw_blocked === true, "raw_blocked must be true");
  push("safe_adapter_result_check", relativePath, true, "status query result fields valid");
}

function verifyFutureSuccess(relativePath, value) {
  verifyCommonExample(relativePath, value);
  assertCondition(value.ok === true, "future success ok must be true");
  assertCondition(value.status === "success" || value.status === "succeeded", "future success status must be success or succeeded");
  assertCondition(Array.isArray(value.items) && value.items.length === 1, "future success items length must be 1");
  assertCondition(
    Array.isArray(value.safe_outputs?.videos) && value.safe_outputs.videos.length === 1,
    "future success safe_outputs.videos length must be 1"
  );
  assertCondition(value.raw_blocked === true, "raw_blocked must be true");
  push("future_success_failed_check", relativePath, true, "future success fields valid");
}

function verifyFutureFailed(relativePath, value) {
  verifyCommonExample(relativePath, value);
  assertCondition(value.ok === false, "future failed ok must be false");
  assertCondition(value.status === "failed", "future failed status must be failed");
  assertCondition(value.failure_review && typeof value.failure_review === "object", "failure_review is required");
  assertCondition(Array.isArray(value.errors) && value.errors.length >= 1, "future failed needs at least one safe error");
  assertCondition(value.raw_blocked === true, "raw_blocked must be true");
  push("future_success_failed_check", relativePath, true, "future failed fields valid");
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

  for (const relativePath of previewFiles) {
    try {
      verifyPreview(relativePath, parsed[relativePath]);
    } catch (error) {
      failed = true;
      push("preview_result_check", relativePath, false, error.message);
    }
  }

  for (const relativePath of statusFiles) {
    try {
      verifyStatusPlaceholder(relativePath, parsed[relativePath]);
    } catch (error) {
      failed = true;
      push("status_placeholder_check", relativePath, false, error.message);
    }
  }

  try {
    verifySafeAdapterPreview(safeAdapterPreviewFile, parsed[safeAdapterPreviewFile]);
  } catch (error) {
    failed = true;
    push("safe_adapter_result_check", safeAdapterPreviewFile, false, error.message);
  }

  try {
    verifyStatusQuery(statusQueryFile, parsed[statusQueryFile]);
  } catch (error) {
    failed = true;
    push("safe_adapter_result_check", statusQueryFile, false, error.message);
  }

  try {
    verifyFutureSuccess(futureSuccessFile, parsed[futureSuccessFile]);
  } catch (error) {
    failed = true;
    push("future_success_failed_check", futureSuccessFile, false, error.message);
  }

  try {
    verifyFutureFailed(futureFailedFile, parsed[futureFailedFile]);
  } catch (error) {
    failed = true;
    push("future_success_failed_check", futureFailedFile, false, error.message);
  }

  console.log(JSON.stringify(report, null, 2));
  if (failed) {
    console.error("final FAIL");
    process.exit(1);
  }
  console.log("final PASS");
}

run();

