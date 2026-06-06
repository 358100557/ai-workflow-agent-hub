const fs = require("fs");
const path = require("path");

const rootDir = path.resolve(__dirname, "..");

const mappingDoc = "docs/phase13v_xiaoyunque_video_skill_mapping.md";
const requestFiles = [
  "docs/examples/video_skill_request.text_to_video.json",
  "docs/examples/video_skill_request.image_to_video.json",
];
const previewFile = "docs/examples/video_skill_preview.video_generation.json";
const successFile = "docs/examples/video_safe_adapter_result.success.json";
const failedFile = "docs/examples/video_safe_adapter_result.failed.json";
const exampleFiles = [...requestFiles, previewFile, successFile, failedFile];
const checkedFiles = [mappingDoc, ...exampleFiles, "scripts/verify_phase13v_video_skill_mapping.js"];

const allowedTaskTypes = new Set(["text_to_video", "image_to_video"]);
const brandTerms = ["\u5c0f\u7c73", "S" + "U7", "xia" + "omi", "Xia" + "omi"];
const blockedExampleTerms = [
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
  video_request_result: [],
  video_preview_result: [],
  video_safe_adapter_result: [],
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

function getDuration(value) {
  return value.duration_seconds ?? value.input?.duration_seconds ?? value.estimated_outputs?.duration_seconds;
}

function getAspectRatio(value) {
  return value.aspect_ratio ?? value.input?.aspect_ratio ?? value.estimated_outputs?.aspect_ratio;
}

function verifyVersion(relativePath, value) {
  assertCondition(
    Boolean(value.contract_version || value.schema_version),
    "contract_version or schema_version is required"
  );
}

function verifyVideoRequest(relativePath, value) {
  verifyVersion(relativePath, value);
  assertCondition(value.skill_type === "video_generation", "skill_type must be video_generation");
  assertCondition(allowedTaskTypes.has(value.video_task_type), "video_task_type must be text_to_video or image_to_video");
  assertCondition(getDuration(value) <= 7, "duration_seconds must be <= 7");
  assertCondition(Boolean(getAspectRatio(value)), "aspect_ratio is required");
  assertCondition(value.manual_gate?.required === true, "manual_gate.required must be true");
  assertCondition(value.manual_gate?.confirmed === false, "manual_gate.confirmed must be false");
  assertCondition(value.constraints?.allow_batch === false, "constraints.allow_batch must be false");
  assertCondition(value.constraints?.allow_video_batch === false, "constraints.allow_video_batch must be false");
  assertCondition(value.provider_policy?.ui_direct_provider === false, "provider_policy.ui_direct_provider must be false");
  assertCondition(value.safety?.expose_raw_result === false, "safety.expose_raw_result must be false");
  assertCondition(Array.isArray(value.input?.reference_images), "input.reference_images must be an array");
  assertCondition(Array.isArray(value.input?.reference_videos), "input.reference_videos must be an array");
  if (value.video_task_type === "image_to_video") {
    assertCondition(value.input.reference_images.length >= 1, "image_to_video requires at least one safe reference image");
  }
  push("video_request_result", relativePath, true, "video request fields valid");
}

function verifyPreview(relativePath, value) {
  verifyVersion(relativePath, value);
  assertCondition(value.skill_type === "video_generation", "skill_type must be video_generation");
  assertCondition(value.preview_status === "waiting_manual_gate", "preview_status must be waiting_manual_gate");
  assertCondition(value.manual_gate_required === true, "manual_gate_required must be true");
  assertCondition(value.estimated_outputs?.video_count === 1, "estimated_outputs.video_count must be 1");
  const plannedSteps = value.planned_steps || [];
  for (const step of [
    "validate video request",
    "prepare safe video task",
    "submit single video task after manual gate",
    "poll status",
    "collect safe video result link",
  ]) {
    assertCondition(plannedSteps.includes(step), `planned_steps missing: ${step}`);
  }
  push("video_preview_result", relativePath, true, "video preview fields valid");
}

function verifySafeSuccess(relativePath, value) {
  verifyVersion(relativePath, value);
  assertCondition(value.skill_type === "video_generation", "skill_type must be video_generation");
  assertCondition(value.ok === true, "success ok must be true");
  assertCondition(value.status === "success", "success status must be success");
  assertCondition(Array.isArray(value.items) && value.items.length === 1, "success items length must be 1");
  assertCondition(
    Array.isArray(value.safe_outputs?.videos) && value.safe_outputs.videos.length === 1,
    "success safe_outputs.videos length must be 1"
  );
  assertCondition(value.raw_blocked === true, "success raw_blocked must be true");
  push("video_safe_adapter_result", relativePath, true, "safe success result fields valid");
}

function verifySafeFailed(relativePath, value) {
  verifyVersion(relativePath, value);
  assertCondition(value.skill_type === "video_generation", "skill_type must be video_generation");
  assertCondition(value.ok === false, "failed ok must be false");
  assertCondition(value.status === "failed", "failed status must be failed");
  assertCondition(Array.isArray(value.items) && value.items.length === 0, "failed items must be empty");
  assertCondition(
    Array.isArray(value.safe_outputs?.videos) && value.safe_outputs.videos.length === 0,
    "failed safe_outputs.videos must be empty"
  );
  assertCondition(value.failure_review && typeof value.failure_review === "object", "failure_review is required");
  assertCondition(Array.isArray(value.errors) && value.errors.length >= 1, "failed result needs at least one safe error");
  assertCondition(value.raw_blocked === true, "failed raw_blocked must be true");
  push("video_safe_adapter_result", relativePath, true, "safe failed result fields valid");
}

function verifyBrandScan(relativePath, text) {
  const hits = brandTerms.filter((term) => text.includes(term));
  assertCondition(hits.length === 0, `blocked brand terms found: ${hits.join(", ")}`);
  push("brand_scan_result", relativePath, true, "no blocked brand terms");
}

function verifySensitiveExample(relativePath, text) {
  const lowerText = text.toLowerCase();
  const sensitiveHits = blockedExampleTerms.filter((term) => lowerText.includes(term));
  const providerHits = concreteProviderNames.filter((term) => text.includes(term));
  assertCondition(
    sensitiveHits.length === 0,
    `example JSON contains blocked sensitive field names: ${sensitiveHits.join(", ")}`
  );
  assertCondition(
    providerHits.length === 0,
    `example JSON contains concrete external provider names: ${providerHits.join(", ")}`
  );
  push("sensitive_field_scan_result", relativePath, true, "no example sensitive fields or provider names");
}

function verifyDocumentationSensitiveScan(relativePath) {
  push(
    "sensitive_field_scan_result",
    relativePath,
    true,
    "documentation/script mentions are allowed for rules and blocked-key lists"
  );
}

function main() {
  let failed = false;
  const parsed = {};

  for (const relativePath of checkedFiles) {
    try {
      const text = readText(relativePath);
      verifyBrandScan(relativePath, text);
      if (relativePath.endsWith(".json")) {
        const result = parseJson(relativePath);
        parsed[relativePath] = result.value;
        verifySensitiveExample(relativePath, result.text);
      } else {
        verifyDocumentationSensitiveScan(relativePath);
      }
    } catch (error) {
      failed = true;
      if (relativePath.endsWith(".json")) {
        push("json_parse_result", relativePath, false, error.message);
      } else {
        push("brand_scan_result", relativePath, false, error.message);
      }
    }
  }

  for (const relativePath of requestFiles) {
    try {
      verifyVideoRequest(relativePath, parsed[relativePath]);
    } catch (error) {
      failed = true;
      push("video_request_result", relativePath, false, error.message);
    }
  }

  try {
    verifyPreview(previewFile, parsed[previewFile]);
  } catch (error) {
    failed = true;
    push("video_preview_result", previewFile, false, error.message);
  }

  try {
    verifySafeSuccess(successFile, parsed[successFile]);
  } catch (error) {
    failed = true;
    push("video_safe_adapter_result", successFile, false, error.message);
  }

  try {
    verifySafeFailed(failedFile, parsed[failedFile]);
  } catch (error) {
    failed = true;
    push("video_safe_adapter_result", failedFile, false, error.message);
  }

  console.log(JSON.stringify(report, null, 2));
  if (failed) {
    console.error("final FAIL");
    process.exit(1);
  }
  console.log("final PASS");
}

main();

