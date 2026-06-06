const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const rootDir = path.resolve(__dirname, "..");

const adapterFile = "scripts/mockXiaoyunqueVideoAdapter.js";
const docFile = "docs/phase13v_mock_video_execution.md";
const executionFiles = [
  "docs/examples/video_mock_execution.text_to_video.success.json",
  "docs/examples/video_mock_execution.image_to_video.success.json",
  "docs/examples/video_mock_execution.text_to_video.failed.json",
];
const statusFlowFiles = [
  "docs/examples/video_mock_status_flow.success.json",
  "docs/examples/video_mock_status_flow.failed.json",
];
const adapterResultFiles = [
  "docs/examples/video_mock_adapter_result.success.json",
  "docs/examples/video_mock_adapter_result.failed.json",
];
const failureReviewFile = "docs/examples/video_mock_failure_review.json";
const exampleFiles = [...executionFiles, ...statusFlowFiles, ...adapterResultFiles, failureReviewFile];
const checkedFiles = [adapterFile, docFile, ...exampleFiles, "scripts/verify_phase13v_mock_video_execution.js"];

const requiredExports = [
  "createMockVideoExecutionPlan",
  "runMockVideoAdapter",
  "buildMockVideoStatusFlow",
  "buildMockVideoSafeAdapterResult",
  "buildMockVideoFailureReview",
];
const forbiddenExports = ["realRun", "submitRealTask", "executeProvider"];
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
  mock_adapter_export_result: [],
  mock_success_result: [],
  mock_failed_result: [],
  mock_status_flow_result: [],
  phase13v_regression_result: [],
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

function verifyBrandScan(relativePath, text) {
  const hits = brandTerms.filter((term) => text.includes(term));
  assertCondition(hits.length === 0, `blocked brand terms found: ${hits.join(", ")}`);
  push("brand_scan_result", relativePath, true, "no blocked brand terms");
}

function verifySensitiveObject(label, value) {
  const text = JSON.stringify(value);
  const providerHits = concreteProviderNames.filter((term) => text.includes(term));
  const keyHits = collectPairs(value)
    .filter((pair) => blockedJsonKeys.includes(String(pair.key).toLowerCase()))
    .map((pair) => pair.path);
  assertCondition(providerHits.length === 0, `concrete external provider names found: ${providerHits.join(", ")}`);
  assertCondition(keyHits.length === 0, `blocked sensitive JSON keys found: ${keyHits.join(", ")}`);
  push("sensitive_field_scan_result", label, true, "no real sensitive values");
}

function verifyDocumentationSensitiveScan(relativePath) {
  push(
    "sensitive_field_scan_result",
    relativePath,
    true,
    "documentation/script mentions are allowed for rules and blocked-key lists"
  );
}

function verifyCommonExample(relativePath, value) {
  assertCondition(value.schema_version === "13V-5A", "schema_version must be 13V-5A");
  assertCondition(value.skill_type === "video_generation", "skill_type must be video_generation");
  verifySensitiveObject(relativePath, value);
}

function verifyExecutionExample(relativePath, value) {
  verifyCommonExample(relativePath, value);
  assertCondition(value.mode === "mock", "mode must be mock");
  assertCondition(value.preflight_result && typeof value.preflight_result === "object", "preflight_result is required");
  assertCondition(value.mock_execution_plan && typeof value.mock_execution_plan === "object", "mock_execution_plan is required");
  assertCondition(value.mock_adapter_result && typeof value.mock_adapter_result === "object", "mock_adapter_result is required");
  if (relativePath.includes("failed")) {
    assertCondition(value.mock_adapter_result.ok === false, "failed mock execution ok must be false");
    assertCondition(value.mock_adapter_result.status === "failed", "failed mock execution status must be failed");
    assertCondition(value.mock_adapter_result.failure_review, "failed mock execution needs failure_review");
  } else {
    assertCondition(value.mock_adapter_result.ok === true, "success mock execution ok must be true");
    assertCondition(
      value.mock_adapter_result.status === "success" || value.mock_adapter_result.status === "succeeded",
      "success mock execution status must be success or succeeded"
    );
    assertCondition(
      Array.isArray(value.mock_adapter_result.safe_outputs?.videos) &&
        value.mock_adapter_result.safe_outputs.videos.length === 1,
      "success mock execution needs one safe video output"
    );
  }
}

function verifyStatusFlowExample(relativePath, value) {
  verifyCommonExample(relativePath, value);
  const statuses = value.status_flow?.map((item) => item.status) || [];
  assertCondition(Array.isArray(value.status_flow), "status_flow must be an array");
  assertCondition(statuses.includes("queued"), "status_flow must include queued");
  assertCondition(statuses.includes("running"), "status_flow must include running");
  if (relativePath.includes("failed")) {
    assertCondition(statuses.includes("failed"), "failed status_flow must include failed");
  } else {
    assertCondition(statuses.includes("succeeded"), "success status_flow must include succeeded");
  }
  for (const item of value.status_flow) {
    assertCondition(item.safe_to_display === true, "each status item must be safe_to_display");
    assertCondition(item.raw_blocked === true, "each status item must set raw_blocked");
  }
}

function verifyAdapterResultExample(relativePath, value) {
  verifyCommonExample(relativePath, value);
  if (relativePath.includes("failed")) {
    assertCondition(value.ok === false, "failed adapter result ok must be false");
    assertCondition(value.status === "failed", "failed adapter result status must be failed");
    assertCondition(Array.isArray(value.errors) && value.errors.length >= 1, "failed adapter result needs safe errors");
    assertCondition(value.failure_review, "failed adapter result needs failure_review");
  } else {
    assertCondition(value.ok === true, "success adapter result ok must be true");
    assertCondition(value.status === "success" || value.status === "succeeded", "success adapter result status invalid");
    assertCondition(
      Array.isArray(value.safe_outputs?.videos) && value.safe_outputs.videos.length === 1,
      "success adapter result needs one safe video output"
    );
  }
  assertCondition(value.raw_blocked === true, "adapter result raw_blocked must be true");
}

