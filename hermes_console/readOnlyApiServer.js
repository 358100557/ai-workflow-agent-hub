"use strict";

const fs = require("fs/promises");
const http = require("http");
const path = require("path");
const { spawn } = require("child_process");

const DEFAULT_PORT = 8799;
const SAFE_TASK_ID_RE = /^[a-zA-Z0-9_-]+$/;
const PUBLIC_ROOT = path.resolve(__dirname);
const WORKSPACE_ROOT = path.resolve(__dirname, "..");
const DATA_ROOT = path.resolve(__dirname, "data");
const RECENT_TASKS_PATH = path.resolve(DATA_ROOT, "recent_tasks.json");
const STATIC_INDEX = "index.html";
const CONFIRMABLE_TASK_IDS = Object.freeze(["mock_task_001"]);
const MAX_CONFIRM_BODY_BYTES = 4096;
const REAL_RUN_ROOT = path.resolve(WORKSPACE_ROOT, "output", "hermes_console_real_runs");
const SAFE_REAL_RUN_ROOT = path.resolve(DATA_ROOT, "real_runs");
const SINGLE_IMAGE_BRIDGE = path.resolve(__dirname, "singleImageRealRunBridge.py");
const BATCH_IMAGE_TOOL_ENV_PATH = path.resolve(WORKSPACE_ROOT, "projects", "batch_image_tool", ".env");
const REAL_RUN_TIMEOUT_MS = 10 * 60 * 1000;
const STATIC_CONTENT_TYPES = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml; charset=utf-8",
});

const BLOCKED_KEYS = Object.freeze([
  "provider",
  "provider_secret",
  "provider_name",
  "api_key",
  "token",
  "authorization",
  "credential",
  "env",
  "stdout",
  "stderr",
  "cli",
  "command",
  "raw_payload",
  "payload",
  "request",
  "response",
  "internal_path",
  "absolute_path",
  "stack",
  "raw_error",
  "provider_payload",
  "secret",
]);

function listenPort() {
  const value = Number(process.argv[2]);
  if (Number.isInteger(value) && value > 0 && value < 65536) {
    return value;
  }
  return DEFAULT_PORT;
}

function isInsideRoot(targetPath, rootPath) {
  return targetPath === rootPath || targetPath.startsWith(rootPath + path.sep);
}

function sendJson(res, statusCode, body) {
  const data = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
    "Cache-Control": "no-store",
  });
  res.end(data);
}

