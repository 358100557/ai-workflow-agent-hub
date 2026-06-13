"use strict";

const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");

const {
  assertNoSensitiveText,
  buildPhase21ASuccessResultFixture,
  buildWaitingApprovalResultFixture,
  redactSensitiveText,
  runFeishuResultCallbackLite,
  sanitizeFeishuApiResult,
} = require("./phase_21b_feishu_result_callback_lite");

const ROOT = path.resolve(__dirname, "..");
const PHASE = "21D-1";
const REAL_LINK_CALLBACK_CONFIRM_ENV = "PHASE_21D1_REAL_FEISHU_LINK_CALLBACK_CONFIRM";
const LOCAL_PREVIEW_BASE_URL_ENV = "PHASE_21D1_LOCAL_PREVIEW_BASE_URL";

const URL_FIELDS = [
  "public_url",
  "result_url",
  "image_url",
  "hosted_url",
  "download_url",
  "url",
];

const SENSITIVE_URL_MARKERS = [
  "access_token",
  "api_key",
  "apikey",
  "authorization",
  "credential",
  "encrypt_key",
  "key=",
  "secret",
  "signature",
  "tenant_access_token",
  "token",
  "webhook",
];

function isObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function normalizeText(value) {
  return String(value || "").replace(/\r/g, " ").replace(/\n/g, " ").replace(/\s+/g, " ").trim();
}

function normalizePathText(value) {
  return String(value || "").replace(/\\/g, "/").trim();
}

function isLocalAbsolutePath(value) {
  const text = normalizePathText(value);
  return /^[a-zA-Z]:\//.test(text) ||
    text.startsWith("//") ||
    text.startsWith("file://") ||
    /^\/(?:Users|home|mnt|tmp|var|private)\//i.test(text);
}

function hasSensitiveUrlContent(value) {
  const lowered = normalizeText(value).toLowerCase();
  return SENSITIVE_URL_MARKERS.some((marker) => lowered.includes(marker));
}

function makeUnavailable(reason, overrides = {}) {
  return {
    result_link_available: false,
    result_url: "",
    result_link_label: "\u67e5\u770b\u751f\u6210\u7ed3\u679c",
    result_link_source: "none",
    result_link_scope: "none",
    result_link_safe: overrides.result_link_safe !== false,
    result_link_reason: reason,
    public_access: false,
    feishu_mobile_access_may_fail: false,
    ...overrides,
  };
}

function makeAvailable(url, source, scope) {
  const localPreview = scope === "local_preview";
  return {
    result_link_available: true,
    result_url: url,
    result_link_label: "\u67e5\u770b\u751f\u6210\u7ed3\u679c",
    result_link_source: source,
    result_link_scope: scope,
    result_link_safe: true,
    result_link_reason: "",
    public_access: !localPreview,
    feishu_mobile_access_may_fail: localPreview,
  };
}

function sourceKind(fieldName) {
  if (fieldName === "url") return "public_url";
  return fieldName || "public_url";
}

function validateHttpUrlCandidate(rawValue, source) {
  const text = normalizeText(rawValue);
  if (!text) return makeUnavailable("empty_result_link");
  if (isLocalAbsolutePath(text)) {
    return makeUnavailable("unsafe_local_absolute_path", { result_link_safe: false });
  }
  let parsed;
  try {
    parsed = new URL(text);
  } catch (_error) {
    return makeUnavailable("unsupported_result_link_scheme");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return makeUnavailable("unsupported_result_link_scheme");
  }
  if (hasSensitiveUrlContent(text)) {
    return makeUnavailable("sensitive_url_blocked", { result_link_safe: false });
  }
  const host = parsed.hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "::1") {
    return makeAvailable(text, "local_preview_url", "local_preview");
  }
  return makeAvailable(text, source, "public");
}

function imageEntriesOf(container) {
  if (!isObject(container)) return [];
  if (Array.isArray(container.outputs?.images)) return container.outputs.images.filter(isObject);
  return [];
}