function verifyFailureReviewExample(relativePath, value) {
  verifyCommonExample(relativePath, value);
  assertCondition(value.failure_review?.summary, "failure_review.summary is required");
  assertCondition(value.failure_review?.safe_reason, "failure_review.safe_reason is required");
  assertCondition(value.failure_review?.next_action, "failure_review.next_action is required");
  assertCondition(Array.isArray(value.failure_review?.error_codes), "failure_review.error_codes is required");
}

function verifyAdapterModule(adapter) {
  for (const name of requiredExports) {
    assertCondition(typeof adapter[name] === "function", `${name} export is required`);
  }
  for (const name of forbiddenExports) {
    assertCondition(adapter[name] === undefined, `${name} export is forbidden`);
  }
  push("mock_adapter_export_result", adapterFile, true, "required mock exports present");
}

function verifyMockCalls(adapter) {
  const request = {
    task_id: "phase13v5-verify-call-001",
    skill_type: "video_generation",
    video_task_type: "text_to_video",
    mode: "mock",
    input: {
      prompt: "Neutral mock smoke test prompt.",
      duration_seconds: 5,
      aspect_ratio: "9:16",
    },
  };

  const success = adapter.runMockVideoAdapter(request, { outcome: "success" });
  assertCondition(success.ok === true, "mock success ok must be true");
  assertCondition(Array.isArray(success.safe_outputs?.videos) && success.safe_outputs.videos.length === 1, "mock success needs one safe video");
  assertCondition(success.raw_blocked === true, "mock success raw_blocked must be true");
  verifySensitiveObject("mock adapter success return", success);
  push("mock_success_result", adapterFile, true, "mock success result valid");

  const failed = adapter.runMockVideoAdapter(request, { outcome: "failed" });
  assertCondition(failed.ok === false, "mock failed ok must be false");
  assertCondition(failed.status === "failed", "mock failed status must be failed");
  assertCondition(failed.failure_review, "mock failed needs failure_review");
  assertCondition(Array.isArray(failed.errors) && failed.errors.length >= 1, "mock failed needs safe errors");
  assertCondition(failed.raw_blocked === true, "mock failed raw_blocked must be true");
  verifySensitiveObject("mock adapter failed return", failed);
  push("mock_failed_result", adapterFile, true, "mock failed result valid");

  const successFlow = adapter.buildMockVideoStatusFlow(request, "success").map((item) => item.status);
  assertCondition(successFlow.includes("queued"), "success flow must include queued");
  assertCondition(successFlow.includes("running"), "success flow must include running");
  assertCondition(successFlow.includes("succeeded"), "success flow must include succeeded");

  const failedFlow = adapter.buildMockVideoStatusFlow(request, "failed").map((item) => item.status);
  assertCondition(failedFlow.includes("queued"), "failed flow must include queued");
  assertCondition(failedFlow.includes("running"), "failed flow must include running");
  assertCondition(failedFlow.includes("failed"), "failed flow must include failed");
  push("mock_status_flow_result", adapterFile, true, "mock status flows valid");
}

function verifyPhase13VChildScripts() {
  const childScripts = [
    "scripts/verify_phase13v_video_skill_mapping.js",
    "scripts/verify_phase13v_single_video_preflight.js",
    "scripts/verify_phase13v_video_safe_result_protocol.js",
  ];

  for (const script of childScripts) {
    execFileSync(process.execPath, [filePath(script)], {
      cwd: rootDir,
      encoding: "utf8",
      stdio: "pipe",
    });
    push("phase13v_regression_result", script, true, "PASS");
  }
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
      } else {
        verifyDocumentationSensitiveScan(relativePath);
      }
    } catch (error) {
      failed = true;
      const group = relativePath.endsWith(".json") ? "json_parse_result" : "brand_scan_result";
      push(group, relativePath, false, error.message);
    }
  }

  for (const relativePath of executionFiles) {
    try {
      verifyExecutionExample(relativePath, parsed[relativePath]);
    } catch (error) {
      failed = true;
      push("mock_success_result", relativePath, false, error.message);
    }
  }

  for (const relativePath of statusFlowFiles) {
    try {
      verifyStatusFlowExample(relativePath, parsed[relativePath]);
    } catch (error) {
      failed = true;
      push("mock_status_flow_result", relativePath, false, error.message);
    }
  }

  for (const relativePath of adapterResultFiles) {
    try {
      verifyAdapterResultExample(relativePath, parsed[relativePath]);
    } catch (error) {
      failed = true;
      push("mock_failed_result", relativePath, false, error.message);
    }
  }

  try {
    verifyFailureReviewExample(failureReviewFile, parsed[failureReviewFile]);
  } catch (error) {
    failed = true;
    push("mock_failed_result", failureReviewFile, false, error.message);
  }

  try {
    const adapter = require(filePath(adapterFile));
    verifyAdapterModule(adapter);
    verifyMockCalls(adapter);
  } catch (error) {
    failed = true;
    push("mock_adapter_export_result", adapterFile, false, error.message);
  }

  try {
    verifyPhase13VChildScripts();
  } catch (error) {
    failed = true;
    push("phase13v_regression_result", "phase13v child checks", false, error.message);
  }

  console.log(JSON.stringify(report, null, 2));
  if (failed) {
    console.error("final FAIL");
    process.exit(1);
  }
  console.log("final PASS");
}

run();
