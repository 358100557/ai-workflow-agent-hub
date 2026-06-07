const fs = require("fs");
const https = require("https");
const path = require("path");
const { validatePreflight } = require("./preflightValidator");

const SCHEMA_VERSION = "13V-6A";
const FOLLOW_UP_SCHEMA_VERSION = "13V-7A";
const DEFAULT_TASK_ID = "mock_video_task_001";
const OUTPUT_BASE_URL = "https://xyq.jianying.com";

function loadEnvLocalIfNeeded() {
  if (process.env.XIAOYUNQUE_ACCESS_KEY) return;
  const envPath = path.join(__dirname, "..", ".env.local");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const match = line.match(/^XIAOYUNQUE_ACCESS_KEY=(.+)$/);
    if (match && !process.env.XIAOYUNQUE_ACCESS_KEY) {
      process.env.XIAOYUNQUE_ACCESS_KEY = match[1].trim();
    }
  }
}

function loadXiaoyunqueAccessKey() {
  loadEnvLocalIfNeeded();
  const key = process.env.XIAOYUNQUE_ACCESS_KEY;
  if (!key) {
    throw new Error("XIAOYUNQUE_ACCESS_KEY_NOT_FOUND");
  }
  return key;
}

function assertControlledInput(input) {
  if (input.skill_type !== "video_generation") throw new Error("VIDEO_SKILL_TYPE_REQUIRED");
  if (input.video_task_type !== "text_to_video") throw new Error("ONLY_TEXT_TO_VIDEO_REAL_RUN_ALLOWED");
  if (input.mode !== "real_run") throw new Error("REAL_RUN_MODE_REQUIRED");
  if (input.manual_gate?.confirmed !== true) throw new Error("MANUAL_GATE_NOT_CONFIRMED");
  if (input.manual_gate?.required !== true) throw new Error("MANUAL_GATE_REQUIRED");
  if (input.input?.duration_seconds > 5) throw new Error("VIDEO_DURATION_EXCEEDED");
  if (input.input?.aspect_ratio !== "9:16") throw new Error("INVALID_ASPECT_RATIO");
  if (input.input?.output_count !== 1) throw new Error("OUTPUT_COUNT_MUST_BE_ONE");
  if (input.constraints?.allow_batch === true || input.constraints?.allow_video_batch === true) {
    throw new Error("BATCH_VIDEO_BLOCKED");
  }
  if (input.provider_policy?.ui_direct_provider === true) throw new Error("UI_DIRECT_PROVIDER_BLOCKED");
  if (input.safety?.expose_raw_result === true) throw new Error("RAW_RESULT_BLOCKED");
}

function buildControlledVideoRealRunRequest(input) {
  const request = {
    contract_version: SCHEMA_VERSION,
    task_id: input.task_id || DEFAULT_TASK_ID,
    skill_type: "video_generation",
    video_task_type: "text_to_video",
    mode: "real_run",
    manual_gate: {
      required: true,
      confirmed: input.manual_gate?.confirmed === true,
    },
    input: {
      prompt: input.input?.prompt || "",
      reference_images: [],
      reference_videos: [],
      duration_seconds: Number(input.input?.duration_seconds ?? 5),
      aspect_ratio: "9:16",
      output_count: 1,
      motion_prompt: input.input?.motion_prompt || "",
      camera_move: input.input?.camera_move || "",
    },
    constraints: {
      allow_batch: false,
      allow_video_batch: false,
      max_video_count: 1,
    },
    provider_policy: {
      selection_mode: "executor_controlled",
      ui_direct_provider: false,
    },
    safety: {
      requires_safe_outputs: true,
      expose_raw_result: false,
    },
  };
  assertControlledInput(request);
  return request;
}