function sendMethodNotAllowed(res, allow = "GET") {
  res.writeHead(405, {
    "Content-Type": "application/json; charset=utf-8",
    "Allow": allow,
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify({
    error: "method_not_allowed",
    message: `Only ${allow} is allowed`,
  }));
}

function safeDecodeSegment(value) {
  try {
    return decodeURIComponent(value);
  } catch (_error) {
    return "";
  }
}

function isBlockedKey(key) {
  return BLOCKED_KEYS.includes(String(key || "").toLowerCase());
}

function isLocalRequest(req) {
  const address = req.socket && req.socket.remoteAddress ? req.socket.remoteAddress : "";
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

function hasBlockedKeyDeep(value) {
  if (Array.isArray(value)) {
    return value.some(hasBlockedKeyDeep);
  }

  if (value && typeof value === "object") {
    return Object.entries(value).some(([key, item]) => isBlockedKey(key) || hasBlockedKeyDeep(item));
  }

  return false;
}

function isUnsafeString(value) {
  const text = String(value || "").trim();
  if (/^[a-zA-Z]:[\\/]/.test(text)) return true;
  if (text.startsWith("\\\\")) return true;
  if (text.includes("../") || text.includes("..\\")) return true;
  return false;
}

function sanitizeJson(value) {
  if (Array.isArray(value)) {
    return value.map(sanitizeJson);
  }

  if (value && typeof value === "object") {
    const safe = {};
    for (const [key, item] of Object.entries(value)) {
      if (isBlockedKey(key)) continue;
      safe[key] = sanitizeJson(item);
    }
    return safe;
  }

  if (typeof value === "string" && isUnsafeString(value)) {
    return "";
  }

  return value;
}

async function readJsonFile(filePath) {
  const text = await fs.readFile(filePath, "utf8");
  return JSON.parse(text);
}

async function writeJsonFile(filePath, data) {
  await fs.writeFile(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch (_error) {
    return false;
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
      if (Buffer.byteLength(body, "utf8") > MAX_CONFIRM_BODY_BYTES) {
        reject(new Error("request_body_too_large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (_error) {
        reject(new Error("invalid_json"));
      }
    });
    req.on("error", () => reject(new Error("request_read_failed")));
  });
}

function taskFilePath(taskId) {
  const taskPath = path.resolve(DATA_ROOT, `${taskId}.json`);
  if (!taskPath.startsWith(DATA_ROOT + path.sep)) {
    return "";
  }
  return taskPath;
}

function taskRuntimeRoot(taskId) {
  const runPath = path.resolve(REAL_RUN_ROOT, taskId);
  return isInsideRoot(runPath, REAL_RUN_ROOT) ? runPath : "";
}

function safeRunDataRoot(taskId) {
  const runPath = path.resolve(SAFE_REAL_RUN_ROOT, taskId);
  return isInsideRoot(runPath, SAFE_REAL_RUN_ROOT) ? runPath : "";
}

function generatedImageUrl(taskId) {
  return `./api/tasks/${encodeURIComponent(taskId)}/generated-image.png`;
}

async function handleRecentTasks(res) {
  try {
    if (!isInsideRoot(RECENT_TASKS_PATH, DATA_ROOT)) {
      return sendJson(res, 500, {
        error: "read_failed",
        message: "Unable to read task data",
      });
    }

    const data = await readJsonFile(RECENT_TASKS_PATH);
    return sendJson(res, 200, sanitizeJson(Array.isArray(data) ? data : []));
  } catch (error) {
    if (error && error.code === "ENOENT") {
      return sendJson(res, 200, []);
    }
    return sendJson(res, 500, {
      error: "read_failed",
      message: "Unable to read task data",
    });
  }
}

async function handleTask(taskId, res) {
  if (!taskId || !SAFE_TASK_ID_RE.test(taskId)) {
    return sendJson(res, 400, {
      error: "invalid_task_id",
      message: "Invalid task id",
    });
  }

  const filePath = taskFilePath(taskId);
  if (!filePath) {
    return sendJson(res, 400, {
      error: "invalid_task_id",
      message: "Invalid task id",
    });
  }

  try {
    const data = await readJsonFile(filePath);
    return sendJson(res, 200, sanitizeJson(data));
  } catch (error) {
    if (error && error.code === "ENOENT") {
      return sendJson(res, 404, {
        error: "not_found",
        message: "Task not found",
      });
    }
    return sendJson(res, 500, {
      error: "read_failed",
      message: "Unable to read task data",
    });
  }
}

function manualGatePreflightError(task, requestBody) {
  if (!task || task.id !== "mock_task_001") return "当前任务不能确认生成";
  if (task.mode !== "image") return "当前仅支持单张图片任务";
  if (!String(task.prompt || "").trim()) return "缺少必要信息";
  if (!task.options || !String(task.options.model || "").trim()) return "缺少必要信息";
  if (!String(task.options.aspectRatio || "").trim()) return "缺少必要信息";
  if (requestBody && requestBody.scope && requestBody.scope !== "single_image") return "当前仅支持单张图片任务";

  const requestedCountValue = requestBody && requestBody.output_count !== undefined
    ? requestBody.output_count
    : requestBody && requestBody.outputCount !== undefined
      ? requestBody.outputCount
      : 1;
  const requestedCount = Number(requestedCountValue);
  if (requestedCount !== 1) return "当前仅支持单张图片任务";

  const applyPreview = task.apply_preview || task.applyPreview || {};
  const items = Array.isArray(applyPreview.items) ? applyPreview.items : [];
  if (!items.length) return "缺少必要信息";
  if (items.some((item) => item && item.type === "video")) return "当前仅支持单张图片任务";

  return "";
}

async function handleManualGateConfirm(req, res) {
  if (req.method !== "POST") {
    return sendMethodNotAllowed(res, "POST");
  }

  if (!isLocalRequest(req)) {
    return sendJson(res, 403, {
      error: "forbidden",
      message: "Local confirmation only",
    });
  }

  try {
    const body = await readJsonBody(req);
    if (!body || typeof body !== "object" || Array.isArray(body) || hasBlockedKeyDeep(body)) {
      return sendJson(res, 400, {
        error: "invalid_confirmation",
        message: "当前任务不能确认生成",
      });
    }

    const taskId = String(body.taskId || body.task_id || "");
    if (!CONFIRMABLE_TASK_IDS.includes(taskId)) {
      return sendJson(res, 400, {
        error: "invalid_task_id",
        message: "当前任务不能确认生成",
      });
    }

    const filePath = taskFilePath(taskId);
    if (!filePath || !isInsideRoot(filePath, DATA_ROOT)) {
      return sendJson(res, 400, {
        error: "invalid_task_id",
        message: "当前任务不能确认生成",
      });
    }

    const task = await readJsonFile(filePath);
    const preflightError = manualGatePreflightError(task, body);
    if (preflightError) {
      return sendJson(res, 400, {
        error: "preflight_failed",
        message: preflightError,
      });
    }

    const manualGate = {
      status: "confirmed",
      mode: "ready_to_execute",
      scope: "single_image",
      output_count: 1,
      confirmed_at: new Date().toISOString(),
      confirmed_by: "local_user",
      note: "已确认，等待执行",
    };

    task.manual_gate = manualGate;
    await writeJsonFile(filePath, task);

    return sendJson(res, 200, sanitizeJson({
      taskId,
      manual_gate: manualGate,
    }));
  } catch (_error) {
    return sendJson(res, 400, {
      error: "confirmation_failed",
      message: "当前任务不能确认生成",
    });
  }
}

function realRunRequestBodyError(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return "当前任务不能确认生成";
  if (hasBlockedKeyDeep(body)) return "当前任务不能确认生成";

  const allowedKeys = new Set(["taskId", "task_id"]);
  const keys = Object.keys(body);
  const hasOverride = keys.some((key) => !allowedKeys.has(key));
  if (hasOverride) return "当前仅支持单张图片任务";
  return "";
}

async function singleImageRealRunPreflightError(task, requestBody) {
  const bodyError = realRunRequestBodyError(requestBody);
  if (bodyError) return bodyError;
  if (!task || task.id !== "mock_task_001") return "当前任务不能确认生成";
  if (task.mode !== "image") return "当前仅支持单张图片任务";
  const taskType = String(task.taskType || task.task_type || task.type || "").trim().toLowerCase();
  if (taskType.includes("video")) return "当前仅支持单张图片任务";
  if (taskType.includes("batch")) return "当前仅支持单张图片任务";
  if (taskType && !["image", "image_generation", "single_image"].includes(taskType)) return "当前仅支持单张图片任务";
  if (task.batch === true || task.is_batch === true || task.isBatch === true) return "当前仅支持单张图片任务";
  if (task.video_path || task.videoPath) return "当前仅支持单张图片任务";
  if (Array.isArray(task.prompt) || (Array.isArray(task.prompts) && task.prompts.length > 1)) return "当前仅支持单张图片任务";
  const taskOutputCount = task.output_count || task.outputCount || task.count;
  if (taskOutputCount !== undefined && Number(taskOutputCount) !== 1) return "当前仅支持单张图片任务";

  const manualGate = task.manual_gate || task.manualGate || {};
  if (manualGate.status !== "confirmed" || manualGate.mode !== "ready_to_execute") return "请先确认生成";
  if (manualGate.scope !== "single_image") return "当前仅支持单张图片任务";
  if (Number(manualGate.output_count || manualGate.outputCount) !== 1) return "当前仅支持单张图片任务";

  if (!String(task.prompt || "").trim()) return "缺少必要信息";
  if (!task.options || Array.isArray(task.options.model) || !String(task.options.model || "").trim()) return "缺少必要信息";
  if (Array.isArray(task.options.models) && task.options.models.length > 1) return "当前仅支持单张图片任务";
  if (Array.isArray(task.options.provider) || Array.isArray(task.options.providers)) return "当前仅支持单张图片任务";
  if (Number(task.options.providerCount || 1) !== 1) return "当前仅支持单张图片任务";
  if (!String(task.options.aspectRatio || "").trim()) return "缺少必要信息";

  const applyPreview = task.apply_preview || task.applyPreview || {};
  const items = Array.isArray(applyPreview.items) ? applyPreview.items : [];
  if (!items.length) return "缺少必要信息";
  if (items.some((item) => item && item.type === "video")) return "当前仅支持单张图片任务";

  const providerConfigExists = await pathExists(BATCH_IMAGE_TOOL_ENV_PATH);
  if (!providerConfigExists) return "缺少必要信息";
  return "";
}

function createSafeSuccessResult(taskId, timestamp) {
  const imageUrl = generatedImageUrl(taskId);
  return {
    status: "succeeded",
    message: "生成完成",
    summary: "生成结果已完成，可在 Console 中查看。",
    safe_summary: "生成结果已完成，可在 Console 中查看。",
    safe_outputs: {
      images: [imageUrl],
    },
    outputs: {
      images: [imageUrl],
    },
    loadedAt: timestamp,
    cacheHit: false,
    fallbackChain: ["local_single_image_real_run_success"],
    logsAvailable: false,
    executionPlanAvailable: true,
    debugArtifactAvailable: false,
  };
}

function createSafeAdapterResult(status, message, timestamp) {
  return {
    status,
    adapter: "batch_image_tool_adapter",
    mode: "single_image_real_run",
    output_count: 1,
    message,
    success: status === "succeeded",
    loadedAt: timestamp,
  };
}

function createNoFailureReview(timestamp) {
  return {
    status: "no_failure",
    stage: "single_image_real_run",
    failure_type: "none",
    severity: "info",
    business_impact: "单张图片生成已完成，Console 仅展示安全输出。",
    summary: "生成完成，当前暂无失败信息。",
    possible_causes: [],
    next_steps: [
      "查看生成结果。",
      "后续 Phase 12-4 继续增强真实结果展示。",
    ],
    manual_actions: [
      "查看生成结果。",
    ],
    blocked_actions: [
      "不会自动 retry。",
      "不会自动 replan。",
      "不会触发批量或视频任务。",
    ],
    safe_log_status: {
      logsAvailable: false,
      executionPlanAvailable: true,
      debugArtifactAvailable: false,
    },
    loadedAt: timestamp,
  };
}

function createSafeFailureResult(timestamp) {
  return {
    status: "failed",
    message: "生成失败",
    summary: "生成失败，已写入安全复盘摘要。",
    safe_summary: "生成失败，已写入安全复盘摘要。",
    safe_outputs: {},
    outputs: {},
    loadedAt: timestamp,
    cacheHit: false,
    fallbackChain: ["local_single_image_real_run_failed"],
    logsAvailable: false,
    executionPlanAvailable: true,
    debugArtifactAvailable: false,
  };
}

function createSafeFailureReview(failureType, timestamp) {
  const normalizedType = String(failureType || "provider_unavailable").replace(/[^a-z0-9_-]/gi, "_");
  const summary = normalizedType === "empty_output"
    ? "生成完成检查未发现可展示图片，已停止后续动作。"
    : "生成失败，已写入安全复盘摘要。";
  return {
    status: "failed",
    stage: "single_image_real_run",
    failure_type: normalizedType,
    severity: "warning",
    business_impact: "当前生成结果不可用，需要人工检查 provider 配置或任务输入后再继续。",
    summary,
    possible_causes: [
      "provider 不可用或超时。",
      "输出为空或未生成可展示图片。",
      "当前任务缺少执行所需配置。",
    ],
    next_steps: [
      "检查 provider 配置机制是否可用。",
      "检查任务 prompt、模型和比例是否完整。",
      "后续阶段可补充更细的失败分类展示。",
    ],
    manual_actions: [
      "人工检查配置和任务内容。",
      "确认没有批量、视频或外部发布动作。",
    ],
    blocked_actions: [
      "不会自动 retry。",
      "不会自动 replan。",
      "不会继续生成第二张图片。",
    ],
    safe_log_status: {
      logsAvailable: false,
      executionPlanAvailable: true,
      debugArtifactAvailable: false,
    },
    loadedAt: timestamp,
  };
}

async function writeSafeRunFiles(taskId, result, adapterResult) {
  const safeRoot = safeRunDataRoot(taskId);
  if (!safeRoot) throw new Error("invalid_safe_result_root");
  await fs.mkdir(safeRoot, { recursive: true });
  await writeJsonFile(path.resolve(safeRoot, "result.json"), result);
  await writeJsonFile(path.resolve(safeRoot, "adapter_result.json"), adapterResult);
}

async function writeLatestImagePointer(taskId, imagePath) {
  const runtimeRoot = taskRuntimeRoot(taskId);
  const resolvedImagePath = path.resolve(imagePath);
  if (!runtimeRoot || !isInsideRoot(resolvedImagePath, runtimeRoot)) {
    throw new Error("invalid_generated_image_path");
  }
  await fs.mkdir(runtimeRoot, { recursive: true });
  await writeJsonFile(path.resolve(runtimeRoot, "latest.json"), {
    imagePath: resolvedImagePath,
    updatedAt: new Date().toISOString(),
  });
}

function runSingleImageBridge(inputPath) {
  return new Promise((resolve) => {
    const child = spawn("python", [SINGLE_IMAGE_BRIDGE, inputPath], {
      cwd: WORKSPACE_ROOT,
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    });
    let bridgeOutput = "";
    let didFinish = false;
    const timer = setTimeout(() => {
      if (didFinish) return;
      didFinish = true;
      try {
        child.kill();
      } catch (_error) {
        // Ignore termination errors; the caller receives a safe timeout response.
      }
      resolve({
        ok: false,
        status: "failed",
        message: "生成失败，已写入安全复盘摘要",
        failureType: "timeout",
      });
    }, REAL_RUN_TIMEOUT_MS);

    child.stdout.on("data", (chunk) => {
      bridgeOutput += chunk.toString("utf8");
      if (bridgeOutput.length > 16384) {
        bridgeOutput = bridgeOutput.slice(-16384);
      }
    });

    child.on("error", () => {
      if (didFinish) return;
      didFinish = true;
      clearTimeout(timer);
      resolve({
        ok: false,
        status: "failed",
        message: "生成失败，已写入安全复盘摘要",
        failureType: "executor_unavailable",
      });
    });

    child.on("close", () => {
      if (didFinish) return;
      didFinish = true;
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(bridgeOutput || "{}");
        resolve(parsed && typeof parsed === "object" ? parsed : {
          ok: false,
          status: "failed",
          message: "生成失败，已写入安全复盘摘要",
          failureType: "invalid_executor_response",
        });
      } catch (_error) {
        resolve({
          ok: false,
          status: "failed",
          message: "生成失败，已写入安全复盘摘要",
          failureType: "invalid_executor_response",
        });
      }
    });
  });
}

async function handleSingleImageRealRun(taskId, req, res) {
  if (req.method !== "POST") {
    return sendMethodNotAllowed(res, "POST");
  }
  if (!isLocalRequest(req)) {
    return sendJson(res, 403, {
      ok: false,
      taskId,
      status: "failed",
      message: "Local real-run only",
    });
  }
  if (!CONFIRMABLE_TASK_IDS.includes(taskId)) {
    return sendJson(res, 400, {
      ok: false,
      taskId,
      status: "failed",
      message: "当前任务不能确认生成",
    });
  }

  const filePath = taskFilePath(taskId);
  if (!filePath || !isInsideRoot(filePath, DATA_ROOT)) {
    return sendJson(res, 400, {
      ok: false,
      taskId,
      status: "failed",
      message: "当前任务不能确认生成",
    });
  }

  try {
    const body = await readJsonBody(req);
    const requestedTaskId = String(body.taskId || body.task_id || taskId);
    if (requestedTaskId !== taskId) {
      return sendJson(res, 400, {
        ok: false,
        taskId,
        status: "failed",
        message: "当前任务不能确认生成",
      });
    }

    const task = await readJsonFile(filePath);
    const preflightError = await singleImageRealRunPreflightError(task, body);
    if (preflightError) {
      return sendJson(res, 400, {
        ok: false,
        taskId,
        status: "failed",
        message: preflightError,
      });
    }

    const timestamp = new Date().toISOString();
    const runId = timestamp.replace(/[-:.TZ]/g, "").slice(0, 14);
    const runtimeRoot = taskRuntimeRoot(taskId);
    const runRoot = path.resolve(runtimeRoot, `run_${runId}`);
    if (!runtimeRoot || !isInsideRoot(runRoot, runtimeRoot)) {
      return sendJson(res, 500, {
        ok: false,
        taskId,
        status: "failed",
        message: "生成失败，已写入安全复盘摘要",
      });
    }
    await fs.mkdir(runRoot, { recursive: true });

    const inputPath = path.resolve(runRoot, "single_image_input.json");
    await writeJsonFile(inputPath, {
      taskId,
      prompt: String(task.prompt || "").trim(),
      modelLabel: String(task.options.model || "").trim(),
      ratio: String(task.options.aspectRatio || "").trim(),
      provider: "apimart",
      outputDir: path.resolve(runRoot, "generated"),
      taskDir: runRoot,
    });

    const bridgeResult = await runSingleImageBridge(inputPath);
    const finishedAt = new Date().toISOString();
    if (bridgeResult && bridgeResult.ok === true && bridgeResult.imagePath) {
      await writeLatestImagePointer(taskId, bridgeResult.imagePath);
      const safeResult = createSafeSuccessResult(taskId, finishedAt);
      const safeAdapterResult = createSafeAdapterResult("succeeded", "生成完成", finishedAt);
      await writeSafeRunFiles(taskId, safeResult, safeAdapterResult);
      task.status = "succeeded";
      task.message = "生成完成";
      task.updatedAt = finishedAt;
      task.result = safeResult;
      task.execution = {
        status: "succeeded",
        progress: 100,
        message: "生成完成",
      };
      task.failure_review = createNoFailureReview(finishedAt);
      await writeJsonFile(filePath, task);
      return sendJson(res, 200, {
        ok: true,
        taskId,
        status: "succeeded",
        message: "生成完成",
        resultAvailable: true,
      });
    }

    const failureType = bridgeResult && bridgeResult.failureType ? bridgeResult.failureType : "provider_unavailable";
    const safeResult = createSafeFailureResult(finishedAt);
    const safeAdapterResult = createSafeAdapterResult("failed", "生成失败，已写入安全复盘摘要", finishedAt);
    await writeSafeRunFiles(taskId, safeResult, safeAdapterResult);
    task.status = "failed";
    task.message = "生成失败";
    task.updatedAt = finishedAt;
    task.result = safeResult;
    task.execution = {
      status: "failed",
      progress: 0,
      message: "生成失败",
    };
    task.failure_review = createSafeFailureReview(failureType, finishedAt);
    await writeJsonFile(filePath, task);
    return sendJson(res, 500, {
      ok: false,
      taskId,
      status: "failed",
      message: "生成失败，已写入安全复盘摘要",
    });
  } catch (_error) {
    return sendJson(res, 500, {
      ok: false,
      taskId,
      status: "failed",
      message: "生成失败，已写入安全复盘摘要",
    });
  }
}

async function handleGeneratedImage(taskId, req, res) {
  if (req.method !== "GET") {
    return sendMethodNotAllowed(res);
  }
  if (!CONFIRMABLE_TASK_IDS.includes(taskId)) {
    return sendJson(res, 404, {
      error: "not_found",
      message: "File not found",
    });
  }
  const runtimeRoot = taskRuntimeRoot(taskId);
  if (!runtimeRoot) {
    return sendJson(res, 404, {
      error: "not_found",
      message: "File not found",
    });
  }
  try {
    const latest = await readJsonFile(path.resolve(runtimeRoot, "latest.json"));
    const imagePath = path.resolve(String(latest.imagePath || ""));
    if (!isInsideRoot(imagePath, runtimeRoot) || path.extname(imagePath).toLowerCase() !== ".png") {
      throw new Error("invalid_generated_image");
    }
    const data = await fs.readFile(imagePath);
    res.writeHead(200, {
      "Content-Type": "image/png",
      "Content-Length": data.length,
      "Cache-Control": "no-store",
    });
    return res.end(data);
  } catch (_error) {
    return sendJson(res, 404, {
      error: "not_found",
      message: "File not found",
    });
  }
}

async function handleApi(req, res, pathname) {
  if (pathname === "/api/manual-gate/confirm") {
    return handleManualGateConfirm(req, res);
  }

  const realRunMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/real-run-single-image$/);
  if (realRunMatch) {
    return handleSingleImageRealRun(safeDecodeSegment(realRunMatch[1]), req, res);
  }

  const imageMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/generated-image\.png$/);
  if (imageMatch) {
    return handleGeneratedImage(safeDecodeSegment(imageMatch[1]), req, res);
  }

  if (req.method !== "GET") {
    return sendMethodNotAllowed(res);
  }

  if (pathname === "/api/tasks/recent") {
    return handleRecentTasks(res);
  }

  if (pathname.startsWith("/api/tasks/")) {
    const encodedTaskId = pathname.slice("/api/tasks/".length);
    if (!encodedTaskId || encodedTaskId.includes("/")) {
      return sendJson(res, 400, {
        error: "invalid_task_id",
        message: "Invalid task id",
      });
    }
    return handleTask(safeDecodeSegment(encodedTaskId), res);
  }

  return sendJson(res, 404, {
    error: "not_found",
    message: "API route not found",
  });
}

