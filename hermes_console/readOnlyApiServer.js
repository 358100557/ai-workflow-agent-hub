"use strict";

const fs = require("fs/promises");
const http = require("http");
const path = require("path");

const DEFAULT_PORT = 8799;
const SAFE_TASK_ID_RE = /^[a-zA-Z0-9_-]+$/;
const PUBLIC_ROOT = path.resolve(__dirname);
const DATA_ROOT = path.resolve(__dirname, "data");
const RECENT_TASKS_PATH = path.resolve(DATA_ROOT, "recent_tasks.json");
const STATIC_INDEX = "index.html";
const CONFIRMABLE_TASK_IDS = Object.freeze(["mock_task_001"]);
const MAX_CONFIRM_BODY_BYTES = 4096;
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

async function handleApi(req, res, pathname) {
  if (pathname === "/api/manual-gate/confirm") {
    return handleManualGateConfirm(req, res);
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