function buildPreflightInput(skillRequest) {
  return {
    schema_version: SCHEMA_VERSION,
    task_id: skillRequest.task_id,
    skill_request: skillRequest,
    provider_capability: {
      provider_id: "controlled_video_wrapper",
      capabilities: {
        video_generation: true,
        text_to_video: true,
        image_to_video: false,
        status_query: true,
        real_run: true,
        output_count: true,
      },
      limits: {
        max_duration_seconds: 5,
        allowed_aspect_ratios: ["9:16"],
        max_output_count: 1,
      },
      safety: {
        requires_manual_gate: true,
        ui_direct_call_allowed: false,
        allow_video_real_run: true,
        allow_batch_video_real_run: false,
      },
    },
    execution_context: {
      requested_skill_type: "video_generation",
      video_task_type: "text_to_video",
      requested_mode: "real_run",
      requested_duration_seconds: skillRequest.input.duration_seconds,
      requested_aspect_ratio: skillRequest.input.aspect_ratio,
      requested_output_count: 1,
      is_video_request: true,
      is_batch_request: false,
      has_multiple_prompts: false,
      has_multiple_models: false,
      has_multiple_providers: false,
    },
    safety_policy: {
      require_manual_gate: true,
      max_duration_seconds: 5,
      max_output_count: 1,
      allow_video_real_run: true,
      allow_batch_video: false,
      allow_ui_direct_provider: false,
      block_sensitive_fields: true,
    },
  };
}

function postJson(url, body, accessKey) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const payload = JSON.stringify(body);
    const req = https.request(
      {
        hostname: parsed.hostname,
        path: parsed.pathname,
        method: "POST",
        timeout: 30000,
        headers: {
          Authorization: `Bearer ${accessKey}`,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          try {
            const parsedJson = text ? JSON.parse(text) : {};
            resolve({ statusCode: res.statusCode, body: parsedJson });
          } catch (_error) {
            reject(new Error("SAFE_JSON_PARSE_FAILED"));
          }
        });
      }
    );
    req.on("timeout", () => {
      req.destroy(new Error("SAFE_REQUEST_TIMEOUT"));
    });
    req.on("error", () => reject(new Error("SAFE_NETWORK_ERROR")));
    req.write(payload);
    req.end();
  });
}

function parseOpenApiResponse(response) {
  if (!response || response.statusCode < 200 || response.statusCode >= 300) {
    throw new Error("SAFE_HTTP_REQUEST_FAILED");
  }
  const body = response.body || {};
  if (body.ret && body.ret !== "0") {
    throw new Error("SAFE_PROVIDER_REJECTED");
  }
  return body.data || {};
}

function findSafeUrl(value) {
  if (!value || typeof value !== "object") return "";
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findSafeUrl(item);
      if (found) return found;
    }
    return "";
  }
  for (const [key, child] of Object.entries(value)) {
    if (String(key).toLowerCase() === "url" && typeof child === "string" && /^https?:\/\//.test(child)) {
      return child;
    }
    const found = findSafeUrl(child);
    if (found) return found;
  }
  return "";
}

function findSafeVideoUrl(value) {
  if (!value || typeof value !== "object") return "";
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findSafeVideoUrl(item);
      if (found) return found;
    }
    return "";
  }
  for (const [key, child] of Object.entries(value)) {
    const keyText = String(key).toLowerCase();
    if (typeof child === "string" && /^https?:\/\//.test(child)) {
      const valueText = child.toLowerCase();
      const keyLooksVideo = keyText.includes("video") || keyText.includes("media") || keyText.includes("download");
      const valueLooksVideo = /\.(mp4|mov|webm|m3u8)(\?|$)/i.test(child);
      if (keyLooksVideo || valueLooksVideo) return child;
    }
    const found = findSafeVideoUrl(child);
    if (found) return found;
  }
  return "";
}

function findStatusText(value) {
  if (!value || typeof value !== "object") return "";
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findStatusText(item);
      if (found) return found;
    }
    return "";
  }
  for (const [key, child] of Object.entries(value)) {
    const keyText = String(key).toLowerCase();
    if (typeof child === "string" && (keyText === "status" || keyText.endsWith("_status"))) {
      return child.toLowerCase();
    }
    const found = findStatusText(child);
    if (found) return found;
  }
  return "";
}

function sanitizeWebTaskUrl(value) {
  if (!value || typeof value !== "string") return "";
  try {
    const parsed = new URL(value);
    parsed.searchParams.delete("agent_name");
    return parsed.toString();
  } catch (_error) {
    return "";
  }
}

function normalizeFollowUpStatusName(statusText, hasVideo) {
  if (hasVideo) return "succeeded";
  const status = String(statusText || "").toLowerCase();
  if (["success", "succeeded", "completed", "complete", "done"].includes(status)) return "running";
  if (["queued", "pending", "created"].includes(status)) return "queued";
  if (["running", "processing", "generating", "in_progress"].includes(status)) return "running";
  if (["failed", "error", "canceled", "cancelled"].includes(status)) return "failed";
  return "running";
}