async function handleStatic(req, res, pathname) {
  if (req.method !== "GET") {
    return sendMethodNotAllowed(res);
  }

  const normalizedPathname = pathname === "/" ? `/${STATIC_INDEX}` : pathname;
  const decodedPathname = safeDecodeSegment(normalizedPathname);
  if (!decodedPathname || decodedPathname.includes("\\")) {
    return sendJson(res, 404, {
      error: "not_found",
      message: "File not found",
    });
  }

  const filePath = path.resolve(PUBLIC_ROOT, `.${decodedPathname}`);
  const fileName = path.basename(filePath);
  const extension = path.extname(filePath).toLowerCase();

  if (!isInsideRoot(filePath, PUBLIC_ROOT) || fileName === "readOnlyApiServer.js") {
    return sendJson(res, 404, {
      error: "not_found",
      message: "File not found",
    });
  }

  if (!Object.prototype.hasOwnProperty.call(STATIC_CONTENT_TYPES, extension)) {
    return sendJson(res, 404, {
      error: "not_found",
      message: "File not found",
    });
  }

  try {
    const data = await fs.readFile(filePath);
    res.writeHead(200, {
      "Content-Type": STATIC_CONTENT_TYPES[extension],
      "Content-Length": data.length,
      "Cache-Control": "no-store",
    });
    return res.end(data);
  } catch (error) {
    return sendJson(res, 404, {
      error: "not_found",
      message: "File not found",
    });
  }
}

const server = http.createServer((req, res) => {
  const target = new URL(req.url || "/", "http://127.0.0.1");
  const pathname = target.pathname;

  if (pathname.startsWith("/api/")) {
    handleApi(req, res, pathname);
    return;
  }

  handleStatic(req, res, pathname);
});

server.listen(listenPort(), "127.0.0.1", () => {
  const address = server.address();
  const port = address && typeof address === "object" ? address.port : DEFAULT_PORT;
  console.log(`Hermes Console read-only server listening at http://127.0.0.1:${port}`);
});