function collectUrlCandidates(result, adapterResult) {
  const candidates = [];
  const sources = [
    { prefix: "result", value: result },
    { prefix: "adapter_result", value: adapterResult },
  ];
  for (const source of sources) {
    for (const field of URL_FIELDS) {
      if (source.value && source.value[field]) {
        candidates.push({
          field,
          source: sourceKind(field),
          path: `${source.prefix}.${field}`,
          value: source.value[field],
        });
      }
    }
    imageEntriesOf(source.value).forEach((image, imageIndex) => {
      for (const field of URL_FIELDS) {
        if (image[field]) {
          candidates.push({
            field,
            source: sourceKind(field),
            path: `${source.prefix}.outputs.images[${imageIndex}].${field}`,
            value: image[field],
          });
        }
      }
      if (image.path && /^https?:\/\//i.test(normalizeText(image.path))) {
        candidates.push({
          field: "path",
          source: "public_url",
          path: `${source.prefix}.outputs.images[${imageIndex}].path`,
          value: image.path,
        });
      }
      if (image.path && isLocalAbsolutePath(image.path)) {
        candidates.push({
          field: "path",
          source: "local_absolute_path",
          path: `${source.prefix}.outputs.images[${imageIndex}].path`,
          value: image.path,
        });
      }
    });
  }
  return candidates;
}