function normalizeXiaoyunqueVideoResult(rawResult) {
  const run = rawResult?.run || {};
  const threadId = run.thread_id || rawResult?.thread_id || "";
  const runId = run.run_id || rawResult?.run_id || "";
  const webTaskUrl = sanitizeWebTaskUrl(rawResult?.web_thread_link || rawResult?.web_task_url || "");
  const videoUrl = findSafeUrl(rawResult?.safe_messages || rawResult?.messages || []);

  return {
    task_id: DEFAULT_TASK_ID,
    external_task_id: runId || threadId || "safe-external-task-placeholder",
    status: videoUrl ? "succeeded" : "queued",
    video_url: videoUrl,
    web_task_url: webTaskUrl,
    duration_seconds: 5,
    aspect_ratio: "9:16",
    thumbnail_url: "",
  };
}

function buildSafeVideoAdapterResult(normalizedResult) {
  const hasVideo = Boolean(normalizedResult.video_url);
  const status = hasVideo ? "succeeded" : normalizedResult.status || "queued";
  const video = hasVideo
    ? {
        type: "video_link",
        url: normalizedResult.video_url,
        duration_seconds: normalizedResult.duration_seconds,
        aspect_ratio: normalizedResult.aspect_ratio,
        mime_type: "video/mp4",
        thumbnail_url: normalizedResult.thumbnail_url || "",
        web_task_url: normalizedResult.web_task_url || "",
        status,
      }
    : null;

  return {
    schema_version: SCHEMA_VERSION,
    task_id: normalizedResult.task_id || DEFAULT_TASK_ID,
    skill_type: "video_generation",
    video_task_type: "text_to_video",
    ok: true,
    status,
    items: video ? [video] : [],
    safe_outputs: {
      videos: video ? [video] : [],
    },
    status_info: {
      status,
      safe_message: hasVideo
        ? "A safe video result link is available."
        : "The controlled video task was submitted and is waiting for completion.",
      web_task_url: normalizedResult.web_task_url || "",
    },
    warnings: [],
    errors: [],
    raw_blocked: true,
  };
}

function buildSafeVideoFailureReview(error) {
  const code = error?.message && /^[A-Z0-9_]+$/.test(error.message) ? error.message : "SAFE_VIDEO_REAL_RUN_FAILED";
  return {
    schema_version: SCHEMA_VERSION,
    task_id: DEFAULT_TASK_ID,
    skill_type: "video_generation",
    video_task_type: "text_to_video",
    ok: false,
    status: "failed",
    items: [],
    safe_outputs: { videos: [] },
    status_info: {
      status: "failed",
      safe_message: "The controlled video real-run failed with a safe error.",
    },
    warnings: [],
    errors: [
      {
        code,
        message: "Controlled video real-run failed without exposing raw details.",
      },
    ],
    failure_review: {
      summary: "The controlled single video real-run did not produce a safe completed result.",
      safe_reason: code,
      next_action: "Review credentials, subscription access, and wrapper availability in a private environment.",
      retryable: false,
      error_codes: [code],
    },
    raw_blocked: true,
  };
}

function normalizeXiaoyunqueVideoStatus(rawStatus) {
  const webTaskUrl = sanitizeWebTaskUrl(rawStatus?.web_task_url || rawStatus?.web_thread_link || "");
  const videoUrl = findSafeVideoUrl(rawStatus?.messages || rawStatus?.entries || rawStatus?.safe_messages || rawStatus);
  const statusText = findStatusText(rawStatus);
  const status = normalizeFollowUpStatusName(statusText, Boolean(videoUrl));
  const threadId = rawStatus?.thread_id || "";
  const runId = rawStatus?.run_id || "";

  return {
    schema_version: FOLLOW_UP_SCHEMA_VERSION,
    task_id: DEFAULT_TASK_ID,
    external_task_id: runId || threadId || "safe-external-task-placeholder",
    status,
    video_url: status === "failed" ? "" : videoUrl,
    web_task_url: webTaskUrl,
    duration_seconds: 5,
    aspect_ratio: "9:16",
    thumbnail_url: "",
    safe_message:
      status === "succeeded"
        ? "A safe completed video result is available."
        : status === "failed"
          ? "The existing video task status query returned a safe failed status."
          : "The existing video task is still waiting for completion.",
  };
}

