(() => {
  "use strict";

  const DATA_SOURCE_MODE = "api_readonly";
  const DATA_BASE_URL = "./data";
  const API_BASE_URL = "./api";
  const DEFAULT_TASK_ID = "mock_task_001";
  const TASK_FILE_PATTERN = "{taskId}.json";
  const RECENT_TASKS_FILE = "recent_tasks.json";
  const DEFAULT_TIMEOUT_MS = 5000;
  const RECENT_TASKS_CACHE_TTL_MS = 5000;
  const DRAFT_CACHE_TTL_MS = 8000;
  const FINAL_CACHE_TTL_MS = 30000;
  const memoryCache = new Map();

  const UI_TASK_STATUSES = Object.freeze([
    "draft",
    "parsing",
    "preview_ready",
    "waiting_approval",
    "running",
    "succeeded",
    "failed",
    "canceled",
  ]);

  const READ_ONLY_ROUTES = Object.freeze([
    "GET /api/tasks",
    "GET /api/workflows",
    "GET /api/tasks/:taskId",
    "GET /api/candidate-apply-previews?task_id=:taskId",
    "GET /api/tasks/:taskId/file?name=result.json",
  ]);

  const DEFAULT_OPTIONS = Object.freeze({
    model: "GPT Image 2.0",
    aspectRatio: "9:16",
    style: "\u5e7f\u544a\u7d20\u6750",
  });

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function warn(reason, details) {
    console.warn("[HermesWorkflowDataAdapter]", reason, details || "");
  }

  function fallbackToMock(reason) {
    warn(`fallback to mock: ${reason}`);
    return normalizeToWorkflowViewModel(mockSource.loadTaskWorkflow(DEFAULT_TASK_ID), {
      dataSource: "mock",
      isFallback: true,
      fallbackChain: ["mock_success"],
      loadedAt: nowIso(),
      cacheHit: false,
    });
  }

  function buildTaskUrl(taskId) {
    const safeTaskId = encodeURIComponent(taskId || DEFAULT_TASK_ID);
    return `${DATA_BASE_URL}/${TASK_FILE_PATTERN.replace("{taskId}", safeTaskId)}`;
  }

  function buildRecentTasksUrl() {
    return `${DATA_BASE_URL}/${RECENT_TASKS_FILE}`;
  }

  function buildApiTaskUrl(taskId) {
    return `${API_BASE_URL}/tasks/${encodeURIComponent(taskId || DEFAULT_TASK_ID)}`;
  }

  function buildApiRecentTasksUrl() {
    return `${API_BASE_URL}/tasks/recent`;
  }

  function safeErrorName(error) {
    const name = error && error.name ? String(error.name) : "UnknownError";
    return /^[a-zA-Z0-9_-]+$/.test(name) ? name : "UnknownError";
  }

  function safeErrorMessage(error) {
    if (!error) return "GET request failed";
    if (error.name === "AbortError") return "GET request timed out";
    if (error.name === "TypeError") return "Network request failed";

    const message = String(error.message || "");
    if (message.startsWith("GET failed with status ")) return message;
    if (message === "GET JSON parse failed") return message;
    return "GET request failed";
  }

  function createSafeErrorSummary(error, meta = {}) {
    const summary = {
      errorName: safeErrorName(error),
      errorMessage: safeErrorMessage(error),
    };

    if (meta.source) summary.source = String(meta.source);
    if (meta.fallbackTo) summary.fallbackTo = String(meta.fallbackTo);
    return summary;
  }

  function withCacheHit(value, cacheHit) {
    const copy = clone(value);
    if (Array.isArray(copy)) {
      return copy.map((item) => isObject(item) ? Object.assign({}, item, { cacheHit }) : item);
    }
    if (isObject(copy)) {
      return Object.assign({}, copy, { cacheHit });
    }
    return copy;
  }

  function getCacheTtlForStatus(status) {
    const normalizedStatus = String(status || "").toLowerCase();
    if (normalizedStatus === "succeeded" || normalizedStatus === "done" || normalizedStatus === "failed" || normalizedStatus === "canceled") {
      return FINAL_CACHE_TTL_MS;
    }
    if (normalizedStatus === "draft" || normalizedStatus === "waiting_approval" || normalizedStatus === "preview_ready") {
      return DRAFT_CACHE_TTL_MS;
    }
    return 0;
  }

  function getCachedValue(cacheKey) {
    const entry = memoryCache.get(cacheKey);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      memoryCache.delete(cacheKey);
      return null;
    }
    return withCacheHit(entry.value, true);
  }

  function setCachedValue(cacheKey, value, ttlMs) {
    if (!ttlMs || ttlMs <= 0) return;
    memoryCache.set(cacheKey, {
      expiresAt: Date.now() + ttlMs,
      value: withCacheHit(value, false),
    });
  }

  async function fetchJsonReadOnly(url, options = {}) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
    let timeoutId = null;
    let didAbort = false;

    try {
      if (controller) {
        timeoutId = setTimeout(() => {
          if (didAbort) return;
          didAbort = true;
          try {
            controller.abort();
          } catch (_abortError) {
            // Ignore duplicate or unsupported abort attempts.
          }
        }, timeoutMs);
      }

      const response = await fetch(url, {
        method: "GET",
        cache: "no-store",
        signal: controller ? controller.signal : undefined,
      });

      if (!response.ok) {
        throw new Error(`GET failed with status ${response.status}`);
      }

      try {
        return await response.json();
      } catch (jsonError) {
        throw new Error("GET JSON parse failed");
      }
    } catch (error) {
      throw error;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  function coerceArray(value) {
    if (!value) return [];
    return Array.isArray(value) ? value : [value];
  }

  function firstText(...values) {
    for (const value of values) {
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    return "";
  }

  function isObject(value) {
    return value && typeof value === "object" && !Array.isArray(value);
  }

  function svgImage({ title, subtitle, palette, variant }) {
    const [sky, glow, accent, dark] = palette;
    const carY = 74 + variant * 9;
    const sunX = 258 - variant * 18;
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
        <defs>
          <linearGradient id="sky" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="${sky}"/>
            <stop offset="0.62" stop-color="${glow}"/>
            <stop offset="1" stop-color="${dark}"/>
          </linearGradient>
          <filter id="blur"><feGaussianBlur stdDeviation="8"/></filter>
        </defs>
        <rect width="960" height="540" fill="url(#sky)"/>
        <circle cx="${sunX}" cy="118" r="72" fill="${accent}" opacity="0.42" filter="url(#blur)"/>
        <path d="M0 395 L70 310 L128 352 L184 260 L248 330 L312 212 L380 342 L452 260 L526 370 L604 228 L672 350 L742 278 L814 382 L900 300 L960 360 L960 540 L0 540 Z" fill="#101827" opacity="0.88"/>
        <path d="M0 424 L92 356 L176 386 L256 318 L330 388 L430 328 L540 408 L646 330 L742 414 L838 348 L960 408 L960 540 L0 540 Z" fill="#1e293b" opacity="0.9"/>
        <g opacity="0.8">
          <path d="M108 398 H206 M248 370 H352 M418 392 H508 M596 360 H706 M760 398 H884" stroke="${accent}" stroke-width="5" stroke-linecap="round"/>
          <path d="M68 462 H914" stroke="#93c5fd" stroke-width="2" opacity="0.35"/>
          <path d="M136 438 H830" stroke="#f8fafc" stroke-width="1" opacity="0.28"/>
        </g>
        <g transform="translate(${230 + variant * 110} ${carY})">
          <path d="M0 34 C28 10 86 8 122 30 L154 50 C116 61 42 64 0 48 Z" fill="#e0f2fe" opacity="0.92"/>
          <path d="M34 31 C52 17 85 17 104 31 Z" fill="#0f172a" opacity="0.75"/>
          <circle cx="42" cy="52" r="6" fill="${accent}"/>
          <circle cx="120" cy="52" r="6" fill="${accent}"/>
        </g>
        <g font-family="Arial, Microsoft YaHei, sans-serif" fill="#f8fafc">
          <text x="48" y="70" font-size="32" font-weight="800">${title}</text>
          <text x="50" y="104" font-size="18" opacity="0.78">${subtitle}</text>
        </g>
      </svg>
    `;
    return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
  }

  function createMockPreviewItems(revision = 1) {
    const palettes = [
      ["#122B5B", "#2563eb", "#f97316", "#020617"],
      ["#243B63", "#7c3aed", "#38bdf8", "#111827"],
      ["#164E63", "#0891b2", "#facc15", "#0f172a"],
      ["#312E81", "#2563eb", "#fb7185", "#111827"],
    ];
    const descriptions = [
      "\u4e3b\u89c6\u89c9\u5e7f\u544a\u6784\u56fe",
      "\u6237\u5916\u573a\u666f\u5546\u4e1a\u6d77\u62a5\u98ce",
      "\u4f4e\u673a\u4f4d\u4e3b\u4f53\u7279\u5199",
      "\u7ad6\u7248\u79fb\u52a8\u7aef\u6d77\u62a5",
    ];
    return palettes.map((palette, index) => {
      const id = `preview-r${revision}-${index + 1}`;
      return {
        id,
        candidate_id: `candidate-r${revision}-${index + 1}`,
        title: `Creative Ad Preview ${index + 1}`,
        description: descriptions[index],
        actions: [
          "\u89e3\u6790\u5e7f\u544a\u56fe\u610f\u56fe\u4e0e\u753b\u5e45\u6bd4\u4f8b",
          "\u9501\u5b9a\u539f\u521b\u5e7f\u544a\u4e3b\u4f53",
          "\u6839\u636e\u5f53\u524d prompt \u89c4\u5212\u573a\u666f\u6784\u56fe",
          "\u751f\u6210\u6267\u884c\u9884\u89c8\u4f9b\u4eba\u5de5\u786e\u8ba4",
        ],
        dry_run_compatible: true,
        url: svgImage({
          title: `Creative Ad Preview ${index + 1}`,
          subtitle: `candidate_id: candidate-r${revision}-${index + 1}`,
          palette,
          variant: index,
        }),
      };
    });
  }

  function createMockResultItem(item) {
    return {
      id: `result-${item ? item.id : "mock"}`,
      title: "\u539f\u521b\u5e7f\u544a\u7d20\u6750 - \u5b89\u5168\u6f14\u793a\u7ed3\u679c",
      url: svgImage({
        title: "Creative Ad Demo Result",
        subtitle: item ? `${item.candidate_id} - succeeded` : "mock result - succeeded",
        palette: ["#0f172a", "#2563eb", "#f97316", "#020617"],
        variant: 1,
      }),
    };
  }

  function hasApplyPreviewSignal(context = {}) {
    const preview = context.preview || context.apply_preview || context.applyPreview;
    const previewStatus = firstText(
      context.previewStatus,
      preview && preview.status,
      context.apply_preview_status,
      context.applyPreviewStatus,
    ).toLowerCase();
    return Boolean(
      context.hasApplyPreview ||
      context.requires_manual_confirm ||
      context.requiresManualConfirm ||
      previewStatus === "preview_created" ||
      previewStatus === "ready" ||
      previewStatus === "waiting_approval" ||
      coerceArray(context.candidate_apply_previews).length ||
      coerceArray(context.candidateApplyPreviews).length
    );
  }

  function normalizeTaskStatus(raw, context = {}) {
    const rawStatus = firstText(
      typeof raw === "string" ? raw : "",
      raw && raw.status,
      raw && raw.phase,
      raw && raw.task_status,
      raw && raw.taskStatus,
      raw && raw.execution_status,
      raw && raw.executionStatus,
      raw && raw.result_status,
      raw && raw.resultStatus,
    ).toLowerCase();

    const previewSignal = hasApplyPreviewSignal(context) || hasApplyPreviewSignal(raw || {});
    const executionStatus = firstText(
      context.executionStatus,
      raw && raw.execution && raw.execution.status,
      raw && raw.execution_status,
      raw && raw.executionStatus,
    ).toLowerCase();

    if (!rawStatus) {
      return previewSignal ? "waiting_approval" : "draft";
    }

    if (UI_TASK_STATUSES.includes(rawStatus)) return rawStatus;
    if (rawStatus === "created") return "draft";
    if (rawStatus === "planned") return previewSignal ? "preview_ready" : "parsing";
    if (rawStatus === "preview_created") return "waiting_approval";
    if (rawStatus === "waiting_review") return "waiting_approval";
    if (rawStatus === "queued" || rawStatus === "pending" || rawStatus === "processing" || rawStatus === "running" || rawStatus === "executing") return "running";
    if (rawStatus === "done" || rawStatus === "success" || rawStatus === "succeeded" || rawStatus === "all_success" || rawStatus === "partial_success") return "succeeded";
    if (rawStatus === "failed" || rawStatus === "error" || rawStatus === "timeout") return "failed";
    if (rawStatus === "cancelled" || rawStatus === "canceled") return "canceled";
    if (rawStatus === "approved") {
      return executionStatus === "running" || executionStatus === "executing"
        ? "running"
        : "waiting_approval";
    }
    if (rawStatus === "partial") {
      return previewSignal ? "waiting_approval" : "parsing";
    }

    const fallbackStatus = previewSignal ? "waiting_approval" : "draft";
    warn("unknown task status fallback", { rawStatus, fallbackStatus });
    return fallbackStatus;
  }

  function extractPreviewList(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    if (Array.isArray(raw.items)) return raw.items;
    if (Array.isArray(raw.previews)) return raw.previews;
    if (Array.isArray(raw.candidate_apply_previews)) return raw.candidate_apply_previews;
    if (Array.isArray(raw.candidateApplyPreviews)) return raw.candidateApplyPreviews;
    if (raw.preview_id || raw.candidate_id || raw.id) return [raw];
    return [];
  }

  function extractImagePath(item) {
    if (!item) return "";
    const direct = firstText(
      item.url,
      item.imageUrl,
      item.image_url,
      item.image,
      item.image_path,
      item.preview_image,
      item.thumbnail,
      item.thumbnailUrl,
      item.thumbnail_url,
      item.previewUrl,
      item.preview_url,
      item.artifactUrl,
      item.artifact_url,
    );
    if (direct) return direct;

    const outputCandidates = [
      ...coerceArray(item.expected_outputs),
      ...coerceArray(item.expectedOutputs),
      ...coerceArray(item.outputs),
    ];
    for (const candidate of outputCandidates) {
      if (typeof candidate === "string") return candidate;
      if (isObject(candidate)) {
        const nested = firstText(
          candidate.url,
          candidate.imageUrl,
          candidate.image_url,
          candidate.thumbnailUrl,
          candidate.thumbnail_url,
          candidate.path,
          candidate.output_path,
          candidate.outputPath,
        );
        if (nested) return nested;
      }
    }
    return "";
  }

  function normalizePreviewItem(item, index, fallbackItem, context = {}) {
    const actions = coerceArray(item.actions || item.planned_changes || item.plannedChanges)
      .map((action) => typeof action === "string" ? action : JSON.stringify(action));
    const rawImagePath = extractImagePath(item);
    const imagePath = isSafeDisplayAsset(rawImagePath) ? rawImagePath : "";
    const missingImage = !imagePath;
    if (missingImage) {
      warn("apply preview item missing image path; using mock thumbnail", {
        preview_id: item.preview_id || item.previewId || item.id,
        candidate_id: item.candidate_id || item.candidateId,
      });
    }
    const taskOutputs = normalizeTaskOutputs(item, {
      loadedAt: firstText(item.loadedAt, item.loaded_at, context.loadedAt),
      cacheHit: Boolean(context.cacheHit || item.cacheHit || item.cache_hit),
      isFallback: Boolean(context.isFallback || item.isFallback || item.is_fallback || missingImage),
      fallbackChain: coerceArray(context.fallbackChain).length
        ? coerceArray(context.fallbackChain)
        : coerceArray(item.fallbackChain || item.fallback_chain),
      errorSummary: item.errorSummary || item.error_summary || context.errorSummary,
    });
    return {
      id: firstText(item.id, item.preview_id, item.previewId, fallbackItem.id, `preview-${index + 1}`),
      candidate_id: firstText(item.candidate_id, item.candidateId, fallbackItem.candidate_id, `candidate-${index + 1}`),
      title: firstText(item.title, item.summary, fallbackItem.title, `Apply Preview ${index + 1}`),
      description: firstText(item.description, item.summary, item.action_type, item.actionType, fallbackItem.description),
      actions: actions.length ? actions : clone(fallbackItem.actions),
      dry_run_compatible: item.dry_run_compatible !== undefined
        ? Boolean(item.dry_run_compatible)
        : item.execution_allowed === undefined || item.execution_allowed === false,
      url: imagePath || fallbackItem.url,
      source: missingImage ? "mock-thumbnail-fallback" : "normalized",
      safeSummary: taskOutputs.summary,
      safeOutputs: taskOutputs.safeOutputs,
      outputStatus: taskOutputs.status,
      loadedAt: taskOutputs.loadedAt,
      cacheHit: taskOutputs.cacheHit,
      isFallback: taskOutputs.isFallback,
      fallbackChain: taskOutputs.fallbackChain,
      errorSummary: taskOutputs.errorSummary,
    };
  }

  function normalizeApplyPreview(raw, context = {}) {
    const fallbackItems = createMockPreviewItems(1);
    const previewList = extractPreviewList(raw);
    const rawStatus = firstText(raw && raw.status, raw && raw.preview_status, raw && raw.previewStatus).toLowerCase();

    if (!raw) {
      warn("apply preview missing; returning empty preview");
      return {
        status: "empty",
        selectedPreviewId: undefined,
        items: [],
        errorMessage: "",
        requiresManualConfirm: false,
      };
    }

    if (!previewList.length && rawStatus !== "failed") {
      warn("apply preview contains no displayable items; using mock preview items");
      return {
        status: "ready",
        selectedPreviewId: fallbackItems[0].id,
        items: fallbackItems,
        errorMessage: "",
        requiresManualConfirm: true,
      };
    }

    if (rawStatus === "failed") {
      return {
        status: "failed",
        selectedPreviewId: undefined,
        items: [],
        errorMessage: firstText(raw.errorMessage, raw.error_message, raw.message, "\u6267\u884c\u9884\u89c8\u751f\u6210\u5931\u8d25"),
        requiresManualConfirm: Boolean(raw.requires_manual_confirm || raw.requiresManualConfirm),
      };
    }

    const items = previewList.map((item, index) => normalizePreviewItem(item, index, fallbackItems[index % fallbackItems.length], context));
    const selectedPreviewId = firstText(
      raw && raw.selectedPreviewId,
      raw && raw.selected_preview_id,
      items[0] && items[0].id,
    );
    return {
      status: items.length ? "ready" : "empty",
      selectedPreviewId,
      items,
      errorMessage: "",
      requiresManualConfirm: raw && (raw.requires_manual_confirm === true || raw.requiresManualConfirm === true),
    };
  }

  function isSafeDisplayAsset(value) {
    if (typeof value !== "string" || !value.trim()) return false;
    const trimmed = value.trim();
    if (/^[a-zA-Z]:[\\/]/.test(trimmed)) return false;
    if (trimmed.startsWith("\\\\")) return false;
    if (trimmed.includes("..")) return false;
    return /^data:image\//.test(trimmed)
      || /^https?:\/\//.test(trimmed)
      || /^safe:\/\//.test(trimmed)
      || /^placeholder:\/\//.test(trimmed)
      || /^[./\w-].*\.(png|jpe?g|webp|gif|mp4)$/i.test(trimmed);
  }

  const ALLOWED_OUTPUT_KEYS = Object.freeze([
    "images",
    "image",
    "image_path",
    "image_url",
    "preview_image",
    "thumbnail",
    "video_path",
    "video_url",
    "videos",
    "files",
    "artifacts",
    "assets",
  ]);

  const BLOCKED_RESULT_KEYS = Object.freeze([
    "provider",
    "provider_name",
    "model",
    "api_key",
    "token",
    "authorization",
    "cli",
    "command",
    "stdout",
    "stderr",
    "raw_payload",
    "payload",
    "request",
    "response",
    "internal_path",
    "absolute_path",
    "secret",
    "credential",
    "env",
  ]);

  function isBlockedResultKey(key) {
    return BLOCKED_RESULT_KEYS.includes(String(key || "").toLowerCase());
  }

  const BLOCKED_FAILURE_REVIEW_KEYS = Object.freeze(BLOCKED_RESULT_KEYS.concat([
    "stack",
    "error_stack",
    "raw_error",
    "rawerror",
    "raw_response",
    "rawresponse",
    "provider_payload",
    "providerpayload",
    "authorization",
  ]));

  function isBlockedFailureReviewKey(key) {
    return BLOCKED_FAILURE_REVIEW_KEYS.includes(String(key || "").toLowerCase());
  }

  function safeFailureField(raw, ...keys) {
    if (!isObject(raw)) return undefined;
    for (const key of keys) {
      if (isBlockedFailureReviewKey(key)) continue;
      if (raw[key] !== undefined) return raw[key];
    }
    return undefined;
  }

  function sanitizeDisplayValue(value) {
    if (typeof value === "string") {
      return isSafeDisplayAsset(value) ? value : "";
    }

    if (Array.isArray(value)) {
      return value
        .map(sanitizeDisplayValue)
        .filter((item) => {
          if (!item) return false;
          if (Array.isArray(item)) return item.length > 0;
          if (isObject(item)) return Object.keys(item).length > 0;
          return true;
        });
    }

    if (isObject(value)) {
      const safe = {};
      for (const key of Object.keys(value)) {
        const lowerKey = key.toLowerCase();
        if (isBlockedResultKey(key)) continue;
        if (ALLOWED_OUTPUT_KEYS.includes(lowerKey) || ["url", "path", "name", "title", "type"].includes(lowerKey)) {
          const safeValue = sanitizeDisplayValue(value[key]);
          if (safeValue && (!Array.isArray(safeValue) || safeValue.length)) {
            safe[key] = safeValue;
          }
        }
      }
      return safe;
    }

    return "";
  }

  function sanitizeOutputs(outputs) {
    if (!outputs) return {};

    if (typeof outputs === "string" || Array.isArray(outputs)) {
      const files = sanitizeDisplayValue(outputs);
      return files && (!Array.isArray(files) || files.length) ? { files } : {};
    }

    if (!isObject(outputs)) return {};

    const safe = {};
    for (const key of Object.keys(outputs)) {
      const lowerKey = key.toLowerCase();
      if (isBlockedResultKey(key)) continue;
      if (!ALLOWED_OUTPUT_KEYS.includes(lowerKey)) continue;

      const safeValue = sanitizeDisplayValue(outputs[key]);
      if (safeValue && (!Array.isArray(safeValue) || safeValue.length)) {
        safe[key] = safeValue;
      }
    }
    return safe;
  }

  function collectOutputAssets(value, assets = []) {
    if (typeof value === "string") {
      if (isSafeDisplayAsset(value)) assets.push(value);
      return assets;
    }

    if (Array.isArray(value)) {
      for (const item of value) collectOutputAssets(item, assets);
      return assets;
    }

    if (isObject(value)) {
      for (const key of Object.keys(value)) {
        if (!isBlockedResultKey(key)) collectOutputAssets(value[key], assets);
      }
    }

    return assets;
  }

  function safeBatchDisplayText(value, limit = 140) {
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return "";
    const text = String(value).replace(/\s+/g, " ").trim();
    if (!text) return "";
    if (/^[a-zA-Z]:[\\/]/.test(text)) return "";
    if (text.startsWith("\\\\")) return "";
    if (text.includes("..")) return "";
    if (/(api[_-]?key|authorization|credential|secret|token|stdout|stderr|raw[_ -]?payload|process\.env|internal[_ -]?path|absolute[_ -]?path|command|cli)/i.test(text)) return "";
    return text.length > limit ? `${text.slice(0, limit - 3)}...` : text;
  }

  function toSafeNumber(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : fallback;
  }

  function firstArray(...values) {
    return values.find((value) => Array.isArray(value)) || [];
  }

  function safeStringArray(value) {
    return Array.isArray(value)
      ? value.map((item) => safeBatchDisplayText(item, 96)).filter(Boolean)
      : [];
  }

  function blockedBatchDebugKey(key) {
    return /^(api[_-]?key|authorization|credential|secret|token|stdout|stderr|raw[_-]?payload|provider_response|request_body|headers|command|cli)$/i.test(String(key || ""));
  }

  function sanitizeBatchDebugValue(value, depth = 0) {
    if (depth > 6) return "[trimmed]";
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      return safeBatchDisplayText(value, 320);
    }
    if (Array.isArray(value)) {
      return value.slice(0, 40).map((item) => sanitizeBatchDebugValue(item, depth + 1));
    }
    if (isObject(value)) {
      const safe = {};
      for (const [key, child] of Object.entries(value)) {
        if (blockedBatchDebugKey(key)) continue;
        const safeChild = sanitizeBatchDebugValue(child, depth + 1);
        if (safeChild !== "" && safeChild !== undefined) safe[key] = safeChild;
      }
      return safe;
    }
    return undefined;
  }

  function batchErrorSummary(item) {
    const error = isObject(item && item.error) ? item.error : isObject(item && item.last_error) ? item.last_error : {};
    const review = isObject(item && item.failure_review) ? item.failure_review : {};
    const message = safeBatchDisplayText(
      error.message ||
      error.safe_message ||
      review.safe_reason ||
      review.summary ||
      item && item.failure_reason ||
      "",
      120
    );
    const rawStatus = safeBatchDisplayText(error.raw_status || error.rawStatus || error.status || review.safe_reason || item && item.status || "", 80);
    const retryDecision = safeBatchDisplayText(error.retry_decision || item && item.retry_decision || "", 80);
    return {
      message: message || rawStatus || "error",
      rawStatus,
      retryDecision,
    };
  }

  function countBatchItemsByStatus(items) {
    const counts = {
      total: items.length,
      success: 0,
      failed: 0,
      running: 0,
    };
    for (const item of items) {
      const status = String(item && (item.item_status || item.status) || "").toLowerCase();
      if (["success", "succeeded", "completed", "done"].includes(status)) counts.success += 1;
      else if (["failed", "error", "timeout", "cancelled", "canceled"].includes(status)) counts.failed += 1;
      else if (["running", "processing", "queued", "pending"].includes(status)) counts.running += 1;
    }
    return counts;
  }

  function itemOutputCount(item) {
    const explicit = Number(item && (item.output_count !== undefined ? item.output_count : item.outputCount));
    if (Number.isFinite(explicit) && explicit >= 0) return explicit;
    const images = firstArray(item && item.safe_outputs && item.safe_outputs.images, item && item.safeOutputs && item.safeOutputs.images);
    const assets = firstArray(item && item.output_assets, item && item.safe_outputs && item.safe_outputs.assets, item && item.safeOutputs && item.safeOutputs.assets);
    return Math.max(images.length, assets.length);
  }

  function normalizeBatchItem(item, index, buckets = {}) {
    const itemId = safeBatchDisplayText(
      typeof item === "string" || typeof item === "number"
        ? item
        : item && (item.item_id || item.itemId || item.id),
      80
    ) || `item_${index + 1}`;
    const status = safeBatchDisplayText(
      typeof item === "string" || typeof item === "number"
        ? "failed"
        : item && (item.item_status || item.itemStatus || item.status),
      40
    ) || "created";
    const error = batchErrorSummary(item || {});
    const retryDecision = safeBatchDisplayText(
      item && (item.retry_decision || item.retryDecision) ||
      error.retryDecision,
      80
    );
    const manualReview = buckets.manualReview.has(itemId) || retryDecision === "manual_review_required";
    const nonRetryable = buckets.nonRetryable.has(itemId) || retryDecision === "non_retryable";
    const retryable = !manualReview && !nonRetryable && (
      buckets.retryable.has(itemId) ||
      Boolean(item && (item.rerun_allowed_automatically || item.rerunAllowedAutomatically)) ||
      (item && item.retryable === true && retryDecision !== "manual_review_required")
    );
    return {
      itemId,
      itemIndex: toSafeNumber(item && item.item_index, index),
      status,
      outputCount: itemOutputCount(item || {}),
      retryable,
      manualReview,
      nonRetryable,
      retryDecision: retryDecision || (manualReview ? "manual_review_required" : retryable ? "auto_retry_allowed" : ""),
      errorMessage: error.message,
      rawStatus: error.rawStatus,
      retryCount: toSafeNumber(item && (item.retry_count !== undefined ? item.retry_count : item.retryCount), 0),
      semanticSummary: isObject(item && item.semantic_summary) ? sanitizeBatchDebugValue(item.semantic_summary) : {},
      retryHistory: Array.isArray(item && item.retry_history) ? sanitizeBatchDebugValue(item.retry_history) : [],
      debugJson: sanitizeBatchDebugValue(item || {}),
    };
  }

  function normalizeBatchDisplay(rawTask, normalizedResult) {
    const raw = isObject(rawTask) ? rawTask : {};
    const rawResult = isObject(raw.result) ? raw.result : {};
    const adapterResult = isObject(raw.safe_adapter_result || raw.adapter_result || raw.adapterResult)
      ? raw.safe_adapter_result || raw.adapter_result || raw.adapterResult
      : {};
    const batchId = safeBatchDisplayText(rawResult.batch_id || adapterResult.batch_id || raw.batch_id || raw.batchId, 96);
    const taskType = firstText(raw.task_type, raw.taskType).toLowerCase();
    const batchLike = taskType.includes("batch")
      || Boolean(batchId)
      || toSafeNumber(rawResult.total_items || adapterResult.total_items || raw.total_items || raw.totalItems, 0) > 0
      || Array.isArray(rawResult.items)
      || Array.isArray(adapterResult.items);

    if (!batchLike) {
      return {
        isBatch: false,
        retryableItems: [],
        nonRetryableItems: [],
        manualReviewItems: [],
        items: [],
        failedItems: [],
      };
    }

    const retryableItems = safeStringArray(firstArray(rawResult.retryable_items, adapterResult.retryable_items, raw.retryable_items));
    const nonRetryableItems = safeStringArray(firstArray(rawResult.non_retryable_items, adapterResult.non_retryable_items, raw.non_retryable_items));
    const manualReviewItems = safeStringArray(firstArray(rawResult.manual_review_items, adapterResult.manual_review_items, raw.manual_review_items));
    const buckets = {
      retryable: new Set(retryableItems),
      nonRetryable: new Set(nonRetryableItems),
      manualReview: new Set(manualReviewItems),
    };
    const sourceItems = firstArray(rawResult.items, adapterResult.items, rawResult.item_results, adapterResult.item_results, rawResult.item_statuses, adapterResult.item_statuses);
    const sourceFailedItems = firstArray(rawResult.failed_items, adapterResult.failed_items);
    const itemSource = sourceItems.length ? sourceItems : sourceFailedItems;
    const items = itemSource.map((item, index) => normalizeBatchItem(item, index, buckets));
    const derivedCounts = countBatchItemsByStatus(items.map((item) => ({
      item_status: item.status,
      status: item.status,
    })));
    const totalItems = toSafeNumber(rawResult.total_items || adapterResult.total_items || raw.total_items || raw.totalItems, derivedCounts.total);
    const successCount = toSafeNumber(rawResult.success_count || adapterResult.success_count || raw.success_count || raw.successCount, derivedCounts.success);
    const failedCount = toSafeNumber(rawResult.failed_count || adapterResult.failed_count || raw.failed_count || raw.failedCount, derivedCounts.failed);
    const runningCount = toSafeNumber(rawResult.running_count || adapterResult.running_count || raw.running_count || raw.runningCount, derivedCounts.running);
    const failedItemIds = safeStringArray(firstArray(rawResult.failed_item_ids, adapterResult.failed_item_ids))
      .concat(sourceFailedItems.map((item) => safeBatchDisplayText(
        typeof item === "string" || typeof item === "number"
          ? item
          : item && (item.item_id || item.itemId),
        80
      )).filter(Boolean));
    const failedItems = items.filter((item) => String(item.status || "").toLowerCase() === "failed" || failedItemIds.includes(item.itemId));
    const displayRetryableItems = Array.from(new Set(retryableItems.concat(
      items.filter((item) => item.retryable).map((item) => item.itemId)
    )));
    const displayNonRetryableItems = Array.from(new Set(nonRetryableItems.concat(
      items.filter((item) => item.nonRetryable).map((item) => item.itemId)
    )));
    const displayManualReviewItems = Array.from(new Set(manualReviewItems.concat(
      items.filter((item) => item.manualReview).map((item) => item.itemId)
    )));
    const batchStatus = safeBatchDisplayText(rawResult.batch_status || adapterResult.batch_status || raw.batch_status || raw.batchStatus || rawResult.status || normalizedResult && normalizedResult.status, 80);
    const rerunPolicy = isObject(rawResult.rerun_policy || adapterResult.rerun_policy)
      ? sanitizeBatchDebugValue(rawResult.rerun_policy || adapterResult.rerun_policy)
      : {};

    return {
      isBatch: true,
      batchId,
      batchStatus,
      totalItems,
      successCount,
      failedCount,
      runningCount,
      retryableCount: toSafeNumber(rawResult.retryable_count || adapterResult.retryable_count || raw.retryable_count || raw.retryableCount, displayRetryableItems.length),
      manualReviewCount: toSafeNumber(rawResult.manual_review_count || adapterResult.manual_review_count || raw.manual_review_count || raw.manualReviewCount, displayManualReviewItems.length),
      nonRetryableCount: toSafeNumber(rawResult.non_retryable_count || adapterResult.non_retryable_count || raw.non_retryable_count || raw.nonRetryableCount, displayNonRetryableItems.length),
      retryableItems: displayRetryableItems,
      nonRetryableItems: displayNonRetryableItems,
      manualReviewItems: displayManualReviewItems,
      failedItemIds: Array.from(new Set(failedItemIds.length ? failedItemIds : failedItems.map((item) => item.itemId))),
      items,
      failedItems,
      itemLimit: 8,
      hasRerunPolicy: Boolean(Object.keys(rerunPolicy).length || displayRetryableItems.length || displayManualReviewItems.length || displayNonRetryableItems.length),
      rerunPolicy,
      safetyHint: "自动重跑仅适用于明确可重试项；未知错误需人工判断。",
      semanticSummary: sanitizeBatchDebugValue(rawResult.semantic_summary || adapterResult.semantic_summary || {}),
      adapterResult: sanitizeBatchDebugValue(adapterResult),
    };
  }

  function resultStatus(rawResult, safeOutputs) {
    const rawStatus = firstText(rawResult && rawResult.status, rawResult && rawResult.result_status, rawResult && rawResult.resultStatus).toLowerCase();
    if (!rawStatus) return Object.keys(safeOutputs).length ? "ready" : "empty";
    if (rawStatus === "empty" || rawStatus === "ready") return rawStatus;
    return normalizeTaskStatus(rawStatus, rawResult);
  }

  function resultViewFromSafeResult(safeResult) {
    const assets = collectOutputAssets(safeResult.outputs);
    const ready = safeResult.status === "ready" || safeResult.status === "succeeded";
    return {
      status: safeResult.status === "failed" ? "failed" : assets.length && ready ? "ready" : "empty",
      items: assets.map((url, index) => ({
        id: `result-${index + 1}`,
        title: safeResult.summary || `Result ${index + 1}`,
        url,
      })),
      message: safeResult.message,
      summary: safeResult.summary,
      outputs: safeResult.outputs,
      logsAvailable: safeResult.logsAvailable,
      executionPlanAvailable: safeResult.executionPlanAvailable,
      debugArtifactAvailable: safeResult.debugArtifactAvailable,
    };
  }

  function normalizeResult(raw) {
    if (!raw || !isObject(raw)) {
      return {
        status: "empty",
        message: "",
        summary: "",
        outputs: {},
        logsAvailable: false,
        executionPlanAvailable: false,
        debugArtifactAvailable: false,
      };
    }

    const safeOutputs = firstSanitizedOutputs(raw.safe_outputs, raw.safeOutputs, raw.outputs);
    return {
      status: resultStatus(raw, safeOutputs),
      message: firstText(raw.message),
      summary: firstText(raw.summary),
      outputs: safeOutputs,
      logsAvailable: Boolean(raw.logsAvailable || raw.logs_available || raw.logs_path || raw.logsPath),
      executionPlanAvailable: Boolean(raw.executionPlanAvailable || raw.execution_plan_path || raw.executionPlanPath),
      debugArtifactAvailable: Boolean(raw.debugArtifactAvailable || raw.debug_artifact_available || raw["adapter" + "_result_path"] || raw.adapterResultPath),
    };
  }

  function hasDisplayableValue(value) {
    if (!value) return false;
    if (typeof value === "string") return Boolean(value.trim());
    if (Array.isArray(value)) return value.length > 0;
    if (isObject(value)) return Object.keys(value).length > 0;
    return false;
  }

  function firstSafeObject(...values) {
    return values.find((value) => isObject(value)) || undefined;
  }

  function safeOutputText(value) {
    if (typeof value !== "string") return "";
    const text = value.replace(/\s+/g, " ").trim();
    if (!text) return "";
    if (/^[a-zA-Z]:[\\/]/.test(text)) return "";
    if (text.startsWith("\\\\")) return "";
    if (text.includes("..")) return "";
    if (/(api[_-]?key|authorization|credential|secret|token|stdout|stderr|raw[_ -]?payload|process\.env|internal[_ -]?path|absolute[_ -]?path|provider|command|cli)/i.test(text)) return "";
    return text.length > 220 ? `${text.slice(0, 217)}...` : text;
  }

  function firstSafeOutputText(...values) {
    for (const value of values) {
      const safe = safeOutputText(value);
      if (safe) return safe;
    }
    return "";
  }

  function normalizeManualGateStatus(value) {
    const status = firstText(value).toLowerCase();
    if (["pending", "confirmed", "canceled"].includes(status)) return status;
    return "pending";
  }

  function normalizeManualGateMode(value, status) {
    const mode = firstText(value).toLowerCase();
    if (["preview", "ready_to_execute"].includes(mode)) return mode;
    return status === "confirmed" ? "ready_to_execute" : "preview";
  }

  function normalizeManualGateState(rawManualGate) {
    const source = isObject(rawManualGate) ? rawManualGate : {};
    const status = normalizeManualGateStatus(source.status);
    const mode = normalizeManualGateMode(source.mode, status);
    const hasSingleImageScope = firstText(source.scope) === "single_image";
    const scope = "single_image";
    const rawOutputCountValue = source.output_count !== undefined ? source.output_count : source.outputCount;
    const hasSingleOutput = Number(rawOutputCountValue) === 1;
    const outputCount = 1;
    const confirmedAt = firstSafeOutputText(source.confirmed_at, source.confirmedAt);
    const confirmedBy = firstSafeOutputText(source.confirmed_by, source.confirmedBy);
    const note = firstSafeOutputText(source.note);
    const isConfirmed = status === "confirmed"
      && mode === "ready_to_execute"
      && hasSingleImageScope
      && hasSingleOutput;

    return {
      status,
      mode,
      scope,
      outputCount,
      confirmedAt,
      confirmedBy,
      note: note || (isConfirmed ? "\u5df2\u786e\u8ba4\uff0c\u7b49\u5f85\u6267\u884c" : "\u7b49\u5f85\u786e\u8ba4"),
      isConfirmed,
      displayLabel: isConfirmed ? "\u5df2\u786e\u8ba4\uff0c\u7b49\u5f85\u6267\u884c" : "\u7b49\u5f85\u786e\u8ba4",
    };
  }

  function realRunDisplayStatus(result, execution, manualGateState) {
    const resultStatusValue = String(result && result.status ? result.status : "").toLowerCase();
    const executionStatusValue = String(execution && execution.status ? execution.status : "").toLowerCase();
    if (resultStatusValue === "failed" || executionStatusValue === "failed") return "failed";
    if (executionStatusValue === "running") return "running";
    if (resultStatusValue === "ready" || resultStatusValue === "succeeded" || executionStatusValue === "succeeded") return "success";
    if (manualGateState && manualGateState.isConfirmed) return "confirmed";
    return "waiting_manual_gate";
  }

  function realRunStateFlow(currentStatus) {
    const states = [
      ["waiting_manual_gate", "\u7b49\u5f85 Manual Gate"],
      ["confirmed", "\u5df2\u786e\u8ba4"],
      ["running", "\u751f\u6210\u4e2d"],
      ["success", "\u6210\u529f"],
      ["failed", "\u5931\u8d25"],
    ];
    const currentIndex = Math.max(0, states.findIndex(([key]) => key === currentStatus));
    return states.map(([key, label], index) => ({
      key,
      label,
      state: key === currentStatus ? "current" : index < currentIndex ? "done" : "pending",
    }));
  }

  function normalizeRealRunDisplay(rawDisplay, context = {}) {
    const source = isObject(rawDisplay) ? rawDisplay : {};
    const result = context.result || {};
    const execution = context.execution || {};
    const manualGateState = context.manualGateState || {};
    const resultItems = Array.isArray(result.items) ? result.items.length : 0;
    const currentStatus = realRunDisplayStatus(result, execution, manualGateState);
    const adapterSummary = isObject(source.adapter_summary || source.adapterSummary)
      ? source.adapter_summary || source.adapterSummary
      : {};

    return {
      title: firstSafeOutputText(source.title, "\u5355\u5f20\u771f\u5b9e\u751f\u56fe real-run"),
      taskSourceLabel: firstSafeOutputText(source.task_source_label, source.taskSourceLabel, "\u81ea\u7136\u8bed\u8a00\u4efb\u52a1"),
      taskTypeLabel: firstSafeOutputText(source.task_type_label, source.taskTypeLabel, "image task"),
      modeLabel: firstSafeOutputText(source.mode_label, source.modeLabel, "\u5355\u5f20 real-run"),
      triggerLabel: firstSafeOutputText(source.trigger_label, source.triggerLabel, "Manual Gate confirmed \u540e\u6267\u884c"),
      controlLabel: firstSafeOutputText(source.control_label, source.controlLabel, "\u53d7\u63a7\u540e\u7aef real-run \u94fe\u8def\uff0c\u524d\u7aef\u4e0d\u76f4\u8fde\u5916\u90e8\u751f\u6210\u670d\u52a1"),
      manualGateLabel: manualGateState && manualGateState.isConfirmed ? "\u5df2\u901a\u8fc7 Manual Gate" : "\u672a\u786e\u8ba4\u4efb\u52a1\u4e0d\u53ef\u771f\u5b9e\u6267\u884c",
      outputCount: 1,
      outputCountLabel: "\u9884\u8ba1\u8f93\u51fa\uff1a1 \u5f20",
      resultCount: resultItems,
      resultCountLabel: `\u7ed3\u679c\u6570\u91cf\uff1a${resultItems} \u5f20`,
      resultStatusLabel: currentStatus === "success" ? "\u751f\u6210\u5b8c\u6210" : currentStatus === "failed" ? "\u751f\u6210\u5931\u8d25" : currentStatus === "running" ? "\u751f\u6210\u4e2d" : manualGateState.displayLabel,
      adapterSummary: {
        status: firstSafeOutputText(adapterSummary.status, currentStatus),
        message: firstSafeOutputText(adapterSummary.message, result.message, "\u5b89\u5168\u7ed3\u679c\u6458\u8981\u5df2\u5199\u5165"),
        outputCount: 1,
      },
      stateFlow: realRunStateFlow(currentStatus),
      safetyNote: firstSafeOutputText(source.safety_note, source.safetyNote, "Console \u4ec5\u5c55\u793a safe result \u548c\u5b89\u5168\u9002\u914d\u6458\u8981\u3002"),
    };
  }

  function sanitizeOutputErrorSummary(rawSummary) {
    if (!isObject(rawSummary)) return undefined;
    const errorName = safeOutputText(rawSummary.errorName || rawSummary.error_name);
    const errorMessage = safeOutputText(rawSummary.errorMessage || rawSummary.error_message);
    const source = safeOutputText(rawSummary.source);
    const fallbackTo = safeOutputText(rawSummary.fallbackTo || rawSummary.fallback_to);
    const safe = {};
    if (errorName) safe.errorName = errorName;
    if (errorMessage) safe.errorMessage = errorMessage;
    if (source) safe.source = source;
    if (fallbackTo) safe.fallbackTo = fallbackTo;
    return Object.keys(safe).length ? safe : undefined;
  }

  function firstSanitizedOutputs(...values) {
    for (const value of values) {
      const safeOutputs = sanitizeOutputs(value);
      if (hasDisplayableValue(safeOutputs)) return safeOutputs;
    }
    return {};
  }

  function normalizeTaskOutputs(rawTask, context = {}) {
    const raw = isObject(rawTask) ? rawTask : {};
    const rawResult = isObject(raw.result) ? raw.result : {};
    const fallbackChain = (coerceArray(context.fallbackChain).length
      ? coerceArray(context.fallbackChain)
      : coerceArray(raw.fallbackChain || raw.fallback_chain))
      .map(safeFailureText)
      .filter(Boolean);
    const safeOutputs = firstSanitizedOutputs(
      rawResult.safe_outputs,
      rawResult.safeOutputs,
      rawResult.outputs,
      raw.safe_outputs,
      raw.safeOutputs,
      raw.outputs,
      raw.expected_outputs,
      raw.expectedOutputs,
    );
    const statusSource = Object.keys(rawResult).length ? rawResult : raw;
    const errorSummary = sanitizeOutputErrorSummary(firstSafeObject(
      context.errorSummary,
      raw.errorSummary,
      raw.error_summary,
      rawResult.errorSummary,
      rawResult.error_summary,
    ));

    return {
      status: resultStatus(statusSource, safeOutputs),
      summary: firstSafeOutputText(
        rawResult.safe_summary,
        rawResult.safeSummary,
        rawResult.summary,
        raw.safe_summary,
        raw.safeSummary,
        raw.summary,
        raw.description,
      ),
      safeOutputs,
      loadedAt: firstText(context.loadedAt, raw.loadedAt, raw.loaded_at, rawResult.loadedAt, rawResult.loaded_at),
      cacheHit: Boolean(context.cacheHit || raw.cacheHit || raw.cache_hit || rawResult.cacheHit || rawResult.cache_hit),
      isFallback: Boolean(
        context.isFallback ||
        raw.isFallback ||
        raw.is_fallback ||
        rawResult.isFallback ||
        rawResult.is_fallback ||
        fallbackChain.some((item) => item.includes("_failed") || item.includes("mock_success"))
      ),
      fallbackChain,
      errorSummary,
    };
  }

  function safeFailureText(value) {
    if (typeof value !== "string") return "";
    const text = value.replace(/\s+/g, " ").trim();
    if (!text) return "";
    if (/^[a-zA-Z]:[\\/]/.test(text)) return "";
    if (text.startsWith("\\\\")) return "";
    if (text.includes("..")) return "";
    if (/\b(api[_-]?key|token|authorization|credential|secret|provider|provider[_ -]?payload|raw[_ -]?error|rawresponse|raw[_ -]?payload|payload|request|response|stdout|stderr|stack|cli|command|env|process\.env|internal[_ -]?path|absolute[_ -]?path)\b/i.test(text)) return "";
    return text.length > 280 ? `${text.slice(0, 277)}...` : text;
  }

  function safeFailureTextList(value, fallback = []) {
    const values = coerceArray(value).length ? coerceArray(value) : fallback;
    return values
      .map(safeFailureText)
      .filter(Boolean)
      .slice(0, 6);
  }

  function normalizeSafeLogStatus(rawSafeLogStatus, result) {
    const rawStatus = isObject(rawSafeLogStatus) ? rawSafeLogStatus : {};
    return {
      logsAvailable: Boolean(rawStatus.logsAvailable || rawStatus.logs_available || result.logsAvailable),
      executionPlanAvailable: Boolean(rawStatus.executionPlanAvailable || rawStatus.execution_plan_available || result.executionPlanAvailable),
      debugArtifactAvailable: Boolean(rawStatus.debugArtifactAvailable || rawStatus.debug_artifact_available || result.debugArtifactAvailable),
    };
  }

  function normalizeFailureReview(rawFailureReview, context = {}) {
    const raw = isObject(rawFailureReview) ? rawFailureReview : {};
    const fallbackChain = coerceArray(context.fallbackChain).length
      ? coerceArray(context.fallbackChain).map(safeFailureText).filter(Boolean)
      : safeFailureTextList(safeFailureField(raw, "fallback_chain", "fallbackChain"));
    const result = context.result || {};
    const rawStatus = safeFailureText(safeFailureField(raw, "status"));
    const statusIndicatesFailure = ["failed", "needs_review", "review_required", "output_pending"].includes(rawStatus);
    const isFailure = context.status === "failed" || result.status === "failed" || statusIndicatesFailure;
    const hasFallback = Boolean(context.isFallback || fallbackChain.some((item) => item.includes("_failed") || item.includes("mock_success")));
    const derivedStatus = isFailure ? "failed" : hasFallback ? "has_fallback" : "no_failure";
    const status = !rawStatus || (rawStatus === "no_failure" && derivedStatus !== "no_failure") ? derivedStatus : rawStatus;
    const rawSummary = safeFailureText(safeFailureField(raw, "summary"));
    const derivedSummary = (
      isFailure
        ? "\u5f53\u524d\u4efb\u52a1\u5931\u8d25\uff0c\u5df2\u751f\u6210\u5b89\u5168\u590d\u76d8\u6458\u8981\u3002"
        : hasFallback
          ? "\u5f53\u524d\u6570\u636e\u6e90\u53d1\u751f\u56de\u9000\uff0cConsole \u5df2\u5c55\u793a\u53ef\u7528\u7684\u5b89\u5168\u6837\u672c\u6570\u636e\u3002"
          : "\u5f53\u524d\u4efb\u52a1\u6682\u65e0\u5931\u8d25\u4fe1\u606f\u3002Console \u4ec5\u5c55\u793a\u53ea\u8bfb\u9884\u89c8\u548c\u5b89\u5168\u590d\u76d8\u6458\u8981\uff0c\u4e0d\u4f1a\u89e6\u53d1\u771f\u5b9e\u6267\u884c\u3002"
    );
    const summary = hasFallback && (!rawStatus || rawStatus === "no_failure") ? derivedSummary : rawSummary || derivedSummary;
    const stage = safeFailureText(safeFailureField(raw, "stage")) || (isFailure ? "output_validation" : "preview_review");
    const failureType = safeFailureText(safeFailureField(raw, "failure_type", "failureType")) || (isFailure ? "review_required" : "none");
    const rawSeverity = safeFailureText(safeFailureField(raw, "severity")).toLowerCase();
    const severity = ["info", "warning", "error"].includes(rawSeverity)
      ? rawSeverity
      : isFailure ? "error" : hasFallback ? "warning" : "info";
    const businessImpact = safeFailureText(safeFailureField(raw, "business_impact", "businessImpact")) || (
      isFailure
        ? "\u5f53\u524d\u4efb\u52a1\u9700\u8981\u4eba\u5de5\u68c0\u67e5\uff0c\u6682\u4e0d\u5c55\u793a\u751f\u4ea7\u7ed3\u679c\u3002"
        : hasFallback
          ? "\u5f53\u524d\u6570\u636e\u6e90\u53d1\u751f\u56de\u9000\uff0c\u4f46\u6f14\u793a\u94fe\u8def\u4ecd\u53ef\u5b89\u5168\u5c55\u793a\u3002"
          : "\u5f53\u524d\u6837\u672c\u4efb\u52a1\u6682\u65e0\u5931\u8d25\uff0c\u4e1a\u52a1\u94fe\u8def\u53ef\u5b8c\u6574\u5c55\u793a\u3002"
    );
    const fallbackCauses = hasFallback
      ? ["API \u6570\u636e\u6e90\u6682\u4e0d\u53ef\u7528\uff0cConsole \u5df2\u56de\u9000\u5230\u5b89\u5168\u6837\u672c\u6570\u636e\u3002"]
      : [];
    const possibleCauses = safeFailureTextList(safeFailureField(raw, "possible_causes", "possibleCauses"), fallbackCauses.concat([
      "\u5f53\u524d\u4e3a\u53ea\u8bfb\u9884\u89c8\u6a21\u5f0f\uff0c\u4e0d\u4f1a\u89e6\u53d1\u771f\u5b9e\u6267\u884c\u3002",
      "\u9884\u89c8\u6570\u636e\u4e3a\u7a7a\u65f6\uff0c\u8bf7\u4eba\u5de5\u68c0\u67e5\u4efb\u52a1\u63cf\u8ff0\u6216\u6837\u672c\u6570\u636e\u3002",
      "\u5f53\u524d\u6837\u672c\u4e3a\u8131\u654f Demo\uff0c\u4e0d\u4ee3\u8868\u771f\u5b9e\u5546\u4e1a\u9879\u76ee\u3002",
    ]));
    const nextSteps = safeFailureTextList(safeFailureField(raw, "next_steps", "nextSteps"), [
      "\u68c0\u67e5\u4efb\u52a1\u63cf\u8ff0\u662f\u5426\u5b8c\u6574\u3002",
      "\u68c0\u67e5 API \u6570\u636e\u6e90\u6216\u672c\u5730\u6837\u672c\u662f\u5426\u53ef\u7528\u3002",
      "\u9605\u8bfb Apply Preview \u540e\uff0c\u7531\u540e\u7eed\u72ec\u7acb\u94fe\u8def\u5904\u7406\u4eba\u5de5\u786e\u8ba4\u3002",
      "\u81ea\u52a8\u4fee\u590d\u6216\u751f\u4ea7\u64cd\u4f5c\u80fd\u529b\u9700\u5728\u540e\u7eed\u72ec\u7acb Phase \u8bbe\u8ba1\u3002",
    ]);
    const manualActions = safeFailureTextList(safeFailureField(raw, "manual_actions", "manualActions"), nextSteps);
    const blockedActions = safeFailureTextList(safeFailureField(raw, "blocked_actions", "blockedActions"), [
      "\u4e0d\u4f1a\u81ea\u52a8 retry\u3002",
      "\u4e0d\u4f1a\u81ea\u52a8 replan\u3002",
      "\u4e0d\u4f1a\u89e6\u53d1 real-run\u3002",
      "\u4e0d\u4f1a\u8c03\u7528\u751f\u6210\u670d\u52a1\u3002",
    ]);

    return {
      status,
      stage,
      failureType,
      severity,
      businessImpact,
      summary,
      possibleCauses,
      fallbackChain,
      safeLogStatus: normalizeSafeLogStatus(safeFailureField(raw, "safe_log_status", "safeLogStatus"), result),
      manualActions,
      blockedActions,
      nextSteps,
    };
  }

  const BLOCKED_BUSINESS_FIELD_KEYS = Object.freeze(BLOCKED_FAILURE_REVIEW_KEYS.concat([
    "apikey",
    "access_token",
    "accesstoken",
    "rawpayload",
    "rawresponse",
    "providersecret",
    "internalpath",
    "absolutepath",
  ]));

  const BUSINESS_FIELD_VALUE_BLOCKLIST = /\b(api[_-]?key|token|authorization|provider|stdout|stderr|cli|command|raw[_-]?payload|payload|request|response|internal[_-]?path|absolute[_-]?path|env|credential|process\.env)\b/i;

  function normalizeBlockedKey(key) {
    return String(key || "").replace(/[_-]/g, "").toLowerCase();
  }

  function isBlockedBusinessFieldKey(key) {
    const normalizedKey = normalizeBlockedKey(key);
    return BLOCKED_BUSINESS_FIELD_KEYS.some((blockedKey) => normalizeBlockedKey(blockedKey) === normalizedKey);
  }

  function safeBusinessField(raw, ...keys) {
    if (!isObject(raw)) return undefined;
    for (const key of keys) {
      if (isBlockedBusinessFieldKey(key)) continue;
      if (raw[key] !== undefined) return raw[key];
    }
    return undefined;
  }

  function safeBusinessText(value) {
    const text = safeFailureText(value);
    if (!text) return "";
    if (BUSINESS_FIELD_VALUE_BLOCKLIST.test(text)) return "";
    return text;
  }

  function safeBusinessCount(value, fallback = 0) {
    const count = Number(value);
    if (!Number.isFinite(count) || count < 0) return fallback;
    return Math.floor(count);
  }

  function normalizeBusinessTaskFields(rawTask, context = {}) {
    const raw = isObject(rawTask) ? rawTask : {};
    const source = isObject(raw.business_fields)
      ? raw.business_fields
      : isObject(raw.businessFields)
        ? raw.businessFields
        : {};
    const preview = context.preview || {};
    const result = context.result || {};
    const options = Object.assign({}, DEFAULT_OPTIONS, raw.options || {});
    const referenceImages = coerceArray(raw.referenceImages || raw.reference_images);
    const rawReferenceCount = safeBusinessField(source, "reference_image_count", "referenceImageCount");
    const candidateCount = preview && Array.isArray(preview.items) ? preview.items.length : 0;

    return {
      businessGoal: safeBusinessText(firstText(
        safeBusinessField(source, "business_goal", "businessGoal"),
        raw.summary,
        raw.prompt,
      )),
      placementScenario: safeBusinessText(firstText(
        safeBusinessField(source, "placement_scenario", "placementScenario"),
      )),
      category: safeBusinessText(firstText(
        safeBusinessField(source, "category", "business_category", "businessCategory"),
      )),
      outputAspectRatio: safeBusinessText(firstText(
        safeBusinessField(source, "output_aspect_ratio", "outputAspectRatio"),
        options.aspectRatio,
      )),
      referenceImageCount: safeBusinessCount(rawReferenceCount, referenceImages.length),
      modelSelection: safeBusinessText(firstText(
        safeBusinessField(source, "model_selection", "modelSelection"),
        options.model,
      )),
      candidateSummary: safeBusinessText(firstText(
        safeBusinessField(source, "candidate_summary", "candidateSummary"),
        candidateCount ? `${candidateCount} \u4e2a Apply Preview \u5019\u9009\u65b9\u6848` : "",
      )),
      executionSummary: safeBusinessText(firstText(
        safeBusinessField(source, "execution_summary", "executionSummary"),
        raw.message,
        result.summary,
      )),
    };
  }

  function promptExcerpt(value) {
    const text = safeBusinessText(value);
    if (!text) return "";
    return text.length > 72 ? `${text.slice(0, 69)}...` : text;
  }

  function firstSafeDisplayLink(...values) {
    for (const value of values) {
      if (typeof value === "string" && isSafeDisplayAsset(value)) return value.trim();
    }
    return "";
  }

  function normalizeLightweightDisplay(rawTask, context = {}) {
    const raw = isObject(rawTask) ? rawTask : {};
    const rawResult = isObject(raw.result) ? raw.result : {};
    const rawStatusInfo = isObject(rawResult.status_info) ? rawResult.status_info : {};
    const result = context.result || {};
    const businessTaskFields = context.businessTaskFields || {};
    const mode = raw.mode === "video" ? "video" : "image";
    const fallbackSummary = mode === "video" ? "视频已生成完毕。" : "图片已生成完毕。";
    const summary = safeBusinessText(firstText(
      safeBusinessField(raw, "result_description", "resultDescription"),
      safeBusinessField(raw, "output_description", "outputDescription"),
      safeBusinessField(raw, "short_task_summary", "shortTaskSummary"),
      safeBusinessField(raw, "task_summary", "taskSummary"),
      safeBusinessField(raw, "safe_summary", "safeSummary"),
      safeBusinessField(raw, "prompt_summary", "promptSummary"),
      rawResult.summary,
      result.summary,
      businessTaskFields.executionSummary,
      promptExcerpt(raw.prompt),
      fallbackSummary,
    )) || fallbackSummary;
    const status = firstText(
      rawStatusInfo.status,
      rawResult.status,
      raw.status,
      context.status,
    ).toLowerCase();
    const directVideoUrl = firstSafeDisplayLink(
      raw.direct_video_url,
      raw.directVideoUrl,
      rawResult.direct_video_url,
      rawResult.directVideoUrl,
    );
    const webTaskUrl = firstSafeDisplayLink(
      raw.web_task_url,
      raw.webTaskUrl,
      rawStatusInfo.web_task_url,
      rawStatusInfo.webTaskUrl,
      rawResult.web_task_url,
      rawResult.webTaskUrl,
    );
    const completedVideoLink = raw.completed_video_link_obtained_by_hermes === true
      || raw.completedVideoLinkObtainedByHermes === true
      || rawResult.completed_video_link_obtained_by_hermes === true
      || rawResult.completedVideoLinkObtainedByHermes === true
      || Boolean(directVideoUrl);

    return {
      summary,
      resultDescription: safeBusinessText(firstText(safeBusinessField(raw, "result_description", "resultDescription"), summary)),
      outputDescription: safeBusinessText(firstText(safeBusinessField(raw, "output_description", "outputDescription"), summary)),
      shortTaskSummary: safeBusinessText(firstText(safeBusinessField(raw, "short_task_summary", "shortTaskSummary"), summary)),
      taskSummary: safeBusinessText(firstText(safeBusinessField(raw, "task_summary", "taskSummary"), summary)),
      safeSummary: safeBusinessText(firstText(safeBusinessField(raw, "safe_summary", "safeSummary"), result.summary, summary)),
      promptSummary: safeBusinessText(firstText(safeBusinessField(raw, "prompt_summary", "promptSummary"), promptExcerpt(raw.prompt))),
      manualWebStatus: safeBusinessText(firstText(
        safeBusinessField(raw, "manual_web_status", "manualWebStatus"),
        rawResult.manual_web_status,
        rawResult.manualWebStatus,
      )),
      hermesFollowUpStatus: safeBusinessText(firstText(
        safeBusinessField(raw, "hermes_follow_up_status", "hermesFollowUpStatus"),
        rawResult.hermes_follow_up_status,
        rawResult.hermesFollowUpStatus,
      )),
      completedVideoLinkObtainedByHermes: completedVideoLink,
      directVideoUrl,
      webTaskUrl,
      parserNeedsFixOrExternalLinkOnly: Boolean(
        raw.status_query_parser_needs_fix
        || raw.statusQueryParserNeedsFix
        || raw.parser_needs_fix_or_external_link_only
        || rawResult.status_query_parser_needs_fix
        || rawResult.parser_needs_fix_or_external_link_only
      ),
      status,
      durationSeconds: Number(raw.duration_seconds || raw.durationSeconds || rawResult.duration_seconds || rawResult.durationSeconds || 0) || 0,
      aspectRatio: safeBusinessText(firstText(
        raw.aspect_ratio,
        raw.aspectRatio,
        rawResult.aspect_ratio,
        rawResult.aspectRatio,
        raw.options && raw.options.aspectRatio,
      )),
    };
  }

  function normalizeWorkflowStory(rawWorkflowStory, context = {}) {
    const raw = isObject(rawWorkflowStory) ? rawWorkflowStory : {};
    const fallbackGoal = context.businessTaskFields && context.businessTaskFields.businessGoal
      ? context.businessTaskFields.businessGoal
      : "\u8be5 Demo \u5c55\u793a Hermes \u5982\u4f55\u628a AIGC \u5e7f\u544a\u56fe\u4efb\u52a1\u6574\u7406\u6210\u53ef\u9884\u89c8\u3001\u53ef\u8ffd\u8e2a\u3001\u53ef\u590d\u76d8\u7684\u5de5\u4f5c\u6d41\u3002";
    const fallbackSteps = [
      {
        label: "\u4efb\u52a1\u8f93\u5165",
        summary: "\u7528\u6237\u7528\u81ea\u7136\u8bed\u8a00\u63cf\u8ff0\u5e7f\u544a\u56fe\u9700\u6c42\uff0c\u5e76\u9009\u62e9\u6a21\u578b\u4e0e\u753b\u5e45\u3002",
      },
      {
        label: "Hermes \u7406\u89e3",
        summary: "\u7cfb\u7edf\u63d0\u53d6\u4e3b\u4f53\u3001\u573a\u666f\u3001\u65f6\u95f4\u3001\u5149\u6548\u3001\u98ce\u683c\u548c\u8f93\u51fa\u6bd4\u4f8b\u3002",
      },
      {
        label: "\u6267\u884c\u9884\u89c8",
        summary: "\u5728\u771f\u5b9e\u6267\u884c\u524d\u751f\u6210\u5019\u9009\u65b9\u6848\uff0c\u8ba9\u7528\u6237\u5148\u786e\u8ba4\u65b9\u5411\u3002",
      },
      {
        label: "\u5b89\u5168\u8f93\u51fa",
        summary: "\u7ed3\u679c\u533a\u57df\u53ea\u5c55\u793a\u8131\u654f\u540e\u7684 safe outputs\uff0c\u4e0d\u66b4\u9732\u654f\u611f\u5b57\u6bb5\u6216\u5185\u90e8\u8def\u5f84\u3002",
      },
      {
        label: "\u5931\u8d25\u590d\u76d8",
        summary: "\u5982\u53d1\u751f\u5931\u8d25\u6216\u56de\u9000\uff0c\u4ec5\u5c55\u793a\u5b89\u5168\u6458\u8981\u548c\u4eba\u5de5\u5efa\u8bae\uff0c\u4e0d\u81ea\u52a8\u4fee\u590d\u6216\u6267\u884c\u3002",
      },
    ];
    const rawSteps = coerceArray(raw.workflow_steps || raw.workflowSteps);
    const workflowSteps = (rawSteps.length ? rawSteps : fallbackSteps)
      .map((step) => {
        const source = isObject(step) ? step : {};
        return {
          label: safeBusinessText(firstText(source.label)),
          summary: safeBusinessText(firstText(source.summary)),
        };
      })
      .filter((step) => step.label && step.summary)
      .slice(0, 6);

    return {
      headline: safeBusinessText(firstText(
        raw.headline,
        "\u4ece\u81ea\u7136\u8bed\u8a00\u5e7f\u544a\u9700\u6c42\u5230\u53ef\u786e\u8ba4\u7684\u751f\u6210\u9884\u89c8",
      )),
      businessGoal: safeBusinessText(firstText(raw.business_goal, raw.businessGoal, fallbackGoal)),
      workflowSteps,
      manualGateNote: safeBusinessText(firstText(
        raw.manual_gate_note,
        raw.manualGateNote,
        "\u5f53\u524d Console \u5904\u4e8e\u53ea\u8bfb\u9884\u89c8\u6a21\u5f0f\uff0c\u771f\u5b9e\u6267\u884c\u9700\u5728\u540e\u7eed\u72ec\u7acb Phase \u4e2d\u7ecf\u8fc7\u4eba\u5de5\u786e\u8ba4\u3002",
      )),
      demoValue: safeBusinessText(firstText(
        raw.demo_value,
        raw.demoValue,
        "\u8be5\u94fe\u8def\u5c55\u793a Hermes \u5982\u4f55\u628a AIGC \u521b\u4f5c\u4efb\u52a1\u4ece\u96f6\u6563\u9700\u6c42\u6574\u7406\u6210\u53ef\u63a7\u3001\u53ef\u8ffd\u8e2a\u3001\u53ef\u590d\u76d8\u7684\u5de5\u4f5c\u6d41\u3002",
      )),
    };
  }

  function businessTaskFieldsToLockedElements(fields) {
    const items = [];
    if (fields.businessGoal) items.push(`\u4e1a\u52a1\u76ee\u6807\uff1a${fields.businessGoal}`);
    if (fields.placementScenario) items.push(`\u6295\u653e\u573a\u666f\uff1a${fields.placementScenario}`);
    if (fields.category) items.push(`\u7c7b\u76ee\uff1a${fields.category}`);
    if (fields.outputAspectRatio) items.push(`\u8f93\u51fa\u753b\u5e45\uff1a${fields.outputAspectRatio}`);
    if (Number.isFinite(fields.referenceImageCount)) items.push(`\u53c2\u8003\u56fe\u6570\u91cf\uff1a${fields.referenceImageCount}`);
    if (fields.modelSelection) items.push(`\u6a21\u578b\u9009\u62e9\uff1a${fields.modelSelection}`);
    if (fields.candidateSummary) items.push(`\u5019\u9009\u65b9\u6848\uff1a${fields.candidateSummary}`);
    if (fields.executionSummary) items.push(`\u6267\u884c\u6458\u8981\uff1a${fields.executionSummary}`);
    return items;
  }

  function mergeBusinessTaskFieldsIntoAnalysis(analysis, businessTaskFields) {
    const normalizedAnalysis = analysis || {};
    if (normalizedAnalysis.status === "failed" || normalizedAnalysis.status === "parsing") {
      return normalizedAnalysis;
    }

    const existingItems = coerceArray(normalizedAnalysis.lockedElements)
      .map(safeFailureText)
      .filter(Boolean);
    const seenItems = new Set(existingItems);
    const businessItems = businessTaskFieldsToLockedElements(businessTaskFields)
      .map(safeBusinessText)
      .filter((item) => {
        if (!item || seenItems.has(item)) return false;
        seenItems.add(item);
        return true;
      });

    return Object.assign({}, normalizedAnalysis, {
      lockedElements: existingItems.concat(businessItems),
    });
  }

  function normalizeAnalysis(raw, status) {
    if (raw && raw.status === "failed") {
      return {
        status: "failed",
        intentSummary: "",
        referenceSummary: "",
        lockedElements: [],
        errorMessage: firstText(raw.errorMessage, raw.error_message, "\u5206\u6790\u5931\u8d25"),
      };
    }
    if (raw && raw.status === "parsing") {
      return {
        status: "parsing",
        intentSummary: "",
        referenceSummary: "",
        lockedElements: [],
      };
    }
    if (raw) {
      return {
        status: raw.status || "done",
        intentSummary: firstText(raw.intentSummary, raw.intent_summary),
        referenceSummary: firstText(raw.referenceSummary, raw.reference_summary),
        lockedElements: coerceArray(raw.lockedElements || raw.locked_elements).map(String),
        errorMessage: raw.errorMessage || raw.error_message || "",
      };
    }
    return {
      status: status === "parsing" ? "parsing" : "done",
      intentSummary: "\u7528\u6237\u5e0c\u671b\u751f\u6210\u4e00\u7ec4\u539f\u521b\u5e7f\u544a\u7d20\u6750\uff0c\u5f3a\u8c03\u6e05\u6670\u4e3b\u4f53\u3001\u5408\u9002\u573a\u666f\u3001\u753b\u5e45\u6bd4\u4f8b\u548c\u5546\u4e1a\u8d28\u611f\u3002",
      referenceSummary: "\u5f53\u524d\u6837\u672c\u4efb\u52a1\u672a\u63d0\u4f9b\u771f\u5b9e\u53c2\u8003\u56fe\uff0c\u7cfb\u7edf\u6839\u636e\u81ea\u7136\u8bed\u8a00 prompt \u751f\u6210\u6267\u884c\u9884\u89c8\u3002",
      lockedElements: [
        "\u4e3b\u4f53\uff1a\u539f\u521b\u5e7f\u544a\u4e3b\u4f53",
        "\u573a\u666f\uff1a\u7531\u5f53\u524d prompt \u51b3\u5b9a",
        "\u753b\u5e45\uff1a\u6cbf\u7528\u5f53\u524d\u6bd4\u4f8b\u8bbe\u7f6e",
        "\u98ce\u683c\uff1a\u5546\u4e1a\u5e7f\u544a\u7d20\u6750",
      ],
    };
  }

  function normalizeApproval(raw, status, preview) {
    const approval = raw && raw.approval ? raw.approval : {};
    const required = approval.required !== undefined
      ? Boolean(approval.required)
      : Boolean(preview.requiresManualConfirm || status === "waiting_approval" || status === "preview_ready");
    let approvalStatus = firstText(approval.status);
    if (!approvalStatus) {
      approvalStatus = status === "waiting_approval" || status === "preview_ready" ? "waiting" : "none";
    }
    return {
      required,
      status: approvalStatus,
    };
  }

  function normalizeExecution(raw, status) {
    const execution = raw && raw.execution ? raw.execution : {};
    const executionStatus = firstText(execution.status, status === "running" ? "running" : "");
    return {
      status: executionStatus || "idle",
      progress: Number.isFinite(Number(execution.progress)) ? Number(execution.progress) : 0,
      message: firstText(execution.message),
      queuePosition: execution.queuePosition,
      etaSeconds: execution.etaSeconds,
      errorMessage: firstText(execution.errorMessage, execution.error_message),
    };
  }

  function normalizeToWorkflowViewModel(raw, meta = {}) {
    if (!raw) return fallbackToMock("empty task workflow input");
    const fallbackChain = clone(coerceArray(meta.fallbackChain || raw.fallbackChain));
    const outputContext = {
      loadedAt: firstText(meta.loadedAt, raw.loadedAt),
      cacheHit: Boolean(meta.cacheHit || raw.cacheHit),
      isFallback: Boolean(meta.isFallback || raw.isFallback),
      fallbackChain,
      errorSummary: meta.errorSummary || raw.errorSummary,
    };
    const preview = normalizeApplyPreview(raw.preview || raw.apply_preview || raw.applyPreview || raw.candidate_apply_previews || raw.candidateApplyPreviews, outputContext);
    const status = normalizeTaskStatus(raw.status, {
      hasApplyPreview: preview.items.length > 0,
      requiresManualConfirm: preview.requiresManualConfirm,
      previewStatus: preview.status,
      executionStatus: raw.execution && raw.execution.status,
    });
    const normalizedResult = normalizeResult(raw.result);
    const batchDisplay = normalizeBatchDisplay(raw, normalizedResult);
    const result = Object.assign(resultViewFromSafeResult(normalizedResult), {
      outputSummary: normalizeTaskOutputs(raw, outputContext),
      batchDisplay,
    });
    const selectedPreviewId = firstText(raw.selectedPreviewId, raw.selected_preview_id, preview.selectedPreviewId);
    const businessTaskFields = normalizeBusinessTaskFields(raw, { preview, result });
    const analysis = mergeBusinessTaskFieldsIntoAnalysis(normalizeAnalysis(raw.analysis, status), businessTaskFields);
    const workflowStory = normalizeWorkflowStory(raw.workflow_story || raw.workflowStory, { businessTaskFields, preview, result });
    const manualGateState = normalizeManualGateState(raw.manual_gate || raw.manualGate);
    const realRunDisplay = normalizeRealRunDisplay(raw.real_run_display || raw.realRunDisplay, {
      result,
      execution: raw.execution || {},
      manualGateState,
    });
    const lightweightDisplay = normalizeLightweightDisplay(raw, {
      status,
      result,
      businessTaskFields,
    });

    return {
      taskId: firstText(raw.taskId, raw.task_id, raw.id, "mock_task_001"),
      title: firstText(raw.title, raw.name, "\u539f\u521b\u5e7f\u544a\u7d20\u6750\u751f\u6210\u4efb\u52a1"),
      mode: raw.mode === "video" ? "video" : "image",
      status,
      prompt: firstText(raw.prompt, raw.raw_input, raw.rawInput),
      referenceImages: clone(coerceArray(raw.referenceImages || raw.reference_images)),
      options: Object.assign({}, DEFAULT_OPTIONS, raw.options || {}),
      createdAt: firstText(raw.createdAt, raw.created_at, nowIso()),
      updatedAt: firstText(raw.updatedAt, raw.updated_at, nowIso()),
      selectedPreviewId,
      composer: Object.assign({
        mode: "create",
        draftPrompt: "",
        preserveReferences: true,
        preserveOptions: true,
      }, raw.composer || {}),
      cancellation: Object.assign({
        canCancel: status === "running",
      }, raw.cancellation || {}),
      analysis,
      businessTaskFields,
      lightweightDisplay,
      workflowStory,
      preview: {
        status: preview.status,
        selectedPreviewId,
        items: preview.items,
        errorMessage: preview.errorMessage,
      },
      manualGateState,
      realRunDisplay,
      approval: normalizeApproval(raw, status, preview),
      execution: normalizeExecution(raw, status),
      result,
      failureReview: normalizeFailureReview(raw.failure_review || raw.failureReview, {
        status,
        result,
        preview,
        fallbackChain,
        isFallback: Boolean(meta.isFallback || raw.isFallback),
        errorSummary: meta.errorSummary,
      }),
      dataSource: meta.dataSource || raw.dataSource || "unknown",
      isFallback: Boolean(meta.isFallback || raw.isFallback),
      fallbackChain,
      loadedAt: firstText(meta.loadedAt, raw.loadedAt, nowIso()),
      cacheHit: Boolean(meta.cacheHit || raw.cacheHit),
      errorSummary: meta.errorSummary ? clone(meta.errorSummary) : undefined,
    };
  }

  function normalizeRecentTask(raw, meta = {}) {
    const status = normalizeTaskStatus(raw.status, raw);
    const outputCount = Number(raw.output_count || raw.outputCount || raw.total_items || raw.totalItems || 0);
    const retryableCount = Number(raw.retryable_count || raw.retryableCount || 0);
    const manualReviewCount = Number(raw.manual_review_count || raw.manualReviewCount || 0);
    return {
      id: firstText(raw.id, raw.taskId, raw.task_id),
      title: firstText(raw.title, raw.prompt, raw.raw_input, "\u672a\u547d\u540d\u4efb\u52a1"),
      prompt: firstText(raw.prompt, raw.raw_input, raw.rawInput),
      taskType: firstText(raw.task_type, raw.taskType),
      shortTaskSummary: safeBusinessText(firstText(
        raw.short_task_summary,
        raw.shortTaskSummary,
        raw.batch_summary,
        raw.batchSummary,
        raw.result_description,
        raw.resultDescription,
        raw.output_description,
        raw.outputDescription,
        raw.prompt_summary,
        raw.promptSummary,
      )),
      mode: raw.mode === "video" ? "video" : "image",
      status,
      statusLabel: firstText(raw.statusLabel, raw.status_label, status),
      thumbnailUrl: firstText(raw.thumbnailUrl, raw.thumbnail_url),
      realRun: Boolean(raw.real_run || raw.realRun),
      outputCount: Number.isFinite(outputCount) && outputCount > 0 ? outputCount : 0,
      batchStatus: firstText(raw.batch_status, raw.batchStatus),
      totalItems: Number(raw.total_items || raw.totalItems || 0),
      successCount: Number(raw.success_count || raw.successCount || 0),
      failedCount: Number(raw.failed_count || raw.failedCount || 0),
      retryableCount: Number.isFinite(retryableCount) && retryableCount > 0 ? retryableCount : 0,
      manualReviewCount: Number.isFinite(manualReviewCount) && manualReviewCount > 0 ? manualReviewCount : 0,
      rerunSupported: Boolean(raw.rerun_supported || raw.rerunSupported || raw.rerun_policy?.supported),
      manualGateConfirmed: Boolean(raw.manual_gate_confirmed || raw.manualGateConfirmed),
      createdAt: firstText(raw.createdAt, raw.created_at),
      updatedAt: firstText(raw.updatedAt, raw.updated_at, raw.createdAt, raw.created_at),
      dataSource: meta.dataSource || raw.dataSource || "unknown",
      isFallback: Boolean(meta.isFallback || raw.isFallback),
      fallbackChain: clone(coerceArray(meta.fallbackChain || raw.fallbackChain)),
      loadedAt: firstText(meta.loadedAt, raw.loadedAt, nowIso()),
      cacheHit: Boolean(meta.cacheHit || raw.cacheHit),
      errorSummary: meta.errorSummary ? clone(meta.errorSummary) : undefined,
    };
  }

  function sortByUpdatedAt(a, b) {
    return String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
  }

  const mockSource = {
    loadRecentTasks() {
      return [
        {
          id: "mock_task_001",
          title: "\u539f\u521b\u5e7f\u544a\u7d20\u6750\u751f\u6210\u4efb\u52a1",
          prompt: "\u751f\u6210\u4e00\u7ec4\u9ad8\u7aef\u539f\u521b\u5e7f\u544a\u7d20\u6750\uff0c\u6839\u636e\u5f53\u524d prompt \u89c4\u5212\u4e3b\u4f53\u3001\u573a\u666f\u548c\u753b\u5e45\uff0c9:16 \u7ad6\u7248\u3002",
          status: "waiting_approval",
          statusLabel: "\u7b49\u5f85\u786e\u8ba4",
          mode: "image",
          createdAt: "2026-06-03T09:00:00.000Z",
          updatedAt: "2026-06-03T09:30:00.000Z",
        },
        {
          id: "mock_task_002",
          title: "\u8fd0\u52a8\u54c1\u724c\u6237\u5916\u5e7f\u544a\u56fe",
          status: "running",
          statusLabel: "\u8fdb\u884c\u4e2d",
          mode: "image",
          createdAt: "2026-06-03T08:00:00.000Z",
          updatedAt: "2026-06-03T08:40:00.000Z",
        },
        {
          id: "mock_task_003",
          title: "\u4ea7\u54c1\u53d1\u5e03\u4e3b\u89c6\u89c9",
          status: "succeeded",
          statusLabel: "\u5df2\u5b8c\u6210",
          mode: "image",
          createdAt: "2026-06-02T16:00:00.000Z",
          updatedAt: "2026-06-02T17:20:00.000Z",
        },
        {
          id: "mock_task_004",
          title: "\u8f7b\u5962\u9999\u6c1b\u5e7f\u544a\u56fe",
          status: "draft",
          statusLabel: "\u8349\u7a3f",
          mode: "image",
          createdAt: "2026-06-02T10:00:00.000Z",
          updatedAt: "2026-06-02T10:30:00.000Z",
        },
        {
          id: "mock_task_005",
          title: "\u8fd0\u52a8\u54c1\u724cKV\u8bbe\u8ba1",
          status: "waiting_approval",
          statusLabel: "\u7b49\u5f85\u786e\u8ba4",
          mode: "image",
          createdAt: "2026-06-01T14:00:00.000Z",
          updatedAt: "2026-06-01T15:00:00.000Z",
        },
      ];
    },

    loadTaskWorkflow(taskId) {
      const previews = createMockPreviewItems(1);
      return {
        taskId: taskId || "mock_task_001",
        title: "\u539f\u521b\u5e7f\u544a\u7d20\u6750\u751f\u6210\u4efb\u52a1",
        mode: "image",
        status: "waiting_approval",
        prompt: "\u751f\u6210\u4e00\u7ec4\u9ad8\u7aef\u539f\u521b\u5e7f\u544a\u7d20\u6750\uff0c\u6839\u636e\u5f53\u524d prompt \u89c4\u5212\u4e3b\u4f53\u3001\u573a\u666f\u548c\u753b\u5e45\uff0c9:16 \u7ad6\u7248\u3002",
        referenceImages: [],
        options: clone(DEFAULT_OPTIONS),
        createdAt: nowIso(),
        updatedAt: nowIso(),
        selectedPreviewId: previews[0].id,
        composer: {
          mode: "create",
          draftPrompt: "",
          preserveReferences: true,
          preserveOptions: true,
        },
        cancellation: {
          canCancel: false,
        },
        analysis: {
          status: "done",
          intentSummary: "\u751f\u6210\u4e00\u7ec4\u4e2d\u6027\u539f\u521b\u5e7f\u544a\u7d20\u6750\uff0c\u5f3a\u8c03\u6e05\u6670\u4e3b\u4f53\u3001\u5408\u9002\u573a\u666f\u3001\u5546\u4e1a\u8d28\u611f\u548c\u753b\u5e45\u6bd4\u4f8b\u3002",
          referenceSummary: "\u5f53\u524d\u6837\u672c\u4efb\u52a1\u672a\u63d0\u4f9b\u771f\u5b9e\u53c2\u8003\u56fe\uff0c\u7cfb\u7edf\u6839\u636e\u81ea\u7136\u8bed\u8a00 prompt \u751f\u6210\u6267\u884c\u9884\u89c8\u3002\u8be5\u6837\u672c\u4e3a\u4e2d\u6027\u6f14\u793a\u6570\u636e\uff0c\u4e0d\u5305\u542b\u771f\u5b9e\u54c1\u724c\u6216\u5ba2\u6237\u5408\u4f5c\u6697\u793a\u3002",
          lockedElements: [
            "\u4e3b\u4f53\uff1a\u539f\u521b\u5e7f\u544a\u4e3b\u4f53",
            "\u573a\u666f\uff1a\u7531\u5f53\u524d prompt \u51b3\u5b9a",
            "\u753b\u5e45\uff1a\u6cbf\u7528\u5f53\u524d\u6bd4\u4f8b\u8bbe\u7f6e",
            "\u98ce\u683c\uff1a\u5546\u4e1a\u5e7f\u544a\u7d20\u6750",
            "\u6bd4\u4f8b\uff1a9:16 \u7ad6\u7248",
          ],
        },
        preview: {
          status: "ready",
          selectedPreviewId: previews[0].id,
          items: previews,
          requiresManualConfirm: true,
        },
        approval: {
          required: true,
          status: "waiting",
        },
        execution: {
          status: "idle",
          progress: 0,
          message: "\u7b49\u5f85\u4eba\u5de5\u786e\u8ba4",
        },
        manual_gate: {
          status: "pending",
          mode: "preview",
          scope: "single_image",
          output_count: 1,
          note: "\u7b49\u5f85\u786e\u8ba4",
        },
        result: {
          status: "empty",
          items: [],
        },
      };
    },
  };

  const apiSource = {
    readOnlyRoutes: READ_ONLY_ROUTES,
    async loadRecentTasks() {
      return await fetchJsonReadOnly(buildApiRecentTasksUrl(), { timeoutMs: 5000 });
    },
    async loadTaskWorkflow(taskId) {
      return await fetchJsonReadOnly(buildApiTaskUrl(taskId || DEFAULT_TASK_ID), { timeoutMs: 5000 });
    },
  };

  const staticJsonSource = {
    async loadRecentTasks() {
      return await fetchJsonReadOnly(buildRecentTasksUrl(), { timeoutMs: 5000 });
    },
    async loadTaskWorkflow(taskId) {
      return await fetchJsonReadOnly(buildTaskUrl(taskId || DEFAULT_TASK_ID), { timeoutMs: 5000 });
    },
  };

  function activeSource() {
    if (DATA_SOURCE_MODE === "api_readonly") return apiSource;
    if (DATA_SOURCE_MODE === "static_json") return staticJsonSource;
    return mockSource;
  }

  function activeSourceName() {
    if (DATA_SOURCE_MODE === "static_json") return "static_json";
    if (DATA_SOURCE_MODE === "api_readonly") return "api_readonly";
    return "mock";
  }

  async function loadRecentTasks(options = {}) {
    const source = activeSource();
    const sourceName = activeSourceName();
    const forceRefresh = Boolean(options.forceRefresh);
    const cacheKey = "recentTasks";
    const cachedTasks = forceRefresh ? null : getCachedValue(cacheKey);
    if (cachedTasks) return cachedTasks;

    const loadedAt = nowIso();
    const fallbackChain = [];
    let errorSummary = null;

    function normalizeRecentTaskList(rawTasks, meta) {
      return rawTasks
        .map((task) => normalizeRecentTask(task, meta))
        .sort(sortByUpdatedAt);
    }

    function finishRecentTasks(tasks) {
      setCachedValue(cacheKey, tasks, RECENT_TASKS_CACHE_TTL_MS);
      return tasks;
    }

    if (sourceName === "api_readonly") {
      const apiUrl = buildApiRecentTasksUrl();
      try {
        const rawTasks = await apiSource.loadRecentTasks();
        if (!Array.isArray(rawTasks)) {
          throw new Error("api_readonly recent tasks unavailable");
        }
        console.info("[HermesWorkflowDataAdapter] loaded recent tasks from api_readonly");
        return finishRecentTasks(normalizeRecentTaskList(rawTasks, {
          dataSource: "api_readonly",
          isFallback: false,
          fallbackChain: ["api_readonly_success"],
          loadedAt,
          cacheHit: false,
        }));
      } catch (apiError) {
        errorSummary = createSafeErrorSummary(apiError, {
          source: "api_readonly",
          fallbackTo: "static_json",
        });
        fallbackChain.push("api_readonly_failed");
        console.warn("[HermesWorkflowDataAdapter] api_readonly recent tasks fetch failed; fallback to static_json", {
          source: "api_readonly",
          url: apiUrl,
          fallbackTo: "static_json",
          ...errorSummary,
        });
      }

      const staticUrl = buildRecentTasksUrl();
      try {
        const rawTasks = await staticJsonSource.loadRecentTasks();
        if (!Array.isArray(rawTasks)) {
          throw new Error("static_json recent tasks unavailable");
        }
        console.info("[HermesWorkflowDataAdapter] loaded recent tasks from static_json fallback");
        return finishRecentTasks(normalizeRecentTaskList(rawTasks, {
          dataSource: "static_json",
          isFallback: true,
          fallbackChain: fallbackChain.concat("static_json_success"),
          loadedAt,
          cacheHit: false,
          errorSummary,
        }));
      } catch (staticError) {
        errorSummary = createSafeErrorSummary(staticError, {
          source: "static_json",
          fallbackTo: "mock",
        });
        fallbackChain.push("static_json_failed");
        console.warn("[HermesWorkflowDataAdapter] static_json recent tasks fallback failed; fallback to mock", {
          source: "static_json",
          url: staticUrl,
          fallbackTo: "mock",
          ...errorSummary,
        });
      }

      return finishRecentTasks(normalizeRecentTaskList(mockSource.loadRecentTasks(), {
        dataSource: "mock",
        isFallback: true,
        fallbackChain: fallbackChain.concat("mock_success"),
        loadedAt,
        cacheHit: false,
        errorSummary,
      }));
    }

    try {
      const rawTasks = source.loadRecentTasks && await source.loadRecentTasks();
      if (!Array.isArray(rawTasks)) {
        throw new Error(`${sourceName} recent tasks unavailable`);
      }
      if (sourceName === "static_json") {
        console.info("[HermesWorkflowDataAdapter] loaded recent tasks from static_json");
      }
      return finishRecentTasks(normalizeRecentTaskList(rawTasks, {
        dataSource: sourceName,
        isFallback: false,
        fallbackChain: [`${sourceName}_success`],
        loadedAt,
        cacheHit: false,
      }));
    } catch (error) {
      errorSummary = createSafeErrorSummary(error, {
        source: sourceName,
        fallbackTo: "mock",
      });
      warn(`${sourceName} recent tasks failed; fallback to mock`, errorSummary);
      return finishRecentTasks(normalizeRecentTaskList(mockSource.loadRecentTasks(), {
        dataSource: "mock",
        isFallback: sourceName !== "mock",
        fallbackChain: [`${sourceName}_failed`, "mock_success"],
        loadedAt,
        cacheHit: false,
        errorSummary,
      }));
    }
  }

  async function loadTaskWorkflow(taskId, options = {}) {
    const source = activeSource();
    const sourceName = activeSourceName();
    const requestedTaskId = taskId || DEFAULT_TASK_ID;
    const forceRefresh = Boolean(options.forceRefresh);
    const cacheKey = `task:${requestedTaskId}`;
    const cachedWorkflow = forceRefresh ? null : getCachedValue(cacheKey);
    if (cachedWorkflow) return cachedWorkflow;

    const loadedAt = nowIso();
    const fallbackChain = [];
    let errorSummary = null;

    function finishWorkflow(workflow) {
      setCachedValue(cacheKey, workflow, getCacheTtlForStatus(workflow.status));
      return workflow;
    }

    if (sourceName === "api_readonly") {
      const apiUrl = buildApiTaskUrl(requestedTaskId);
      try {
        const rawTask = await apiSource.loadTaskWorkflow(requestedTaskId);
        if (!rawTask || !isObject(rawTask)) {
          throw new Error("api_readonly task workflow unavailable");
        }
        console.info("[HermesWorkflowDataAdapter] loaded task from api_readonly:", requestedTaskId);
        return finishWorkflow(normalizeToWorkflowViewModel(rawTask, {
          dataSource: "api_readonly",
          isFallback: false,
          fallbackChain: ["api_readonly_success"],
          loadedAt,
          cacheHit: false,
        }));
      } catch (apiError) {
        errorSummary = createSafeErrorSummary(apiError, {
          source: "api_readonly",
          fallbackTo: "static_json",
        });
        fallbackChain.push("api_readonly_failed");
        console.warn("[HermesWorkflowDataAdapter] api_readonly task fetch failed; fallback to static_json", {
          source: "api_readonly",
          taskId: requestedTaskId,
          url: apiUrl,
          fallbackTo: "static_json",
          ...errorSummary,
        });
      }

      const staticUrl = buildTaskUrl(requestedTaskId);
      try {
        const rawTask = await staticJsonSource.loadTaskWorkflow(requestedTaskId);
        if (!rawTask || !isObject(rawTask)) {
          throw new Error("static_json task workflow unavailable");
        }
        console.info("[HermesWorkflowDataAdapter] loaded task from static_json fallback:", requestedTaskId);
        return finishWorkflow(normalizeToWorkflowViewModel(rawTask, {
          dataSource: "static_json",
          isFallback: true,
          fallbackChain: fallbackChain.concat("static_json_success"),
          loadedAt,
          cacheHit: false,
          errorSummary,
        }));
      } catch (staticError) {
        errorSummary = createSafeErrorSummary(staticError, {
          source: "static_json",
          fallbackTo: "mock",
        });
        fallbackChain.push("static_json_failed");
        console.warn("[HermesWorkflowDataAdapter] static_json task fallback failed; fallback to mock", {
          source: "static_json",
          taskId: requestedTaskId,
          url: staticUrl,
          fallbackTo: "mock",
          ...errorSummary,
        });
      }

      return finishWorkflow(normalizeToWorkflowViewModel(mockSource.loadTaskWorkflow(DEFAULT_TASK_ID), {
        dataSource: "mock",
        isFallback: true,
        fallbackChain: fallbackChain.concat("mock_success"),
        loadedAt,
        cacheHit: false,
        errorSummary,
      }));
    }

    try {
      const rawTask = source.loadTaskWorkflow && await source.loadTaskWorkflow(requestedTaskId);
      if (!rawTask || !isObject(rawTask)) {
        throw new Error(`${sourceName} task workflow unavailable`);
      }
      if (sourceName === "static_json") {
        console.info("[HermesWorkflowDataAdapter] loaded task from static_json:", requestedTaskId);
      }
      return finishWorkflow(normalizeToWorkflowViewModel(rawTask, {
        dataSource: sourceName,
        isFallback: false,
        fallbackChain: [`${sourceName}_success`],
        loadedAt,
        cacheHit: false,
      }));
    } catch (error) {
      errorSummary = createSafeErrorSummary(error, {
        source: sourceName,
        fallbackTo: "mock",
      });
      warn(`${sourceName} task workflow failed; fallback to mock`, errorSummary);
      return finishWorkflow(normalizeToWorkflowViewModel(mockSource.loadTaskWorkflow(DEFAULT_TASK_ID), {
        dataSource: "mock",
        isFallback: sourceName !== "mock",
        fallbackChain: [`${sourceName}_failed`, "mock_success"],
        loadedAt,
        cacheHit: false,
        errorSummary,
      }));
    }
  }

  window.HermesWorkflowDataAdapter = Object.freeze({
    DATA_SOURCE_MODE,
    readOnlyRoutes: READ_ONLY_ROUTES,
    loadRecentTasks,
    loadTaskWorkflow,
    createSafeErrorSummary,
    normalizeTaskStatus,
    normalizeApplyPreview,
    normalizeResult,
    sanitizeOutputs,
    normalizeTaskOutputs,
    normalizeBatchDisplay,
    normalizeWorkflowStory,
    normalizeBusinessTaskFields,
    normalizeManualGateState,
    normalizeToWorkflowViewModel,
    fallbackToMock,
    createMockPreviewItems,
    createMockResultItem,
  });
})();