function relativeArtifactPathOf(result, adapterResult) {
  const sources = [result, adapterResult];
  for (const source of sources) {
    for (const image of imageEntriesOf(source)) {
      const candidate = normalizePathText(image.relative_path || image.artifact_relative_path || image.path || "");
      if (!candidate || /^https?:\/\//i.test(candidate)) continue;
      if (isLocalAbsolutePath(candidate)) return { unsafe: true, reason: "unsafe_local_absolute_path" };
      if (candidate.includes("..")) return { unsafe: true, reason: "unsafe_relative_path_traversal" };
      if (candidate.startsWith("/")) return { unsafe: true, reason: "unsafe_local_absolute_path" };
      if (candidate.startsWith("output/") || candidate.startsWith("outputs/")) {
        return { unsafe: false, relativePath: candidate };
      }
    }
  }
  return { unsafe: false, relativePath: "" };
}

function encodeRelativePathForUrl(relativePath) {
  return normalizePathText(relativePath)
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function resolveLocalPreviewUrl(result, adapterResult, localPreviewBaseUrl) {
  const base = normalizeText(localPreviewBaseUrl);
  if (!base) return null;
  const relativeArtifact = relativeArtifactPathOf(result, adapterResult);
  if (relativeArtifact.unsafe) {
    return makeUnavailable(relativeArtifact.reason, { result_link_safe: false });
  }
  if (!relativeArtifact.relativePath) return makeUnavailable("no_artifact_relative_path");
  let parsedBase;
  try {
    parsedBase = new URL(base);
  } catch (_error) {
    return makeUnavailable("invalid_local_preview_base_url", { result_link_safe: false });
  }
  if (parsedBase.protocol !== "http:" && parsedBase.protocol !== "https:") {
    return makeUnavailable("invalid_local_preview_base_url", { result_link_safe: false });
  }
  const normalizedBase = base.replace(/\/+$/, "");
  return validateHttpUrlCandidate(`${normalizedBase}/${encodeRelativePathForUrl(relativeArtifact.relativePath)}`, "local_preview_url");
}

function resolveResultLink(result, options = {}) {
  const adapterResult = options.adapterResult || result?.adapter_result || null;
  const candidates = collectUrlCandidates(result, adapterResult);
  for (const candidate of candidates) {
    const resolved = validateHttpUrlCandidate(candidate.value, candidate.source);
    if (resolved.result_link_available || resolved.result_link_safe === false) {
      return {
        ...resolved,
        result_url_field_path: candidate.path,
      };
    }
  }

  const localPreviewBaseUrl = options.localPreviewBaseUrl || process.env[LOCAL_PREVIEW_BASE_URL_ENV] || "";
  const localPreview = resolveLocalPreviewUrl(result, adapterResult, localPreviewBaseUrl);
  if (localPreview) return localPreview;

  const relativeArtifact = relativeArtifactPathOf(result, adapterResult);
  if (relativeArtifact.unsafe) {
    return makeUnavailable(relativeArtifact.reason, { result_link_safe: false });
  }
  return makeUnavailable("no_public_or_preview_url", {
    artifact_relative_path_present: Boolean(relativeArtifact.relativePath),
  });
}

function attachResultLink(result, options = {}) {
  const resultLink = resolveResultLink(result, options);
  return {
    ...result,
    result_link: resultLink,
  };
}

function sendFeishuTextWithPython(text) {
  return new Promise((resolve) => {
    const encoded = Buffer.from(text, "utf8").toString("base64");
    const code = [
      "import base64, json, sys",
      "sys.path.insert(0, sys.argv[2])",
      "from hermes.notify.feishu_sender import send_feishu_text",
      "text = base64.b64decode(sys.argv[1]).decode('utf-8')",
      "result = send_feishu_text(text=text)",
      "print(json.dumps(result, ensure_ascii=False))",
    ].join("; ");
    execFile("python", ["-c", code, encoded, ROOT], {
      cwd: ROOT,
      encoding: "utf8",
      windowsHide: true,
      timeout: 60000,
      maxBuffer: 1024 * 1024,
    }, (error, stdout, stderr) => {
      if (error) {
        resolve({
          ok: false,
          api_result: {
            error_type: error.name || "FeishuSendError",
            message: "feishu_link_callback_failed",
            stderr: stderr ? "stderr_redacted" : "",
          },
        });
        return;
      }
      try {
        resolve({ ok: true, api_result: JSON.parse(stdout || "{}") });
      } catch (_parseError) {
        resolve({ ok: false, api_result: { message: "invalid_feishu_response" } });
      }
    });
  });
}

function skippedRealSummary(result, resultLink, reason) {
  const summary = {
    phase: PHASE,
    task_id: normalizeText(result?.task_id || "phase21d1_feishu_result_link"),
    source_channel: normalizeText(result?.source_channel || "feishu"),
    review_status: normalizeText(result?.review_status || ""),
    task_status: normalizeText(result?.task_status || ""),
    artifact_status: normalizeText(result?.artifact_status || ""),
    result_link_available: resultLink.result_link_available === true,
    result_link_safe: resultLink.result_link_safe === true,
    result_link_scope: resultLink.result_link_scope || "none",
    result_link_source: resultLink.result_link_source || "none",
    result_url_present: Boolean(resultLink.result_url),
    public_access: resultLink.public_access === true,
    feishu_mobile_access_may_fail: resultLink.feishu_mobile_access_may_fail === true,
    fallback_text_callback: resultLink.result_link_available !== true,
    feishu_callback_sent: false,
    callback_status: "skipped",
    callback_type: "result_success",
    callback_sent_once: false,
    provider_called_by_callback: false,
    real_run_called_by_callback: false,
    image_uploaded: false,
    rich_card_sent: false,
    frontend_modified: false,
    result: "PARTIAL_PASS",
    block_reason: reason,
  };
  assertNoSensitiveText("phase21d1_skipped_real_summary", summary);
  return summary;
}

async function runResultLinkCallbackLite(result, options = {}) {
  const linkedResult = attachResultLink(result, options);
  const resultLink = linkedResult.result_link;
  if (options.realFeishuLinkCallback === true) {
    if (resultLink.result_link_available !== true || resultLink.result_link_safe !== true) {
      return skippedRealSummary(linkedResult, resultLink, resultLink.result_link_reason || "result_link_unavailable");
    }
    if (String(process.env[REAL_LINK_CALLBACK_CONFIRM_ENV] || "").toLowerCase() !== "true") {
      return skippedRealSummary(linkedResult, resultLink, "real_link_callback_confirm_missing");
    }
  }

  const sender = options.realFeishuLinkCallback === true ? sendFeishuTextWithPython : options.sender;
  const summary = await runFeishuResultCallbackLite(linkedResult, {
    ...options,
    sender,
    realFeishuCallback: false,
  });
  const resultUrlPresent = Boolean(resultLink.result_url);
  const callbackMessage = normalizeText(summary.callback_message_preview || "");
  const augmented = {
    ...summary,
    phase: PHASE,
    result_link_available: resultLink.result_link_available === true,
    result_link_safe: resultLink.result_link_safe === true,
    result_link_scope: resultLink.result_link_scope || "none",
    result_link_source: resultLink.result_link_source || "none",
    result_link_reason: resultLink.result_link_reason || "",
    result_url_present: resultUrlPresent,
    public_access: resultLink.public_access === true,
    feishu_mobile_access_may_fail: resultLink.feishu_mobile_access_may_fail === true,
    fallback_text_callback: summary.callback_type === "result_success" &&
      resultLink.result_link_available !== true &&
      summary.callback_message_generated === true,
    result_link_sent: summary.callback_type === "result_success" &&
      resultLink.result_link_available === true &&
      resultLink.result_link_safe === true &&
      summary.feishu_callback_sent === true &&
      callbackMessage.includes(resultLink.result_url),
    real_feishu_link_callback_requested: options.realFeishuLinkCallback === true,
    feishu_api_result: sanitizeFeishuApiResult(summary.feishu_api_result || {}),
  };
  assertNoSensitiveText("phase21d1_callback_summary", augmented);
  return augmented;
}

function resultWithPublicUrl(overrides = {}) {
  return buildPhase21ASuccessResultFixture({
    task_id: "phase21d1_public_link_success",
    outputs: {
      images: [
        {
          filename: "image-001.png",
          public_url: "https://example.com/hermes/results/image-001.png",
          source: "real_provider",
          is_placeholder: false,
          persisted: true,
          file_size_bytes: 1690444,
        },
      ],
    },
    ...overrides,
  });
}

function resultWithRelativeArtifact(overrides = {}) {
  return buildPhase21ASuccessResultFixture({
    task_id: "phase21d1_local_preview_success",
    outputs: {
      images: [
        {
          filename: "image-001.png",
          relative_path: "output/phase21a_feishu_real_runs/task/generated/image-001.png",
          source: "real_provider",
          is_placeholder: false,
          persisted: true,
          file_size_bytes: 1690444,
        },
      ],
    },
    ...overrides,
  });
}

function resultWithSensitiveUrl() {
  return resultWithPublicUrl({
    task_id: "phase21d1_sensitive_url_blocked",
    outputs: {
      images: [
        {
          filename: "image-001.png",
          public_url: "https://example.com/hermes/results/image-001.png?token=secret",
          source: "real_provider",
          is_placeholder: false,
          persisted: true,
          file_size_bytes: 1690444,
        },
      ],
    },
  });
}

function resultWithUnsafeLocalPath() {
  return buildPhase21ASuccessResultFixture({
    task_id: "phase21d1_unsafe_local_path_blocked",
    outputs: {
      images: [
        {
          filename: "image-001.png",
          path: "C:\\Users\\example\\secret\\image-001.png",
          source: "real_provider",
          is_placeholder: false,
          persisted: true,
          file_size_bytes: 1690444,
        },
      ],
    },
  });
}

function walkFiles(dir, matcher, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(fullPath, matcher, results);
    else if (matcher(fullPath)) results.push(fullPath);
  }
  return results;
}

function latestPhase21AResultRecord() {
  const outputRoot = path.join(ROOT, "output", "phase21a_feishu_real_runs");
  const resultFiles = walkFiles(outputRoot, (filePath) => path.basename(filePath) === "result.json");
  if (resultFiles.length === 0) return null;
  resultFiles.sort((left, right) => fs.statSync(right).mtimeMs - fs.statSync(left).mtimeMs);
  const resultPath = resultFiles[0];
  const runDir = path.dirname(resultPath);
  const adapterPath = path.join(runDir, "adapter_result.json");
  const result = JSON.parse(fs.readFileSync(resultPath, "utf8"));
  const adapterResult = fs.existsSync(adapterPath) ? JSON.parse(fs.readFileSync(adapterPath, "utf8")) : null;
  return {
    result,
    adapterResult,
    result_relative_path: path.relative(ROOT, resultPath).replace(/\\/g, "/"),
    adapter_result_relative_path: fs.existsSync(adapterPath) ? path.relative(ROOT, adapterPath).replace(/\\/g, "/") : "",
  };
}

function inspectLatestPhase21AResult(options = {}) {
  const record = latestPhase21AResultRecord();
  if (!record) {
    return {
      latest_phase21a_result_found: false,
      public_result_url_exists: false,
      public_result_url_field_path: "",
      project_relative_artifact_path_only: false,
      local_preview_url_available: false,
      fallback_text_callback_needed: true,
      reason: "phase21a_result_not_found",
    };
  }
  const resultLink = resolveResultLink(record.result, {
    adapterResult: record.adapterResult,
    localPreviewBaseUrl: options.localPreviewBaseUrl || "",
  });
  const relativeArtifact = relativeArtifactPathOf(record.result, record.adapterResult);
  const inspection = {
    latest_phase21a_result_found: true,
    latest_result_relative_path: record.result_relative_path,
    public_result_url_exists: resultLink.result_link_scope === "public",
    public_result_url_field_path: resultLink.result_url_field_path || "",
    project_relative_artifact_path_only: relativeArtifact.relativePath ? resultLink.result_link_scope !== "public" : false,
    local_preview_url_available: resultLink.result_link_scope === "local_preview",
    result_link_available: resultLink.result_link_available,
    result_link_safe: resultLink.result_link_safe,
    result_link_scope: resultLink.result_link_scope,
    result_link_reason: resultLink.result_link_reason,
    public_access: resultLink.public_access,
    feishu_mobile_access_may_fail: resultLink.feishu_mobile_access_may_fail,
    fallback_text_callback_needed: resultLink.result_link_available !== true,
  };
  assertNoSensitiveText("phase21d1_latest_result_inspection", inspection);
  return inspection;
}

function buildImpactChecklist() {
  return {
    task_schema: "No task schema fields are renamed; Phase 21D-1 adds optional result_link summary fields for callback formatting.",
    workflow_engine: "Not modified; resolver consumes completed approved result summaries only.",
    provider_registry: "Not touched.",
    provider_adapter: "Not touched and not called.",
    dry_run_path: "Not modified.",
    real_run_path: "Not modified and not triggered.",
    apply_preview: "Not modified.",
    manual_gate: "Not modified; waiting_approval callbacks remain blocked.",
    result_artifacts: "Read only; no output artifact is written or moved.",
    adapter_result: "Read only; URL fields are inspected if present.",
    execution_plan: "Not generated.",
    frontend_api_contract: "Not modified.",
    frontend_state_ui_flow: "Not modified.",
    feishu_notification: "Success text callback can include a safe result URL when provided; fallback text remains compatible.",
    file_output_structure: "Adds Phase 21D-1 bridge/check/test files only.",
    logs_error_reporting: "Prints safe summaries only; no raw headers, credentials, provider raw responses, or absolute paths.",
    data_compatibility_migration: "No migration required; old success callback text remains valid when no safe link exists.",
    existing_sample_tasks: "Not modified.",
    tests_smoke_checks: "Adds mock link resolver/callback tests and guarded real Feishu link callback smoke support.",
  };
}

module.exports = {
  LOCAL_PREVIEW_BASE_URL_ENV,
  PHASE,
  REAL_LINK_CALLBACK_CONFIRM_ENV,
  attachResultLink,
  buildImpactChecklist,
  buildWaitingApprovalResultFixture,
  inspectLatestPhase21AResult,
  latestPhase21AResultRecord,
  redactSensitiveText,
  resolveResultLink,
  resultWithPublicUrl,
  resultWithRelativeArtifact,
  resultWithSensitiveUrl,
  resultWithUnsafeLocalPath,
  runResultLinkCallbackLite,
};