function buildSafeVideoStatusFollowUp(normalizedStatus) {
  const status = normalizedStatus.status || "running";
  const hasVideo = status === "succeeded" && Boolean(normalizedStatus.video_url);
  const failed = status === "failed";
  const video = hasVideo
    ? {
        type: "video_link",
        url: normalizedStatus.video_url,
        duration_seconds: normalizedStatus.duration_seconds,
        aspect_ratio: normalizedStatus.aspect_ratio,
        mime_type: "video/mp4",
        thumbnail_url: normalizedStatus.thumbnail_url || "",
        web_task_url: normalizedStatus.web_task_url || "",
        status,
      }
    : null;
  const failureReview = failed
    ? {
        summary: "The existing video task did not produce a safe completed result during follow-up.",
        safe_reason: "SAFE_VIDEO_STATUS_FAILED",
        next_action: "Review the web task privately and decide whether a controlled retry should be planned later.",
        retryable: false,
        error_codes: ["SAFE_VIDEO_STATUS_FAILED"],
      }
    : null;

  return {
    schema_version: FOLLOW_UP_SCHEMA_VERSION,
    task_id: normalizedStatus.task_id || DEFAULT_TASK_ID,
    skill_type: "video_generation",
    video_task_type: "text_to_video",
    ok: !failed,
    status,
    items: video ? [video] : [],
    safe_outputs: {
      videos: video ? [video] : [],
    },
    status_info: {
      status,
      safe_message: normalizedStatus.safe_message || "Safe video status follow-up completed.",
      web_task_url: normalizedStatus.web_task_url || "",
    },
    warnings: [],
    errors: failed
      ? [
          {
            code: "SAFE_VIDEO_STATUS_FAILED",
            message: "Video status follow-up failed without exposing raw details.",
          },
        ]
      : [],
    failure_review: failureReview,
    raw_blocked: true,
  };
}

async function followUpXiaoyunqueVideoStatus(input) {
  const threadId = input?.thread_id || "";
  if (!threadId) throw new Error("SAFE_THREAD_ID_REQUIRED");
  const accessKey = loadXiaoyunqueAccessKey();
  const response = await postJson(
    `${OUTPUT_BASE_URL}/api/biz/v1/skill/get_thread`,
    {
      thread_id: threadId,
      run_id: input?.run_id || "",
      after_seq: Number(input?.after_seq || 0),
    },
    accessKey
  );
  const data = parseOpenApiResponse(response);
  const normalized = normalizeXiaoyunqueVideoStatus({
    ...data,
    thread_id: threadId,
    run_id: input?.run_id || "",
    web_task_url: input?.web_task_url || "",
  });
  return {
    normalized,
    safe_adapter_result: buildSafeVideoStatusFollowUp(normalized),
  };
}

async function runControlledSingleVideoRealRun(input) {
  const request = buildControlledVideoRealRunRequest(input);
  const preflightInput = buildPreflightInput(request);
  const preflight = validatePreflight(preflightInput);
  if (!preflight.ok || preflight.safe_to_execute !== true) {
    const error = new Error("VIDEO_PREFLIGHT_REJECTED");
    error.preflight = preflight;
    throw error;
  }

  const accessKey = loadXiaoyunqueAccessKey();
  const response = await postJson(`${OUTPUT_BASE_URL}/api/biz/v1/skill/submit_run`, { message: request.input.prompt }, accessKey);
  const data = parseOpenApiResponse(response);
  const normalized = normalizeXiaoyunqueVideoResult(data);
  return {
    request,
    preflight,
    normalized,
    safe_adapter_result: buildSafeVideoAdapterResult(normalized),
  };
}

module.exports = {
  loadXiaoyunqueAccessKey,
  buildControlledVideoRealRunRequest,
  runControlledSingleVideoRealRun,
  normalizeXiaoyunqueVideoResult,
  buildSafeVideoAdapterResult,
  buildSafeVideoFailureReview,
  followUpXiaoyunqueVideoStatus,
  normalizeXiaoyunqueVideoStatus,
  buildSafeVideoStatusFollowUp,
};
