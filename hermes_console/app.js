const TASK_STATUS = Object.freeze([
  "draft",
  "parsing",
  "preview_ready",
  "waiting_approval",
  "running",
  "succeeded",
  "failed",
  "canceled",
]);

const STATUS_LABELS = {
  draft: "草稿",
  parsing: "解析中",
  preview_ready: "等待确认",
  waiting_approval: "等待确认",
  running: "执行中",
  succeeded: "已完成",
  failed: "失败",
  canceled: "已取消",
};

const elements = {
  recentTaskList: document.getElementById("recentTaskList"),
  taskTitle: document.getElementById("taskTitle"),
  taskPromptSummary: document.getElementById("taskPromptSummary"),
  statusBadge: document.getElementById("statusBadge"),
  executionStatusBadges: document.getElementById("executionStatusBadges"),
  dataSourceBadge: document.getElementById("dataSourceBadge"),
  dataSourceMeta: document.getElementById("dataSourceMeta"),
  workflowTimeline: document.getElementById("workflowTimeline"),
  composerForm: document.getElementById("composerForm"),
  composerPrompt: document.getElementById("composerPrompt"),
  composerModeHint: document.getElementById("composerModeHint"),
  uploadReferenceBtn: document.getElementById("uploadReferenceBtn"),
  referenceFileInput: document.getElementById("referenceFileInput"),
  referencePreviewList: document.getElementById("referencePreviewList"),
  dropZone: document.getElementById("dropZone"),
  modelSelector: document.getElementById("modelSelector"),
  aspectRatioSelector: document.getElementById("aspectRatioSelector"),
  mockAnalysisFailedBtn: document.getElementById("mockAnalysisFailedBtn"),
  mockPreviewFailedBtn: document.getElementById("mockPreviewFailedBtn"),
  refreshDataBtn: document.getElementById("refreshDataBtn"),
  resetMockBtn: document.getElementById("resetMockBtn"),
  newTaskNav: document.getElementById("newTaskNav"),
  previewLightbox: document.getElementById("previewLightbox"),
  lightboxImage: document.getElementById("lightboxImage"),
  lightboxTitle: document.getElementById("lightboxTitle"),
  lightboxCounter: document.getElementById("lightboxCounter"),
  lightboxPrevBtn: document.getElementById("lightboxPrevBtn"),
  lightboxNextBtn: document.getElementById("lightboxNextBtn"),
};

const workflowDataAdapter = window.HermesWorkflowDataAdapter;

if (!workflowDataAdapter) {
  throw new Error("HermesWorkflowDataAdapter is required before app.js");
}

const DEFAULT_TASK_ID = "phase20e3g_feishu_latest";

let recentTasks = [];

let parsingTimer = null;
let progressTimer = null;
let previewRevision = 1;
let lightboxState = { open: false, items: [], index: 0, title: "" };
let latestTaskRequestSeq = 0;
let latestRecentRequestSeq = 0;
let latestRefreshSeq = 0;
let isRefreshing = false;
let isManualGateConfirming = false;
let manualGateConfirmError = "";
let isSingleImageRunning = false;
let singleImageRunError = "";

function previewItems(revision = 1) {
  return workflowDataAdapter.createMockPreviewItems(revision);
}

function resultItemFromPreview(item) {
  return workflowDataAdapter.createMockResultItem(item);
}

async function createInitialViewModel(options = {}) {
  return await workflowDataAdapter.loadTaskWorkflow(DEFAULT_TASK_ID, options);
}

let viewModel = null;

function clearTimers() {
  if (parsingTimer) {
    clearTimeout(parsingTimer);
    parsingTimer = null;
  }
  if (progressTimer) {
    clearInterval(progressTimer);
    progressTimer = null;
  }
}

function updateTimestamp() {
  viewModel.updatedAt = new Date().toISOString();
}

function statusClass(status) {
  if (["draft", "parsing", "preview_ready"].includes(status)) return status;
  if (status === "waiting_approval") return "preview_ready";
  return status;
}

function setStatus(status) {
  if (!TASK_STATUS.includes(status)) return;
  viewModel.status = status;
  updateTimestamp();
}

function escapeText(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  })[char]);
}

function render() {
  if (!viewModel) return;
  renderRecentTasks();
  renderHeader();
  renderComposer();
  renderTimeline();
}

function dataSourceLabel(model) {
  if (!model) return "加载中";
  const source = model.dataSource || "unknown";
  const sourceLabel = dataSourceName(source);
  const suffix = model.cacheHit ? " · 缓存" : model.isFallback ? " · 回退" : "";
  return `${sourceLabel}${suffix}`;
}

function dataSourceName(source) {
  if (source === "latest_feishu_task") return "Feishu Latest";
  if (source === "api_readonly") return "API";
  if (source === "static_json") return "静态 JSON";
  if (source === "mock") return "模拟数据";
  return source || "未知";
}

function displayStatusLabel(status, fallback = "") {
  const normalized = String(status || fallback || "").toLowerCase();
  if (STATUS_LABELS[normalized]) return STATUS_LABELS[normalized];
  if (fallback === "Draft") return STATUS_LABELS.draft;
  return fallback || status || "未知状态";
}

function executionStatusCopy(model) {
  const status = String(model && model.status ? model.status : "").toLowerCase();
  const gateConfirmed = Boolean(model && model.manualGateState && model.manualGateState.isConfirmed);
  const reviewStatus = String(model && model.failureReview && model.failureReview.status
    ? model.failureReview.status
    : "").toLowerCase();
  const hasFailure = status === "failed"
    || reviewStatus === "failed"
    || reviewStatus === "needs_review"
    || reviewStatus === "review_required";
  const primary = (() => {
    if (isSingleImageRunning) return "生成中";
    if (hasFailure) return "需复盘";
    if (gateConfirmed) return "等待执行";
    if (status === "succeeded") return "安全输出";
    if (status === "draft") return "草稿";
    return "预览中";
  })();
  const badges = [];

  if (gateConfirmed) {
    badges.push({ className: "confirm", label: isSingleImageRunning ? "生成中" : "已确认" });
  } else if (status === "waiting_approval" || status === "preview_ready") {
    badges.push({ className: "confirm", label: "需确认" });
  }
  if (hasFailure) {
    badges.push({ className: "review", label: "仅复盘" });
  } else {
    badges.push({ className: "safe", label: "安全展示" });
  }
  badges.push({ className: "preview", label: "只读预览" });

  return { primary, badges: badges.slice(0, 3) };
}

function cacheStateLabel(cacheHit) {
  return cacheHit ? "命中（cacheHit）" : "最新";
}

function fallbackStateLabel(isFallback) {
  return isFallback ? "已回退" : "未回退";
}

function outputStatusLabel(status) {
  const normalized = String(status || "").toLowerCase();
  const labels = {
    ready: "已加载",
    succeeded: "已加载",
    preview_created: "预览已创建",
    waiting_approval: "等待确认",
    empty: "暂无输出",
    failed: "需要检查",
  };
  return labels[normalized] || displayStatusLabel(normalized, "已加载");
}

function errorSummaryLabel(summary) {
  if (!summary || typeof summary !== "object") return "无错误摘要";
  const errorName = summary.errorName || summary.error_name || "";
  const errorMessage = summary.errorMessage || summary.error_message || "";
  const source = summary.source ? `来源：${summary.source}` : "";
  const fallbackTo = summary.fallbackTo || summary.fallback_to ? `回退到：${summary.fallbackTo || summary.fallback_to}` : "";
  return [
    errorName && errorMessage ? `${errorName}：${errorMessage}` : errorName || errorMessage,
    source,
    fallbackTo,
  ].filter(Boolean).join(" / ") || "无错误摘要";
}

function outputLabel(label) {
  const normalized = String(label || "").toLowerCase();
  const labels = {
    output: "输出",
    outputs: "生成结果",
    images: "图片",
    image: "图片",
    image_path: "图片路径",
    image_url: "图片链接",
    preview_image: "预览图",
    thumbnail: "缩略图",
    video_path: "视频路径",
    video_url: "视频链接",
    files: "文件",
    artifacts: "产物",
  };
  return labels[normalized] || label || "输出";
}

function lightboxDisplayTitle(item, fallbackTitle) {
  const title = String(item && item.title ? item.title : fallbackTitle || "").trim();
  const previewMatch = title.match(/^Apply Preview\s*(\d*)$/i);
  if (previewMatch) {
    return previewMatch[1] ? `执行预览 ${previewMatch[1]}` : "执行预览";
  }
  return title || "预览";
}

function displayModel(value) {
  const model = String(value || "").trim();
  if (!model || /^Hermes\b/i.test(model)) return "GPT Image 2.0";
  return model;
}

function formatLoadedAt(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function isSafeThumbnailUrl(value) {
  const text = String(value || "").trim();
  if (!text) return false;
  if (/^[a-zA-Z]:[\\/]/.test(text)) return false;
  if (text.startsWith("\\\\")) return false;
  if (text.includes("..")) return false;
  return /^data:image\//.test(text) || /^https?:\/\//.test(text) || /^[./\w-].*\.(png|jpe?g|webp|gif)$/i.test(text);
}

function recentTaskThumbnailHtml(task) {
  const thumbnailUrl = task && task.thumbnailUrl;
  if (isSafeThumbnailUrl(thumbnailUrl)) {
    return `
      <div class="recent-thumb">
        <img src="${escapeText(thumbnailUrl)}" alt="" />
      </div>
    `;
  }
  return `<div class="recent-thumb placeholder" aria-hidden="true">${task && task.mode === "video" ? "V" : "I"}</div>`;
}

function sourceMetaHtml(model) {
  if (!model) return "";
  const fallbackChain = Array.isArray(model.fallbackChain) ? model.fallbackChain : [];
  const chainText = fallbackChain.length ? fallbackChain.join(" > ") : "-";
  return `
    <div class="source-meta-grid">
      <span><strong>数据源</strong>${escapeText(dataSourceName(model.dataSource))}</span>
      <span><strong>回退</strong>${escapeText(fallbackStateLabel(model.isFallback))}</span>
      <span><strong>缓存</strong>${escapeText(cacheStateLabel(model.cacheHit))}</span>
      <span><strong>加载时间</strong>${escapeText(formatLoadedAt(model.loadedAt))}</span>
      <span class="source-chain"><strong>回退链路（fallbackChain）</strong>${escapeText(chainText)}</span>
    </div>
  `;
}

function updateDataSourceBadge() {
  if (!elements.dataSourceBadge) return;
  elements.dataSourceBadge.textContent = dataSourceLabel(viewModel);
  elements.dataSourceBadge.classList.toggle("fallback", Boolean(viewModel && viewModel.isFallback));
  elements.dataSourceBadge.classList.toggle("cached", Boolean(viewModel && viewModel.cacheHit));
  if (elements.dataSourceMeta) {
    elements.dataSourceMeta.innerHTML = sourceMetaHtml(viewModel);
  }
}

function setRefreshing(refreshing) {
  isRefreshing = refreshing;
  if (!elements.refreshDataBtn) return;
  elements.refreshDataBtn.disabled = refreshing;
  elements.refreshDataBtn.classList.toggle("refreshing", refreshing);
  elements.refreshDataBtn.textContent = refreshing ? "正在刷新..." : "刷新数据";
}

async function loadTaskWorkflowForUi(taskId = DEFAULT_TASK_ID, options = {}) {
  const requestSeq = ++latestTaskRequestSeq;
  const workflow = await workflowDataAdapter.loadTaskWorkflow(taskId, options);

  if (requestSeq !== latestTaskRequestSeq) {
    console.debug("[HermesConsole] ignore stale task response", {
      requestSeq,
      latestTaskRequestSeq,
    });
    return null;
  }

  viewModel = workflow;
  manualGateConfirmError = "";
  singleImageRunError = "";
  render();
  return workflow;
}

async function loadRecentTasksForUi(options = {}) {
  const requestSeq = ++latestRecentRequestSeq;
  const tasks = await workflowDataAdapter.loadRecentTasks(options);

  if (requestSeq !== latestRecentRequestSeq) {
    console.debug("[HermesConsole] ignore stale recent tasks response", {
      requestSeq,
      latestRecentRequestSeq,
    });
    return null;
  }

  recentTasks = tasks;
  renderRecentTasks();
  return tasks;
}

async function refreshReadOnlyData() {
  const refreshSeq = ++latestRefreshSeq;
  const taskId = viewModel && viewModel.taskId ? viewModel.taskId : DEFAULT_TASK_ID;
  setRefreshing(true);
  try {
    await Promise.all([
      loadTaskWorkflowForUi(taskId, { forceRefresh: true }),
      loadRecentTasksForUi({ forceRefresh: true }),
    ]);
  } finally {
    if (refreshSeq === latestRefreshSeq) {
      setRefreshing(false);
    }
  }
}

function renderRecentTasks() {
  if (!recentTasks.length) {
    elements.recentTaskList.innerHTML = `<p class="empty-note compact">暂无最近任务</p>`;
    return;
  }

  const activeTaskId = viewModel && viewModel.taskId ? viewModel.taskId : "";
  elements.recentTaskList.innerHTML = recentTasks.map((task, index) => `
    <article class="recent-card ${task.id === activeTaskId || (!activeTaskId && index === 0) ? "active" : ""}" data-task-id="${escapeText(task.id)}" tabindex="0">
      <div class="recent-card-layout">
        ${recentTaskThumbnailHtml(task)}
        <div class="recent-copy">
          <div class="recent-title">${escapeText(task.title)}</div>
          <div class="recent-meta-row">
            <span class="mini-status ${statusClass(task.status)}">${escapeText(displayStatusLabel(task.status, task.statusLabel))}</span>
            ${task.outputCount ? `<span>${escapeText(task.mode === "video" ? `${task.outputCount} 个视频` : `${task.outputCount} 张图片`)}</span>` : ""}
          </div>
        </div>
      </div>
    </article>
  `).join("");
}

function renderHeader() {
  const lightweight = lightweightTaskDisplay();
  elements.taskTitle.textContent = viewModel.title;
  elements.taskPromptSummary.textContent = lightweight.taskLine;
  elements.statusBadge.textContent = lightweight.statusLabel;
  elements.statusBadge.className = `status-badge ${statusClass(viewModel.status)}`;
  if (elements.executionStatusBadges) {
    elements.executionStatusBadges.hidden = true;
    elements.executionStatusBadges.replaceChildren();
  }
  if (elements.dataSourceBadge) elements.dataSourceBadge.hidden = false;
  if (elements.dataSourceMeta) elements.dataSourceMeta.hidden = true;
  updateDataSourceBadge();
}

function renderComposer() {
  elements.composerPrompt.value = viewModel.composer.draftPrompt;
  elements.composerPrompt.placeholder = "描述你想生成的广告素材，例如主体、场景、风格和画幅比例。";
  elements.modelSelector.value = displayModel(viewModel.options.model);
  if (!elements.modelSelector.value) {
    elements.modelSelector.value = "GPT Image 2.0";
  }
  elements.aspectRatioSelector.value = viewModel.options.aspectRatio;

  if (viewModel.composer.mode === "revise") {
    elements.composerModeHint.hidden = false;
    elements.composerModeHint.textContent = "正在修改当前任务，提交后将更新执行预览。";
  } else {
    elements.composerModeHint.hidden = true;
    elements.composerModeHint.textContent = "";
  }

  elements.referencePreviewList.classList.toggle("has-items", viewModel.referenceImages.length > 0);
  elements.referencePreviewList.innerHTML = viewModel.referenceImages.map((item) => `
    <div class="reference-thumb" title="${escapeText(item.name)}">
      <img src="${item.url}" alt="${escapeText(item.name)}" />
      <button class="remove-reference" type="button" data-reference-id="${item.id}" aria-label="移除参考图">×</button>
    </div>
  `).join("");
}

function firstDisplayText(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function displayPromptExcerpt(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  return text.length > 72 ? `${text.slice(0, 69)}...` : text;
}

function isVideoTask() {
  return viewModel && viewModel.mode === "video";
}

function aspectRatioValue() {
  const lightweight = viewModel && viewModel.lightweightDisplay ? viewModel.lightweightDisplay : {};
  return firstDisplayText(
    lightweight.aspectRatio,
    viewModel && viewModel.options && viewModel.options.aspectRatio,
    viewModel && viewModel.businessTaskFields && viewModel.businessTaskFields.outputAspectRatio
  );
}

function orientationText(aspectRatio) {
  const ratio = String(aspectRatio || "").trim();
  if (!ratio) return "";
  const parts = ratio.split(":").map((part) => Number(part));
  if (parts.length === 2 && parts.every((part) => Number.isFinite(part) && part > 0)) {
    return parts[0] < parts[1] ? "竖版" : parts[0] > parts[1] ? "横版" : "方图";
  }
  if (ratio.includes("竖")) return "竖版";
  if (ratio.includes("横")) return "横版";
  return "";
}

function durationSecondsValue() {
  const lightweight = viewModel && viewModel.lightweightDisplay ? viewModel.lightweightDisplay : {};
  const duration = Number(lightweight.durationSeconds || viewModel && viewModel.durationSeconds || 0);
  return Number.isFinite(duration) && duration > 0 ? duration : 0;
}

function safeOutputSources() {
  const outputSummary = viewModel && viewModel.result && viewModel.result.outputSummary ? viewModel.result.outputSummary : {};
  return [
    outputSummary.safeOutputs,
    viewModel && viewModel.result && viewModel.result.outputs,
  ].filter(Boolean);
}

function imageOutputCount() {
  if (viewModel && viewModel.result && Array.isArray(viewModel.result.items) && viewModel.result.items.length) {
    return viewModel.result.items.length;
  }
  return safeOutputSources()
    .flatMap((outputs) => collectOutputEntries(outputs || {}))
    .filter((entry) => isImageOutput(entry.value))
    .length;
}

function videoOutputEntries() {
  const entries = [];
  for (const outputs of safeOutputSources()) {
    for (const entry of collectOutputEntries(outputs || {})) {
      const value = String(entry.value || "").trim();
      if (/^(safe|placeholder):\/\//.test(value) || /^https?:\/\//.test(value) || /^data:video\//.test(value) || /\.mp4(\?|$)/i.test(value)) {
        entries.push({ label: entry.label, value });
      }
    }
  }
  return entries.filter((entry, index, list) => list.findIndex((item) => item.value === entry.value) === index);
}

function webTaskUrlValue() {
  const lightweight = viewModel && viewModel.lightweightDisplay ? viewModel.lightweightDisplay : {};
  const outputSummary = viewModel && viewModel.result && viewModel.result.outputSummary ? viewModel.result.outputSummary : {};
  const statusInfo = outputSummary.statusInfo || outputSummary.status_info || {};
  return firstDisplayText(
    lightweight.webTaskUrl,
    statusInfo.web_task_url,
    statusInfo.webTaskUrl,
    viewModel && viewModel.webTaskUrl
  );
}

function imageResultCountFromDisplay(display = {}) {
  const count = Number(display && display.imageCount);
  return Number.isFinite(count) ? count : imageOutputCount();
}

function hasDisplayImageResult(display = {}) {
  return imageResultCountFromDisplay(display) > 0;
}

function isPreviewStateAwaitingImageResult(display = {}) {
  if (isVideoTask()) return false;
  const status = String(viewModel && viewModel.status || "").toLowerCase();
  const approvalStatus = String(viewModel && viewModel.approval && viewModel.approval.status || "").toLowerCase();
  const resultStatus = String(viewModel && viewModel.result && viewModel.result.status || "").toLowerCase();
  const waitingForApproval = status === "waiting_approval"
    || status === "preview_ready"
    || approvalStatus === "waiting";
  const resultReady = resultStatus === "ready" || resultStatus === "succeeded";
  return waitingForApproval && !resultReady && !hasDisplayImageResult(display);
}

function taskSummaryText() {
  const lightweight = viewModel && viewModel.lightweightDisplay ? viewModel.lightweightDisplay : {};
  const result = viewModel && viewModel.result ? viewModel.result : {};
  const business = viewModel && viewModel.businessTaskFields ? viewModel.businessTaskFields : {};
  const fallback = isVideoTask() ? "视频已生成完毕。" : "图片已生成完毕。";
  if (isPreviewStateAwaitingImageResult()) return "已生成任务预览，等待人工确认。";
  return firstDisplayText(
    lightweight.resultDescription,
    lightweight.outputDescription,
    lightweight.shortTaskSummary,
    lightweight.taskSummary,
    lightweight.safeSummary,
    lightweight.promptSummary,
    result.summary,
    result.message,
    business.executionSummary,
    displayPromptExcerpt(viewModel && viewModel.prompt),
    fallback
  ) || fallback;
}

function taskLineText() {
  const ratio = aspectRatioValue();
  const orientation = orientationText(ratio);
  if (isVideoTask()) {
    const duration = durationSecondsValue();
    if (duration && ratio) return `根据自然语言需求生成 ${duration} 秒 ${ratio} ${orientation ? `${orientation}` : ""}短视频。`;
    if (ratio) return `根据自然语言需求生成 ${ratio} ${orientation ? `${orientation}` : ""}短视频。`;
    if (duration) return `根据自然语言需求生成 ${duration} 秒短视频。`;
    return "根据自然语言需求生成短视频。";
  }
  if (ratio) return `根据自然语言需求生成 ${ratio} ${orientation ? `${orientation}` : ""}广告素材。`;
  return "根据自然语言需求生成广告素材。";
}

function lightweightStatusLabel() {
  const lightweight = viewModel && viewModel.lightweightDisplay ? viewModel.lightweightDisplay : {};
  const status = String(viewModel && viewModel.status || "").toLowerCase();
  const resultStatus = String(viewModel && viewModel.result && viewModel.result.status || "").toLowerCase();
  const manualWebSucceeded = String(lightweight.manualWebStatus || "").toLowerCase() === "succeeded";
  if (isVideoTask() && manualWebSucceeded && !lightweight.completedVideoLinkObtainedByHermes) {
    return "网页端已生成成功，直连链接待解析";
  }
  if (status === "failed" || resultStatus === "failed") return "生成失败";
  if (status === "running" || resultStatus === "running") return "生成中";
  if (status === "succeeded" || resultStatus === "ready" || resultStatus === "succeeded") return "已完成";
  if (status === "waiting_approval" || status === "preview_ready") return "等待确认";
  if (status === "draft") return "草稿";
  return displayStatusLabel(status, "处理中");
}

function lightweightTaskDisplay() {
  const ratio = aspectRatioValue();
  const duration = durationSecondsValue();
  const images = imageOutputCount();
  const videoEntries = videoOutputEntries();
  const webTaskUrl = webTaskUrlValue();
  const lightweight = viewModel && viewModel.lightweightDisplay ? viewModel.lightweightDisplay : {};
  const manualWebSucceeded = String(lightweight.manualWebStatus || "").toLowerCase() === "succeeded";
  return {
    taskLine: taskLineText(),
    statusLabel: lightweightStatusLabel(),
    summary: taskSummaryText(),
    aspectRatio: ratio,
    durationSeconds: duration,
    imageCount: images,
    videoEntries,
    webTaskUrl,
    manualWebSucceeded,
    completedVideoLink: Boolean(lightweight.completedVideoLinkObtainedByHermes || videoEntries.length),
    parserPending: Boolean(lightweight.parserNeedsFixOrExternalLinkOnly || (manualWebSucceeded && !videoEntries.length)),
  };
}

function statusRowsHtml(display) {
  const rows = [`<span><strong>状态：</strong>${escapeText(display.statusLabel)}</span>`];
  if (isVideoTask()) {
    rows.push(`<span><strong>输出：</strong>${escapeText(display.durationSeconds ? `${display.durationSeconds} 秒视频` : "短视频")}</span>`);
    if (display.aspectRatio) rows.push(`<span><strong>视频比例：</strong>${escapeText(display.aspectRatio)}</span>`);
  } else {
    rows.push(`<span><strong>输出：</strong>${escapeText(`${display.imageCount || 0} 张图片`)}</span>`);
    if (display.aspectRatio) rows.push(`<span><strong>图片比例：</strong>${escapeText(display.aspectRatio)}</span>`);
  }
  return `<div class="light-status-grid">${rows.slice(0, 3).join("")}</div>`;
}

function batchDisplayValue() {
  return viewModel && viewModel.result && viewModel.result.batchDisplay
    ? viewModel.result.batchDisplay
    : { isBatch: false, items: [], failedItems: [], retryableItems: [], manualReviewItems: [] };
}

function batchStatusLabel(status) {
  const labels = {
    all_success: "全部成功",
    partial_success: "部分成功",
    failed: "失败",
    running: "运行中",
    skipped: "已跳过",
    created: "已创建",
  };
  const normalized = String(status || "").toLowerCase();
  return labels[normalized] || status || "未知";
}

function batchItemStatusLabel(item) {
  const status = String(item && item.status || "").toLowerCase();
  if (status === "success" || status === "succeeded" || status === "completed" || status === "done") return "成功";
  if (status === "running" || status === "processing" || status === "queued" || status === "pending") return "运行中";
  if (status === "skipped") return "已跳过";
  if (status === "failed" || status === "error" || status === "timeout") {
    if (item.manualReview) return "失败 / 需人工判断";
    if (item.nonRetryable) return "失败 / 不可自动重跑";
    if (item.retryable) return "失败 / 可重跑";
    return "失败";
  }
  return status || "未知";
}

function batchItemBadgeClass(item) {
  const status = String(item && item.status || "").toLowerCase();
  if (item && item.manualReview) return "manual-review";
  if (item && item.retryable) return "retryable";
  if (status === "success" || status === "succeeded" || status === "completed" || status === "done") return "success";
  if (status === "running" || status === "processing" || status === "queued" || status === "pending") return "running";
  if (status === "failed" || status === "error" || status === "timeout") return "failed";
  return "neutral";
}

function batchErrorText(item) {
  const message = firstDisplayText(
    item && item.errorMessage,
    item && item.rawStatus,
    item && item.retryDecision
  );
  if (!message) return "";
  return message.length > 96 ? `${message.slice(0, 93)}...` : message;
}

function batchJsonBlock(value) {
  const text = JSON.stringify(value || {}, null, 2);
  return `<pre class="batch-json">${escapeText(text)}</pre>`;
}

function renderBatchSummary(batch) {
  return `
    <section class="batch-summary-panel" aria-label="批量结果摘要">
      <div class="batch-summary-head">
        <div>
          <div class="section-subtitle">批量结果</div>
          <p>状态：${escapeText(batchStatusLabel(batch.batchStatus))}</p>
        </div>
      </div>
      <div class="batch-metric-grid">
        <span><strong>共</strong>${escapeText(batch.totalItems || 0)} 项</span>
        <span><strong>成功</strong>${escapeText(batch.successCount || 0)}</span>
        <span><strong>失败</strong>${escapeText(batch.failedCount || 0)}</span>
        <span><strong>运行中</strong>${escapeText(batch.runningCount || 0)}</span>
        <span><strong>可重跑</strong>${escapeText(batch.retryableCount || 0)}</span>
        <span><strong>需人工判断</strong>${escapeText(batch.manualReviewCount || 0)}</span>
      </div>
    </section>
  `;
}

function renderBatchRerunHint(batch) {
  if (!batch.hasRerunPolicy && !batch.retryableCount && !batch.manualReviewCount) return "";
  return `
    <div class="batch-rerun-hint">
      <strong>重跑安全提示</strong>
      <span>${escapeText(batch.safetyHint || "自动重跑仅适用于明确可重试项；未知错误需人工判断。")}</span>
    </div>
  `;
}

function renderBatchItemList(batch) {
  const items = Array.isArray(batch.items) ? batch.items : [];
  if (!items.length) return `<p class="empty-note compact">暂无批量 item 状态</p>`;
  const limit = Number(batch.itemLimit || 8);
  const visibleItems = items.slice(0, limit);
  const hiddenCount = Math.max(0, items.length - visibleItems.length);
  return `
    <section class="batch-item-list" aria-label="批量 item 轻量状态">
      <div class="section-subtitle">Item 状态</div>
      ${visibleItems.map((item) => `
        <div class="batch-item-row">
          <span class="batch-item-id">${escapeText(item.itemId)}</span>
          <span class="batch-item-badge ${batchItemBadgeClass(item)}">${escapeText(batchItemStatusLabel(item))}</span>
          <span>输出 ${escapeText(item.outputCount || 0)} 张</span>
          <span>retry_count: ${escapeText(item.retryCount || 0)}</span>
          ${batchErrorText(item) ? `<span class="batch-item-error">${escapeText(batchErrorText(item))}</span>` : ""}
        </div>
      `).join("")}
      ${hiddenCount ? `<p class="empty-note compact">还有 ${escapeText(hiddenCount)} 个 item 未展开显示</p>` : ""}
    </section>
  `;
}

function renderBatchFailedItems(batch) {
  const failedItems = Array.isArray(batch.failedItems) ? batch.failedItems : [];
  if (!failedItems.length) return "";
  return `
    <section class="batch-failed-panel" aria-label="失败项摘要">
      <div class="section-subtitle">失败项</div>
      ${failedItems.map((item) => `
        <div class="batch-failed-row">
          <span class="batch-item-id">${escapeText(item.itemId)}</span>
          <span class="batch-item-badge ${batchItemBadgeClass(item)}">${escapeText(batchItemStatusLabel(item).replace("失败 / ", ""))}</span>
          <span>${escapeText(batchErrorText(item) || "error")}</span>
        </div>
      `).join("")}
    </section>
  `;
}

function renderBatchCollapsedDetails(batch) {
  return `
    <div class="batch-detail-stack">
      <details class="details-panel batch-detail-panel">
        <summary>查看批量详情</summary>
        ${batchJsonBlock({
          batch_status: batch.batchStatus,
          total_items: batch.totalItems,
          success_count: batch.successCount,
          failed_count: batch.failedCount,
          running_count: batch.runningCount,
          retryable_items: batch.retryableItems || [],
          manual_review_items: batch.manualReviewItems || [],
          failed_item_ids: batch.failedItemIds || [],
        })}
      </details>
      <details class="details-panel batch-detail-panel">
        <summary>查看重跑策略</summary>
        ${batchJsonBlock(batch.rerunPolicy || {})}
      </details>
      <details class="details-panel batch-detail-panel">
        <summary>查看语义摘要</summary>
        ${batchJsonBlock(batch.semanticSummary || {})}
      </details>
      <details class="details-panel batch-detail-panel">
        <summary>查看原始 adapter_result</summary>
        ${batchJsonBlock(batch.adapterResult || {})}
      </details>
    </div>
  `;
}

function renderBatchLightweightDisplay(batch) {
  return `
    <div class="batch-result-lite">
      ${renderBatchSummary(batch)}
      ${renderBatchRerunHint(batch)}
      ${renderBatchItemList(batch)}
      ${renderBatchFailedItems(batch)}
      ${renderBatchCollapsedDetails(batch)}
    </div>
  `;
}

function imageResultAreaHtml() {
  const batch = batchDisplayValue();
  if (batch && batch.isBatch) {
    return renderBatchLightweightDisplay(batch);
  }
  if (viewModel.result && Array.isArray(viewModel.result.items) && viewModel.result.items.length) {
    return `
      <div class="result-grid light-result-grid">
        ${viewModel.result.items.map((item, index) => `
          <button class="result-thumb" type="button" data-action="open-result" data-index="${index}" aria-label="打开结果图片">
            <img src="${escapeText(item.url)}" alt="${escapeText(item.title || `结果图片 ${index + 1}`)}" />
            <span class="zoom-icon" aria-hidden="true">↗</span>
          </button>
        `).join("")}
      </div>
    `;
  }
  const emptyText = isPreviewStateAwaitingImageResult({ imageCount: 0 })
    ? "确认执行后将在这里展示生成结果。"
    : "暂无图片结果";
  return renderSafeOutputs(resultOutputMeta().safeOutputs, { emptyText });
}

function videoResultAreaHtml(display) {
  if (display.videoEntries.length) {
    const firstVideo = display.videoEntries[0];
    const canPreview = /^https?:\/\//.test(firstVideo.value) || /^data:video\//.test(firstVideo.value);
    return `
      <div class="video-result-panel">
        ${canPreview ? `<video controls src="${escapeText(firstVideo.value)}"></video>` : ""}
        <a class="secondary-button" href="${escapeText(firstVideo.value)}" target="_blank" rel="noreferrer">打开视频</a>
      </div>
    `;
  }
  if (display.webTaskUrl) {
    return `
      <div class="video-result-panel">
        <a class="secondary-button" href="${escapeText(display.webTaskUrl)}" target="_blank" rel="noreferrer">打开网页任务</a>
      </div>
    `;
  }
  if (viewModel.failureReview && String(viewModel.failureReview.status || "").toLowerCase() !== "no_failure") {
    return `
      <div class="failure-review-lite">
        <strong>${escapeText(viewModel.failureReview.summary || "任务未完成，已生成安全复盘。")}</strong>
        <span>${escapeText(viewModel.failureReview.safeReason || viewModel.failureReview.businessImpact || "建议查看失败复盘后，再决定是否重新生成。")}</span>
      </div>
    `;
  }
  return `<p class="empty-note compact">暂无视频结果</p>`;
}

function prefixedResultText(prefix, summary) {
  const text = String(summary || "").trim();
  if (!text || text === prefix || text.startsWith(prefix)) return prefix;
  return `${prefix}${text}`;
}

function resultIntroText(display) {
  if (isVideoTask()) {
    if (display.videoEntries.length) return prefixedResultText("视频已生成完毕。", display.summary);
    if (display.manualWebSucceeded || display.parserPending) {
      return "视频已在网页端生成成功，Hermes 当前暂未获取直连视频链接，已保留网页任务入口。";
    }
    if (display.statusLabel === "生成失败") return "任务未完成，已生成安全复盘。";
    return display.summary;
  }
  if (isPreviewStateAwaitingImageResult(display)) {
    return "已生成任务预览，等待人工确认。确认执行后将在这里展示生成结果。";
  }
  if (display.statusLabel === "生成失败") return "任务未完成，已生成安全复盘。";
  if (!hasDisplayImageResult(display)) {
    return firstDisplayText(display.summary, "确认执行后将在这里展示生成结果。");
  }
  return prefixedResultText("图片已生成完毕。", display.summary);
}

function nextActionText(display) {
  if (isVideoTask()) {
    if (display.videoEntries.length) return "如需调整场景、镜头节奏、主体细节或画面风格，随时告诉我。";
    if (display.manualWebSucceeded || display.parserPending) return "如需查看结果，请打开网页任务；如需继续完善，可先修复 result parser。";
    if (display.statusLabel === "生成失败") return "建议查看失败复盘后，再决定是否重新生成。";
    return "如需调整场景、镜头节奏、主体细节或画面风格，随时告诉我。";
  }
  if (isPreviewStateAwaitingImageResult(display)) return "确认执行后将在这里展示生成结果。";
  if (display.statusLabel === "生成失败") return "建议查看失败复盘后，再决定是否重新生成。";
  return "如需调整风格或基于某张图生成视频，请告诉我。";
}

function renderLightweightTaskFlow() {
  const display = lightweightTaskDisplay();
  return `
    <section class="light-task-flow" aria-label="轻量任务结果展示">
      <div class="light-task-head">
        <h2>${escapeText(viewModel.title)}</h2>
        <p>${escapeText(display.taskLine)}</p>
      </div>
      ${statusRowsHtml(display)}
      <div class="light-result-copy">
        <p>${escapeText(resultIntroText(display))}</p>
      </div>
      <section class="light-result-area" aria-label="结果区">
        ${isVideoTask() ? videoResultAreaHtml(display) : imageResultAreaHtml()}
      </section>
      <p class="light-next-step">${escapeText(nextActionText(display))}</p>
    </section>
  `;
}

function renderAdvancedInformation() {
  const steps = [
    renderTaskInputStep(),
    renderWorkflowStoryStep(),
    renderDataStatusStep(),
    renderAnalysisStep(),
    renderApplyPreviewStep(),
    renderManualGatePreviewStep(),
    renderExecutionStep(),
    renderResultStep(),
    renderFailureReviewStep(),
  ].filter(Boolean);

  return `
    <details class="advanced-info">
      <summary>高级信息</summary>
      <div class="advanced-info-body">
        ${steps.join("")}
      </div>
    </details>
  `;
}

function stepHtml({ number, title, kicker, state, body }) {
  return `
    <section class="workflow-step ${state || ""}">
      <div class="step-marker">${number}</div>
      <div class="step-panel">
        <div class="step-head">
          <div>
            <div class="step-kicker">${escapeText(kicker || "")}</div>
            <div class="step-title">${escapeText(title)}</div>
          </div>
        </div>
        <div class="step-body">${body}</div>
      </div>
    </section>
  `;
}

function renderTimeline() {
  elements.workflowTimeline.innerHTML = `
    ${renderLightweightTaskFlow()}
    ${renderAdvancedInformation()}
  `;
}

function workflowStory() {
  const story = viewModel && viewModel.workflowStory ? viewModel.workflowStory : {};
  const defaultSteps = [
    { label: "任务输入", summary: "用户输入广告图需求，包含主体、场景、画幅和视觉方向。" },
    { label: "Hermes 理解", summary: "系统提取业务目标、主体、场景、光效、风格和约束。" },
    { label: "执行预览", summary: "候选方案用于人工确认生成方向，当前不触发真实执行。" },
    { label: "安全输出", summary: "只展示脱敏 safe outputs，用于演示结果追踪能力。" },
    { label: "失败复盘", summary: "展示安全复盘摘要和下一步人工建议，不自动修复或重试。" },
  ];
  return {
    headline: story.headline || "从需求到预览",
    businessGoal: story.businessGoal || "该 Demo 展示 Hermes 如何将一条 AIGC 创作需求，从自然语言输入整理为可分析、可预览、可追踪、可复盘的任务流程。",
    workflowSteps: Array.isArray(story.workflowSteps) && story.workflowSteps.length ? story.workflowSteps : defaultSteps,
    manualGateNote: story.manualGateNote || "仅预览，确认前不会执行。",
    demoValue: story.demoValue || "这条链路用于展示 AIGC 任务管理流程，而非真实商业交付。",
  };
}

function workflowStepSummary(label, fallback) {
  const normalized = String(label || "").trim();
  const step = workflowStory().workflowSteps.find((item) => item.label === normalized);
  return step && step.summary ? step.summary : fallback;
}

function storyPhaseRailHtml(steps) {
  const safeSteps = Array.isArray(steps) ? steps.slice(0, 6) : [];
  return `
    <div class="story-phase-rail" aria-label="业务链路阶段">
      ${safeSteps.map((step, index) => `
        <span class="story-phase-chip">
          <strong>${escapeText(String(index + 1).padStart(2, "0"))}</strong>
          ${escapeText(step.label)}
        </span>
      `).join("")}
    </div>
  `;
}

function realRunDisplay() {
  const display = viewModel && viewModel.realRunDisplay ? viewModel.realRunDisplay : {};
  const stateFlow = Array.isArray(display.stateFlow) && display.stateFlow.length
    ? display.stateFlow
    : [
      { key: "waiting_manual_gate", label: "等待 Manual Gate", state: "done" },
      { key: "confirmed", label: "已确认", state: "done" },
      { key: "running", label: "生成中", state: "done" },
      { key: "success", label: "成功", state: "current" },
      { key: "failed", label: "失败", state: "pending" },
    ];
  return {
    title: display.title || "单张真实生图 real-run",
    taskSourceLabel: display.taskSourceLabel || "自然语言任务",
    taskTypeLabel: display.taskTypeLabel || "image task",
    modeLabel: display.modeLabel || "单张 real-run",
    triggerLabel: display.triggerLabel || "Manual Gate confirmed 后执行",
    controlLabel: display.controlLabel || "受控后端 real-run 链路，前端不直连外部生成服务",
    manualGateLabel: display.manualGateLabel || (viewModel.manualGateState && viewModel.manualGateState.isConfirmed ? "已通过 Manual Gate" : "未确认任务不可真实执行"),
    outputCountLabel: display.outputCountLabel || "预计输出：1 张",
    resultCountLabel: display.resultCountLabel || `结果数量：${viewModel.result && Array.isArray(viewModel.result.items) ? viewModel.result.items.length : 0} 张`,
    resultStatusLabel: display.resultStatusLabel || displayStatusLabel(viewModel.status),
    adapterSummary: display.adapterSummary || {},
    stateFlow,
    safetyNote: display.safetyNote || "Console 仅展示 safe result 和安全适配摘要。",
  };
}

function realRunStateFlowHtml(flow) {
  return `
    <div class="real-run-state-flow" aria-label="单张 real-run 状态流">
      ${flow.map((item) => `
        <span class="real-run-state-chip ${escapeText(item.state || "pending")}">
          <strong>${escapeText(item.label)}</strong>
        </span>
      `).join("")}
    </div>
  `;
}

function realRunDemoRailHtml() {
  const display = realRunDisplay();
  const facts = [
    display.taskSourceLabel,
    "执行预览",
    display.manualGateLabel,
    display.modeLabel,
    "安全结果回写",
    "Console 展示",
  ];
  return `
    <section class="real-run-demo-strip" aria-label="Phase 12-5 录屏演示路径">
      <div class="real-run-demo-head">
        <div>
          <div class="story-eyebrow">Phase 12-5 Demo Route</div>
          <h3>${escapeText(display.title)}</h3>
        </div>
        <span class="readonly-pill">${escapeText(display.outputCountLabel)}</span>
      </div>
      <div class="real-run-demo-facts">
        ${facts.map((item) => `<span>${escapeText(item)}</span>`).join("")}
      </div>
      ${realRunStateFlowHtml(display.stateFlow)}
      <p>${escapeText(display.controlLabel)}</p>
      <p class="demo-route-caption">录屏主线：自然语言任务 → 执行预览 → Manual Gate → 单张 real-run → 安全结果回写 → Console 展示。</p>
    </section>
  `;
}

function renderWorkflowStoryStep() {
  const story = workflowStory();
  return stepHtml({
    number: "B",
    title: "业务链路",
    kicker: "从需求到预览",
    state: "done",
    body: `
      <section class="workflow-story-card" aria-label="真实业务链路叙事">
        <div class="workflow-story-head">
          <div>
            <div class="story-eyebrow">Real business workflow story</div>
            <h2>${escapeText(story.headline)}</h2>
          </div>
          <span class="readonly-pill">Read-only preview</span>
        </div>
        <p>${escapeText(story.businessGoal)}</p>
        ${storyPhaseRailHtml(story.workflowSteps)}
        ${realRunDemoRailHtml()}
        <div class="story-note-grid">
          <span>仅预览，确认前不会执行。</span>
          <span>${escapeText(story.demoValue)}</span>
        </div>
      </section>
    `,
  });
}

function safeSummaryHtml() {
  if (!viewModel) return "";
  const summary = viewModel.errorSummary || {};
  const fallbackChain = Array.isArray(viewModel.fallbackChain) ? viewModel.fallbackChain : [];
  const details = [];

  if (viewModel.isFallback) {
    details.push(`正在显示 ${dataSourceName(viewModel.dataSource)} 回退数据。`);
  }
  if (viewModel.status === "failed" || (viewModel.result && viewModel.result.status === "failed")) {
    details.push(`任务状态：${displayStatusLabel(viewModel.status)}`);
  }
  if (summary.errorName || summary.errorMessage) {
    details.push(`${summary.errorName || "读取错误"}：${summary.errorMessage || "读取失败"}`);
  }
  if (fallbackChain.length) {
    details.push(`回退链路（fallbackChain）：${fallbackChain.join(" > ")}`);
  }

  if (!details.length) return "";
  return `
    <div class="safe-summary">
      <strong>安全摘要</strong>
      ${details.map((item) => `<span>${escapeText(item)}</span>`).join("")}
    </div>
  `;
}

function renderDataStatusStep() {
  return stepHtml({
    number: "D",
    title: "只读数据",
    kicker: "数据源 / 缓存 / 回退链路",
    state: viewModel.isFallback ? "running" : "done",
    body: `
      <div class="readonly-strip">
        <span class="readonly-pill">只读预览</span>
        <span class="readonly-pill">数据源：${escapeText(dataSourceName(viewModel.dataSource))}</span>
        <span class="readonly-pill">缓存：${escapeText(cacheStateLabel(viewModel.cacheHit))}</span>
        <span class="readonly-pill">回退：${escapeText(fallbackStateLabel(viewModel.isFallback))}</span>
        <span class="readonly-pill">加载时间：${escapeText(formatLoadedAt(viewModel.loadedAt))}</span>
      </div>
      <p class="step-narrative">数据只读展示，进入页面前已做安全过滤。</p>
      <details class="details-panel">
        <summary>只读详情</summary>
        ${sourceMetaHtml(viewModel)}
        ${safeSummaryHtml() || `<p class="empty-note compact">暂无回退详情</p>`}
      </details>
    `,
  });
}

function renderTaskInputStep() {
  const referenceText = viewModel.referenceImages.length
    ? `${viewModel.referenceImages.length} 张本地参考图`
    : "无参考图";
  return stepHtml({
    number: "1",
    title: "你的任务",
    kicker: viewModel.mode === "video" ? "视频占位" : "图像任务",
    state: "done",
    body: `
      <p class="step-narrative">${escapeText(workflowStepSummary("任务输入", "用户输入广告图需求，包含主体、场景、画幅和视觉方向。"))}</p>
      <p class="task-prompt">${escapeText(viewModel.prompt || "尚未提交任务。")}</p>
      <div class="tag-list" aria-label="任务参数">
        <span class="tag">模型：${escapeText(displayModel(viewModel.options.model))}</span>
        <span class="tag">比例：${escapeText(viewModel.options.aspectRatio)}</span>
        <span class="tag">参考图：${escapeText(referenceText)}</span>
      </div>
    `,
  });
}

function createFailureReview(overrides = {}) {
  const result = viewModel && viewModel.result ? viewModel.result : {};
  const fallbackChain = viewModel && Array.isArray(viewModel.fallbackChain) ? viewModel.fallbackChain : [];
  return Object.assign({
    status: viewModel && viewModel.isFallback ? "has_fallback" : "no_failure",
    summary: viewModel && viewModel.isFallback
      ? "当前数据源已回退，仍可安全展示。"
      : "当前任务暂无失败信息。",
    possibleCauses: [
      "当前为只读预览模式，不会触发真实执行。",
      "如 API 不可用，Console 会回退到静态样本或 mock 数据。",
      "当前样本为脱敏 Demo，不代表真实商业项目。",
    ],
    fallbackChain,
    stage: "preview_review",
    failureType: "none",
    severity: viewModel && viewModel.isFallback ? "warning" : "info",
    businessImpact: viewModel && viewModel.isFallback
      ? "当前数据源发生回退，但演示链路仍可安全展示。"
      : "当前样本任务暂无失败，业务链路可完整展示。",
    safeLogStatus: {
      logsAvailable: Boolean(result.logsAvailable),
      executionPlanAvailable: Boolean(result.executionPlanAvailable),
      debugArtifactAvailable: Boolean(result.debugArtifactAvailable),
    },
    manualActions: [
      "检查任务描述是否完整。",
      "确认 Apply Preview 候选方案是否符合业务方向。",
      "检查 safe outputs 是否已正常展示。",
      "真实修复或生产操作能力需要在后续独立 Phase 设计。",
    ],
    blockedActions: [
      "不会自动 retry。",
      "不会自动 replan。",
      "不会触发 real-run。",
      "不会调用生成服务。",
    ],
    nextSteps: [
      "检查任务描述是否完整。",
      "阅读 Apply Preview 后，由后续独立链路处理人工确认。",
      "自动修复或生产操作能力需要在后续独立 Phase 设计。",
    ],
  }, overrides);
}

function failureReviewStatusLabel(status) {
  const labels = {
    no_failure: "暂无失败",
    has_fallback: "有回退记录",
    failed: "需要人工检查",
    needs_review: "需要人工检查",
    review_required: "需要人工检查",
    output_pending: "输出待检查",
  };
  return labels[String(status || "").toLowerCase()] || "安全摘要";
}

function failureReviewStageLabel(stage) {
  const labels = {
    preview_review: "执行预览确认阶段",
    input_analysis: "任务理解阶段",
    apply_preview: "执行预览阶段",
    output_validation: "输出校验阶段",
    data_loading: "只读数据加载阶段",
    failure_review: "失败复盘阶段",
  };
  return labels[String(stage || "").toLowerCase()] || stage || "未标记阶段";
}

function failureTypeLabel(type) {
  const labels = {
    none: "暂无失败",
    missing_preview: "预览缺失",
    missing_safe_output: "安全输出缺失",
    fallback_used: "数据源回退",
    review_required: "需要人工复盘",
    invalid_sample: "样本字段待检查",
  };
  return labels[String(type || "").toLowerCase()] || type || "未标记类型";
}

function severityLabel(severity) {
  const labels = {
    info: "Info",
    warning: "Warning",
    error: "Error",
  };
  return labels[String(severity || "").toLowerCase()] || "Info";
}

function failureReviewState(review) {
  const status = String(review && review.status ? review.status : "").toLowerCase();
  if (status === "failed" || status === "needs_review" || status === "review_required") return "failed";
  if (status === "has_fallback") return "running";
  return "done";
}

function failureReviewBadgeClass(status) {
  const normalized = String(status || "").toLowerCase();
  if (["no_failure", "has_fallback", "failed", "needs_review", "review_required", "output_pending"].includes(normalized)) return normalized;
  return "no_failure";
}

function yesNo(value) {
  return value ? "是" : "否";
}

function listItemsHtml(items, emptyText) {
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  if (!list.length) return `<li>${escapeText(emptyText)}</li>`;
  return list.map((item) => `<li>${escapeText(item)}</li>`).join("");
}

function fallbackChainHtml(chain) {
  const items = Array.isArray(chain) ? chain.filter(Boolean) : [];
  if (!items.length) {
    return `<span class="review-chain-empty">暂无回退链路</span>`;
  }
  return items.map((item) => `<span class="review-chain-item">${escapeText(item)}</span>`).join("");
}

function severityBadgeHtml(severity) {
  const normalized = String(severity || "info").toLowerCase();
  const safeClass = ["info", "warning", "error"].includes(normalized) ? normalized : "info";
  return `<span class="severity-badge ${safeClass}">${escapeText(severityLabel(safeClass))}</span>`;
}

function blockedActionsHtml(items) {
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  if (!list.length) {
    return `<span class="blocked-action-chip">暂无阻止动作</span>`;
  }
  return list.map((item) => `<span class="blocked-action-chip">${escapeText(item)}</span>`).join("");
}

function previewOutputMeta(item) {
  const fallbackChain = Array.isArray(item.fallbackChain) && item.fallbackChain.length
    ? item.fallbackChain
    : viewModel.fallbackChain || [];
  return {
    status: item.outputStatus || "ready",
    summary: item.safeSummary || item.description || "该候选仅展示脱敏预览摘要。",
    safeOutputs: item.safeOutputs || {},
    loadedAt: item.loadedAt || viewModel.loadedAt,
    cacheHit: Boolean(item.cacheHit || viewModel.cacheHit),
    isFallback: Boolean(item.isFallback || viewModel.isFallback),
    fallbackChain,
    errorSummary: item.errorSummary || viewModel.errorSummary,
  };
}

function resultOutputMeta() {
  const outputSummary = viewModel.result && viewModel.result.outputSummary ? viewModel.result.outputSummary : {};
  const fallbackChain = Array.isArray(outputSummary.fallbackChain) && outputSummary.fallbackChain.length
    ? outputSummary.fallbackChain
    : viewModel.fallbackChain || [];
  return {
    status: outputSummary.status || viewModel.result.status,
    summary: outputSummary.summary || viewModel.result.summary || viewModel.result.message || "当前仅展示安全归一化输出。",
    safeOutputs: outputSummary.safeOutputs || viewModel.result.outputs || {},
    loadedAt: outputSummary.loadedAt || viewModel.loadedAt,
    cacheHit: Boolean(outputSummary.cacheHit || viewModel.cacheHit),
    isFallback: Boolean(outputSummary.isFallback || viewModel.isFallback),
    fallbackChain,
    errorSummary: outputSummary.errorSummary || viewModel.errorSummary,
  };
}

function renderOutputStateBadges(meta, options = {}) {
  const badges = [];
  if (options.selected) badges.push({ className: "selected", label: "已选择" });
  badges.push(meta.cacheHit
    ? { className: "cached", label: "缓存命中" }
    : { className: "fresh", label: "最新读取" });
  badges.push(meta.isFallback
    ? { className: "fallback", label: "已回退" }
    : { className: "stable", label: "稳定读取" });
  badges.push({ className: "readonly", label: "安全输出" });

  return `
    <div class="output-state-badges" aria-label="输出状态">
      ${badges.map((badge) => `<span class="output-state-badge ${badge.className}">${escapeText(badge.label)}</span>`).join("")}
    </div>
  `;
}

function renderOutputMetaPanel(meta, options = {}) {
  const fallbackChain = Array.isArray(meta.fallbackChain) && meta.fallbackChain.length ? meta.fallbackChain : [];
  return `
    <div class="output-meta-panel ${options.compact ? "compact" : ""}">
      <span><strong>加载状态</strong>${escapeText(outputStatusLabel(meta.status))}</span>
      <span><strong>缓存</strong>${escapeText(cacheStateLabel(meta.cacheHit))}</span>
      <span><strong>加载</strong>${escapeText(formatLoadedAt(meta.loadedAt))}</span>
      <span><strong>回退</strong>${escapeText(fallbackStateLabel(meta.isFallback))}</span>
      <span class="output-meta-wide"><strong>回退链路</strong>${escapeText(fallbackChain.length ? fallbackChain.join(" > ") : "-")}</span>
      <span class="output-meta-wide"><strong>错误摘要</strong>${escapeText(errorSummaryLabel(meta.errorSummary))}</span>
    </div>
  `;
}

function renderPreviewCandidateCard(item, index) {
  const selected = item.id === viewModel.selectedPreviewId;
  const meta = previewOutputMeta(item);
  const actions = Array.isArray(item.actions) ? item.actions.slice(0, 4) : [];

  return `
    <article class="preview-candidate-card ${selected ? "selected" : ""}">
      <button
        class="preview-thumb ${selected ? "selected" : ""}"
        type="button"
        data-action="open-preview"
        data-preview-id="${escapeText(item.id)}"
        data-index="${index}"
        aria-label="展开候选 ${index + 1} 大图"
      >
        <img src="${escapeText(item.url)}" alt="${escapeText(item.description)}" />
        <span class="zoom-icon" aria-hidden="true">⌕</span>
      </button>
      <div class="preview-card-copy">
        <div class="preview-card-kicker">候选方案 ${index + 1}</div>
        <h3>${escapeText(item.title)}</h3>
        ${renderOutputStateBadges(meta, { selected })}
        <p>${escapeText(item.description || "该候选暂无描述。")}</p>
        <div class="preview-safe-summary">
          <strong>安全摘要</strong>
          <span>${escapeText(meta.summary)}</span>
        </div>
        ${renderSafeOutputs(meta.safeOutputs, { compact: true, emptyText: "暂无候选 safe outputs" })}
        <div class="preview-action-list" aria-label="候选关键动作">
          ${actions.map((action) => `<span>${escapeText(action)}</span>`).join("")}
        </div>
        ${renderOutputMetaPanel(meta, { compact: true })}
      </div>
    </article>
  `;
}

function renderAnalysisStep() {
  if (viewModel.analysis.status === "failed") {
    return stepHtml({
      number: "2",
      title: "Hermes 分析失败",
      kicker: "分析",
      state: "failed",
      body: `
        <div class="failure-box">
          <strong>${escapeText(viewModel.analysis.errorMessage || "Hermes 分析失败")}</strong>
          <div>可能原因：参考图解析失败 / 提示词不完整 / 图片格式异常</div>
          <div class="failure-actions">
            <button class="secondary-button" type="button" data-action="modify-task">修改任务</button>
          </div>
        </div>
      `,
    });
  }

  if (viewModel.analysis.status === "parsing") {
    return stepHtml({
      number: "2",
      title: "Hermes 分析",
      kicker: "解析中",
      state: "running",
      body: `
        <div class="skeleton-line"></div>
        <p class="empty-note">Hermes 正在解析意图、参考图和锁定要素。</p>
      `,
    });
  }

  return stepHtml({
    number: "2",
    title: "Hermes 分析",
    kicker: "意图 / 参考图 / 锁定元素",
    state: "done",
    body: `
      <p class="step-narrative">${escapeText(workflowStepSummary("Hermes 理解", "系统提取业务目标、主体、场景、光效、风格和约束。"))}</p>
      <div class="analysis-grid">
        <div class="analysis-card">
          <strong>意图摘要</strong>
          <span>${escapeText(viewModel.analysis.intentSummary)}</span>
        </div>
        <div class="analysis-card">
          <strong>参考图理解</strong>
          <span>${escapeText(viewModel.analysis.referenceSummary)}</span>
        </div>
      </div>
      <div class="section-subtitle">锁定元素</div>
      <div class="locked-list" aria-label="锁定元素">
        ${viewModel.analysis.lockedElements.map((item) => `<span class="locked-tag">${escapeText(item)}</span>`).join("")}
      </div>
    `,
  });
}

function renderApplyPreviewStep() {
  if (viewModel.preview.status === "loading") {
    return stepHtml({
      number: "3",
      title: "执行预览",
      kicker: "候选方案",
      state: "running",
      body: `
        <div class="preview-section">
          <div class="skeleton-grid">
            <div class="skeleton-thumb"></div>
            <div class="skeleton-thumb"></div>
            <div class="skeleton-thumb"></div>
            <div class="skeleton-thumb"></div>
          </div>
          <p class="empty-note">正在生成预览。</p>
        </div>
      `,
    });
  }

  if (viewModel.preview.status === "failed") {
    return stepHtml({
      number: "3",
      title: "执行预览生成失败",
      kicker: "执行预览",
      state: "failed",
      body: `
        <div class="failure-box">
          <strong>${escapeText(viewModel.preview.errorMessage || "执行预览生成失败")}</strong>
          <div>可能原因：模型暂不可用 / 参数不匹配 / 参考图过多</div>
          <div class="failure-actions">
            <button class="secondary-button" type="button" data-action="modify-task">修改任务</button>
          </div>
        </div>
      `,
    });
  }

  if (!viewModel.preview.items.length) {
    return stepHtml({
      number: "3",
      title: "执行预览",
      kicker: "候选方案",
      state: "",
      body: `<p class="empty-note">暂无执行预览</p>`,
    });
  }

  const canApprove = viewModel.status === "waiting_approval" && viewModel.approval.status === "waiting";
  const selected = selectedPreview();
  const selectedIndex = Math.max(1, viewModel.preview.items.findIndex((item) => item.id === viewModel.selectedPreviewId) + 1);
  const previewBody = `
    <div class="preview-section">
      <p class="step-narrative">仅预览，确认前不会执行。</p>
      <div class="tag-list preview-overview">
        <span class="tag">候选数量：${escapeText(String(viewModel.preview.items.length))}</span>
        <span class="tag">当前方案：${escapeText(String(selectedIndex))}</span>
        <span class="tag">关键动作：${escapeText(String(selected?.actions.length || 0))}</span>
        <span class="tag">需确认</span>
      </div>
      <div class="preview-card-grid">
        ${viewModel.preview.items.map((item, index) => renderPreviewCandidateCard(item, index)).join("")}
      </div>
      ${canApprove ? `
        <div class="approval-row readonly-approval-row">
          <div>
            <div class="approval-title">需确认</div>
            <div class="approval-note">仅预览，确认前不会执行。</div>
          </div>
          <div class="approval-actions">
            <button class="secondary-button" type="button" data-action="modify-task">修改任务</button>
            <span class="readonly-pill">确认入口未开放</span>
          </div>
        </div>
      ` : ""}
    </div>
  `;

  return stepHtml({
    number: "3",
    title: "执行预览",
    kicker: "候选方案",
    state: viewModel.preview.status === "ready" ? "done" : "",
    body: previewBody,
  });
}

function manualGatePreviewFields() {
  const state = viewModel && viewModel.manualGateState ? viewModel.manualGateState : {};
  const isConfirmed = Boolean(state.isConfirmed);
  const executionStatus = String(viewModel && viewModel.execution && viewModel.execution.status ? viewModel.execution.status : "").toLowerCase();
  const isCompleted = viewModel.status === "succeeded" || executionStatus === "succeeded";
  const isFailed = viewModel.status === "failed" || executionStatus === "failed";
  const taskTypeLabel = viewModel.mode === "video" ? "视频生成" : "单张生图";
  const modelLabel = displayModel(viewModel.options && viewModel.options.model);
  const ratioLabel = viewModel.options && viewModel.options.aspectRatio ? viewModel.options.aspectRatio : "16:9";
  const outputCount = 1;
  const outputUnit = "张";
  const outputCountLabel = `预计 ${outputCount} ${outputUnit}`;
  const confirmationSummary = isConfirmed ? "已确认" : "需人工确认";

  return {
    summary: `${taskTypeLabel}  ${modelLabel}  ${ratioLabel}  ${outputCountLabel}  ${confirmationSummary}`,
    taskTypeLabel,
    modelLabel,
    ratioLabel,
    outputCount,
    outputCountLabel,
    modeLabel: isConfirmed ? "等待执行" : "预览态",
    confirmationLabel: isConfirmed ? "已确认" : "真实执行前需人工确认",
    hint: isConfirmed ? "已确认，等待执行" : "确认后仅记录状态，不会执行。",
    isConfirmed,
    isCompleted,
    isFailed,
  };
}

function manualGatePreflightError(fields) {
  if (!viewModel || viewModel.taskId !== DEFAULT_TASK_ID) return "当前任务不能确认生成";
  if (viewModel.mode !== "image" || fields.taskTypeLabel !== "单张生图") return "当前仅支持单张图片任务";
  if (fields.outputCount !== 1) return "当前仅支持单张图片任务";
  if (!String(viewModel.prompt || "").trim()) return "缺少必要信息";
  if (!String(fields.modelLabel || "").trim()) return "缺少必要信息";
  if (!String(fields.ratioLabel || "").trim()) return "缺少必要信息";

  const previewItems = viewModel.preview && Array.isArray(viewModel.preview.items)
    ? viewModel.preview.items
    : [];
  if (!previewItems.length) return "缺少必要信息";
  if (previewItems.some((item) => item && item.type === "video")) return "当前仅支持单张图片任务";
  return "";
}

function manualGateFieldHtml(label, value) {
  return `
    <div>
      <dt>${escapeText(label)}</dt>
      <dd>${escapeText(value)}</dd>
    </div>
  `;
}

function renderManualGatePreviewStep() {
  const previewItems = viewModel && viewModel.preview && Array.isArray(viewModel.preview.items)
    ? viewModel.preview.items
    : [];

  if (viewModel.preview.status !== "ready" || !previewItems.length) return null;

  const fields = manualGatePreviewFields();
  const preflightError = manualGatePreflightError(fields);
  const isConfirmed = fields.isConfirmed;
  let buttonText = "确认生成";
  let buttonAction = " disabled";
  if (isSingleImageRunning) {
    buttonText = "生成中";
  } else if (fields.isCompleted) {
    buttonText = "已完成";
  } else if (fields.isFailed) {
    buttonText = "生成失败";
  } else if (isManualGateConfirming) {
    buttonText = "确认中...";
  } else if (isConfirmed && !preflightError) {
    buttonAction = " data-action=\"run-single-image\"";
  } else if (!isConfirmed && !preflightError) {
    buttonAction = " data-action=\"confirm-manual-gate\"";
  }
  const buttonClass = [
    "manual-gate-preview-button",
    fields.isCompleted ? "confirmed" : buttonAction.includes("data-action") ? "confirmable" : "confirmed",
  ].join(" ");
  const hint = singleImageRunError
    || manualGateConfirmError
    || preflightError
    || (isSingleImageRunning ? "生成中" : fields.isCompleted ? "生成完成" : fields.isFailed ? "生成失败" : fields.hint);
  return stepHtml({
    number: "G",
    title: "确认前检查",
    kicker: "Manual Gate",
    state: "done",
    body: `
      <section class="manual-gate-preview ${isConfirmed ? "confirmed" : ""}" aria-label="Manual Gate">
        <div class="manual-gate-row">
          <details class="manual-gate-details">
            <summary>
              <span class="manual-gate-summary-title">确认前检查</span>
              <span class="manual-gate-summary-text">${escapeText(fields.summary)}</span>
            </summary>
            <dl class="manual-gate-field-grid">
              ${manualGateFieldHtml("任务类型", fields.taskTypeLabel)}
              ${manualGateFieldHtml("模型", fields.modelLabel)}
              ${manualGateFieldHtml("比例", fields.ratioLabel)}
              ${manualGateFieldHtml("预计输出", fields.outputCountLabel)}
              ${manualGateFieldHtml("执行方式", fields.modeLabel)}
              ${manualGateFieldHtml("确认要求", fields.confirmationLabel)}
            </dl>
          </details>
          <div class="manual-gate-preview-action">
            <button class="${buttonClass}" type="button"${buttonAction}>${escapeText(buttonText)}</button>
            <span class="${manualGateConfirmError || preflightError ? "manual-gate-error" : ""}">${escapeText(hint)}</span>
          </div>
        </div>
      </section>
    `,
  });
}

function renderExecutionStep() {
  const hasRecoverableFailure = viewModel.analysis.status === "failed" || viewModel.preview.status === "failed";
  const gateConfirmed = Boolean(viewModel.manualGateState && viewModel.manualGateState.isConfirmed);

  if (isSingleImageRunning) {
    return stepHtml({
      number: "4",
      title: "生成中",
      kicker: "状态",
      state: "running",
      body: `<p class="empty-note">生成中。</p>`,
    });
  }

  if (viewModel.execution.status === "running") {
    return stepHtml({
      number: "4",
      title: "执行中",
      kicker: "预览状态",
      state: "running",
      body: `
        <div class="progress-shell">
          <div class="progress-bar" aria-label="执行进度">
            <div class="progress-fill" style="width: ${viewModel.execution.progress}%"></div>
          </div>
          <div class="progress-meta">
            <span>${escapeText(viewModel.execution.message || "Hermes 正在生成高质量结果")}</span>
            <strong>${viewModel.execution.progress}%</strong>
          </div>
          <div class="running-actions">
            <span class="readonly-pill">预览模式：不提供执行操作</span>
          </div>
        </div>
      `,
    });
  }

  if (viewModel.execution.status === "canceled") {
    return stepHtml({
      number: "4",
      title: "本次执行已停止，可修改任务后重新查看预览。",
      kicker: "已取消",
      state: "failed",
      body: `
        <div class="canceled-box">
          <div class="failure-actions">
            <button class="secondary-button" type="button" data-action="modify-task">修改任务</button>
          </div>
        </div>
      `,
    });
  }

  if (viewModel.execution.status === "succeeded") {
    return stepHtml({
      number: "4",
      title: "执行完成",
      kicker: "已完成",
      state: "done",
      body: `
        <div class="progress-shell">
          <div class="progress-bar">
            <div class="progress-fill" style="width: 100%"></div>
          </div>
          <div class="progress-meta">
            <span>安全输出已展示</span>
            <strong>100%</strong>
          </div>
        </div>
      `,
    });
  }

  return stepHtml({
    number: "4",
    title: hasRecoverableFailure ? "等待检查" : gateConfirmed ? "已确认，等待执行" : viewModel.status === "waiting_approval" ? "等待确认" : "预览状态",
    kicker: "状态",
    state: "",
    body: hasRecoverableFailure
      ? `<p class="empty-note">请修改任务后重新查看安全预览。</p>`
      : gateConfirmed
        ? `<p class="empty-note">已确认，等待执行。</p>`
      : `<p class="empty-note">仅预览，确认前不会执行。</p>`,
  });
}

function renderFailureReviewStep() {
  const review = viewModel.failureReview || createFailureReview();
  const status = String(review.status || "no_failure").toLowerCase();
  const manualActions = Array.isArray(review.manualActions) && review.manualActions.length ? review.manualActions : review.nextSteps;
  const logStatus = review.safeLogStatus || {};
  return stepHtml({
    number: "R",
    title: "失败复盘（Failure Review）",
    kicker: "安全摘要 / 回退链路 / 人工建议",
    state: failureReviewState(review),
    body: `
      <p class="step-narrative">仅展示复盘，不自动重试。</p>
      <details class="failure-review-panel">
        <summary>
          <span class="review-summary-line">
            <span class="review-badge ${failureReviewBadgeClass(status)}">${escapeText(failureReviewStatusLabel(status))}</span>
            <span>${escapeText(review.summary || "当前任务暂无失败信息。")}</span>
          </span>
        </summary>
        <div class="failure-review-body">
          <div class="review-grid">
            <div class="review-card">
              <strong>当前复盘状态</strong>
              <span>${escapeText(failureReviewStatusLabel(status))}</span>
            </div>
            <div class="review-card">
              <strong>发生阶段</strong>
              <span>${escapeText(failureReviewStageLabel(review.stage))}</span>
            </div>
            <div class="review-card">
              <strong>失败类型</strong>
              <span>${escapeText(failureTypeLabel(review.failureType))}</span>
            </div>
            <div class="review-card">
              <strong>严重程度</strong>
              <span>${severityBadgeHtml(review.severity)}</span>
            </div>
            <div class="review-card review-card-wide">
              <strong>业务影响</strong>
              <span>${escapeText(review.businessImpact || "当前暂无业务影响信息。")}</span>
            </div>
            <div class="review-card">
              <strong>安全日志状态</strong>
              <div class="review-log-grid">
                <span>日志可用：${escapeText(yesNo(logStatus.logsAvailable))}</span>
                <span>执行计划可用：${escapeText(yesNo(logStatus.executionPlanAvailable))}</span>
                <span>debug artifact 可用：${escapeText(yesNo(logStatus.debugArtifactAvailable))}</span>
                <span>当前仅显示安全摘要</span>
              </div>
            </div>
          </div>
          <div class="section-subtitle">复盘摘要</div>
          <p class="review-impact-note">${escapeText(review.summary || "当前任务暂无失败信息。")}</p>
          <div class="section-subtitle">可能原因</div>
          <ul class="review-list">
            ${listItemsHtml(review.possibleCauses, "当前暂无失败信息。")}
          </ul>
          <div class="section-subtitle">回退链路（fallbackChain）</div>
          <div class="review-chain">
            ${fallbackChainHtml(review.fallbackChain)}
          </div>
          <div class="section-subtitle">人工处理建议（Manual actions）</div>
          <ol class="review-list ordered">
            ${listItemsHtml(manualActions, "当前无需进一步处理。")}
          </ol>
          <div class="section-subtitle">已阻止动作（Blocked actions）</div>
          <div class="blocked-action-list">
            ${blockedActionsHtml(review.blockedActions)}
          </div>
          <p class="review-safe-note">仅展示复盘，不自动重试。</p>
        </div>
      </details>
    `,
  });
}

function isImageOutput(value) {
  return /^data:image\//.test(value) || /\.(png|jpe?g|webp|gif)$/i.test(value);
}

function collectOutputEntries(value, label = "output", entries = []) {
  if (!value) return entries;

  if (typeof value === "string") {
    const text = value.trim();
    if (text) entries.push({ label, value: text });
    return entries;
  }

  if (Array.isArray(value)) {
    value.forEach((item, index) => collectOutputEntries(item, `${label} ${index + 1}`, entries));
    return entries;
  }

  if (typeof value === "object") {
    Object.keys(value).forEach((key) => collectOutputEntries(value[key], key, entries));
  }

  return entries;
}

function displayOutputValue(value) {
  const text = String(value || "").trim();
  if (isImageOutput(text)) {
    return text.startsWith("data:image/")
      ? "安全图片输出（safe image output）"
      : text;
  }
  return text.length > 140 ? `${text.slice(0, 137)}...` : text;
}

function renderSafeOutputs(outputs, options = {}) {
  const entries = collectOutputEntries(outputs || {});
  if (!entries.length) {
    return `<p class="empty-note compact">${escapeText(options.emptyText || "暂无生成结果")}</p>`;
  }
  const visibleEntries = entries.slice(0, options.limit || entries.length);

  return `
    <div class="output-list ${options.compact ? "compact" : ""}">
      ${visibleEntries.map((entry) => {
        const value = escapeText(entry.value);
        const label = escapeText(outputLabel(entry.label));
        const displayValue = escapeText(displayOutputValue(entry.value));
        const image = isImageOutput(entry.value)
          ? `<img src="${value}" alt="${label}" />`
          : "";
        return `
          <div class="output-card">
            ${image}
            <div>
              <strong>${label}</strong>
              <span>${displayValue}</span>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function renderResultStep() {
  const outputMeta = resultOutputMeta();
  const display = realRunDisplay();
  const adapterSummary = display.adapterSummary || {};
  const realRunResultSummary = `
    <div class="real-run-result-summary" aria-label="单张真实结果安全摘要">
      <span><strong>任务来源</strong>${escapeText(display.taskSourceLabel)}</span>
      <span><strong>任务类型</strong>${escapeText(display.taskTypeLabel)}</span>
      <span><strong>执行范围</strong>${escapeText(display.modeLabel)}</span>
      <span><strong>Manual Gate</strong>${escapeText(display.manualGateLabel)}</span>
      <span><strong>输出数量</strong>${escapeText(display.resultCountLabel)}</span>
      <span><strong>安全适配摘要</strong>${escapeText(adapterSummary.message || "安全结果摘要已写入")}</span>
    </div>
  `;
  const outputSummary = `
    <div class="result-output-panel">
      <div class="result-output-head">
        <div>
          <div class="section-subtitle">输出状态</div>
          <p>${escapeText(outputMeta.summary)}</p>
        </div>
        ${renderOutputStateBadges(outputMeta)}
      </div>
      ${realRunResultSummary}
      <p class="output-safe-note">${escapeText(display.safetyNote)}</p>
      ${renderOutputMetaPanel(outputMeta)}
    </div>
  `;

  if (viewModel.result.status === "ready") {
    return stepHtml({
      number: "5",
      title: "生成结果",
      kicker: "结果",
      state: "done",
      body: `
        ${outputSummary}
        <div class="result-grid">
          ${viewModel.result.items.map((item, index) => `
            <button class="result-thumb" type="button" data-action="open-result" data-index="${index}" aria-label="打开结果图">
              <img src="${item.url}" alt="${escapeText(item.title)}" />
              <span class="zoom-icon" aria-hidden="true">⌕</span>
            </button>
          `).join("")}
        </div>
        ${renderSafeOutputs(outputMeta.safeOutputs)}
      `,
    });
  }

  return stepHtml({
    number: "5",
    title: "生成结果",
    kicker: "结果",
    state: "",
    body: `
      ${outputSummary}
      ${renderSafeOutputs(outputMeta.safeOutputs)}
    `,
  });
}

function selectedPreview() {
  return viewModel.preview.items.find((item) => item.id === viewModel.selectedPreviewId) || viewModel.preview.items[0] || null;
}

function startParsing({ failureMode = "" } = {}) {
  clearTimers();
  const prompt = elements.composerPrompt.value.trim() || viewModel.prompt;
  previewRevision += 1;

  viewModel.title = prompt.length > 14 ? `${prompt.slice(0, 14)}...` : prompt || "新的图像任务";
  viewModel.prompt = prompt;
  viewModel.mode = "image";
  viewModel.taskId = `mock-task-${Date.now()}`;
  viewModel.options = {
    model: elements.modelSelector.value,
    aspectRatio: elements.aspectRatioSelector.value,
  };
  viewModel.selectedPreviewId = undefined;
  viewModel.composer.mode = "create";
  viewModel.composer.draftPrompt = "";
  viewModel.analysis = {
    status: "parsing",
    intentSummary: "",
    referenceSummary: "",
    lockedElements: [],
  };
  viewModel.preview = {
    status: "loading",
    selectedPreviewId: undefined,
    items: [],
  };
  viewModel.approval = {
    required: true,
    status: "none",
  };
  viewModel.execution = {
    status: "idle",
    progress: 0,
    message: "等待人工确认",
  };
  viewModel.result = {
    status: "empty",
    items: [],
  };
  viewModel.cancellation = {
    canCancel: false,
  };
  viewModel.failureReview = createFailureReview({
    status: "no_failure",
    summary: "当前任务正在解析，暂无失败信息。Console 仅展示只读预览和安全摘要。",
    safeLogStatus: {
      logsAvailable: false,
      executionPlanAvailable: false,
      debugArtifactAvailable: false,
    },
  });
  setStatus("parsing");
  render();

  parsingTimer = setTimeout(() => {
    parsingTimer = null;
    if (failureMode === "analysis_failed") {
      showAnalysisFailed();
      return;
    }

    viewModel.analysis = {
      status: "done",
      intentSummary: "生成一组中性原创广告素材，强调清晰主体、合适场景、画幅比例和商业质感。",
      referenceSummary: viewModel.referenceImages.length
        ? `已读取 ${viewModel.referenceImages.length} 张本地参考缩略图，仅用于前端演示展示，不包含真实品牌素材。`
        : "当前样本任务未提供真实参考图，系统根据自然语言 prompt 生成执行预览。",
      lockedElements: [
        "主体：原创广告主体",
        "场景：由当前任务描述决定",
        "画幅：沿用当前比例设置",
        "风格：商业广告素材",
        "约束：不使用真实品牌或真实公司名",
      ],
    };

    if (failureMode === "preview_failed") {
      showPreviewFailed();
      return;
    }

    setPreviewReady();
  }, 1200);
}

function setPreviewReady() {
  const items = previewItems(previewRevision);
  viewModel.preview = {
    status: "ready",
    selectedPreviewId: items[0].id,
    items,
  };
  viewModel.selectedPreviewId = items[0].id;
  viewModel.approval = {
    required: true,
    status: "waiting",
  };
  viewModel.execution = {
    status: "idle",
    progress: 0,
    message: "等待人工确认",
  };
  viewModel.result = {
    status: "empty",
    items: [],
  };
  viewModel.failureReview = createFailureReview({
    status: "no_failure",
    summary: "当前任务暂无失败信息。执行预览已生成，等待人工确认。",
    safeLogStatus: {
      logsAvailable: false,
      executionPlanAvailable: true,
      debugArtifactAvailable: false,
    },
  });
  setStatus("waiting_approval");
  render();
}

function showAnalysisFailed() {
  clearTimers();
  viewModel.analysis = {
    status: "failed",
    intentSummary: "",
    referenceSummary: "",
    lockedElements: [],
    errorMessage: "Hermes 分析失败",
  };
  viewModel.preview = {
    status: "empty",
    items: [],
  };
  viewModel.approval = {
    required: true,
    status: "none",
  };
  viewModel.execution = {
    status: "idle",
    progress: 0,
  };
  viewModel.result = {
    status: "empty",
    items: [],
  };
  viewModel.failureReview = createFailureReview({
    status: "failed",
    stage: "input_analysis",
    failureType: "review_required",
    severity: "error",
    businessImpact: "任务理解阶段未形成可用分析摘要，需要人工检查输入内容和参考图状态。",
    summary: "Hermes 分析失败，已生成安全复盘摘要。",
    possibleCauses: [
      "任务描述可能不完整。",
      "参考图解析可能失败。",
      "当前为只读预览模式，不会触发自动处理。",
    ],
    nextSteps: [
      "检查任务描述是否完整。",
      "检查参考图是否上传并可读。",
      "自动修复或生产操作能力需要在后续独立 Phase 设计。",
    ],
    manualActions: [
      "检查任务描述是否完整。",
      "检查参考图是否上传并可读。",
      "确认样本数据仍为脱敏演示内容。",
    ],
    blockedActions: [
      "不会自动 retry。",
      "不会自动 replan。",
      "不会触发 real-run。",
    ],
    safeLogStatus: {
      logsAvailable: false,
      executionPlanAvailable: false,
      debugArtifactAvailable: false,
    },
  });
  setStatus("failed");
  render();
}

function showPreviewFailed() {
  clearTimers();
  viewModel.preview = {
    status: "failed",
    items: [],
    errorMessage: "执行预览生成失败",
  };
  viewModel.approval = {
    required: true,
    status: "none",
  };
  viewModel.execution = {
    status: "idle",
    progress: 0,
  };
  viewModel.result = {
    status: "empty",
    items: [],
  };
  viewModel.failureReview = createFailureReview({
    status: "failed",
    stage: "apply_preview",
    failureType: "missing_preview",
    severity: "warning",
    businessImpact: "执行预览缺失会阻断候选方案确认，需要人工检查任务描述或样本 preview 字段。",
    summary: "执行预览生成失败，已展示安全复盘摘要。",
    possibleCauses: [
      "预览数据为空或参数不匹配。",
      "参考图数量或格式可能不适合当前预览。",
      "当前为只读预览模式，不会触发自动处理。",
    ],
    nextSteps: [
      "检查任务描述、参考图和画幅比例。",
      "修改任务后重新查看执行预览。",
      "自动修复或生产操作能力需要在后续独立 Phase 设计。",
    ],
    manualActions: [
      "检查任务描述、参考图和画幅比例。",
      "确认 Apply Preview 是否包含 candidate_id、actions 和缩略图。",
      "必要时修改任务后重新查看只读预览。",
    ],
    blockedActions: [
      "不会自动重新生成。",
      "不会自动 replan。",
      "不会触发 real-run。",
    ],
    safeLogStatus: {
      logsAvailable: false,
      executionPlanAvailable: false,
      debugArtifactAvailable: false,
    },
  });
  setStatus("failed");
  render();
}

async function confirmManualGate() {
  if (!viewModel || isManualGateConfirming) return;
  const fields = manualGatePreviewFields();
  const preflightError = manualGatePreflightError(fields);
  if (preflightError) {
    manualGateConfirmError = preflightError;
    render();
    return;
  }

  manualGateConfirmError = "";
  isManualGateConfirming = true;
  render();

  try {
    const response = await fetch("./api/manual-gate/confirm", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        taskId: viewModel.taskId,
        scope: "single_image",
        output_count: 1,
      }),
    });
    let payload = {};
    try {
      payload = await response.json();
    } catch (_parseError) {
      payload = {};
    }
    if (!response.ok) {
      throw new Error(payload && payload.message ? payload.message : "当前任务不能确认生成");
    }
    await loadTaskWorkflowForUi(viewModel.taskId, { forceRefresh: true });
  } catch (error) {
    manualGateConfirmError = error && error.message ? error.message : "当前任务不能确认生成";
  } finally {
    isManualGateConfirming = false;
    render();
  }
}

async function runSingleImageGeneration() {
  if (!viewModel || isSingleImageRunning) return;
  const fields = manualGatePreviewFields();
  const preflightError = manualGatePreflightError(fields);
  if (!fields.isConfirmed || preflightError) {
    singleImageRunError = preflightError || "请先确认生成";
    render();
    return;
  }

  singleImageRunError = "";
  isSingleImageRunning = true;
  render();

  try {
    const response = await fetch(`./api/tasks/${encodeURIComponent(viewModel.taskId)}/real-run-single-image`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        taskId: viewModel.taskId,
      }),
    });
    let payload = {};
    try {
      payload = await response.json();
    } catch (_parseError) {
      payload = {};
    }
    await loadTaskWorkflowForUi(viewModel.taskId, { forceRefresh: true });
    if (!response.ok) {
      singleImageRunError = payload && payload.message ? payload.message : "生成失败";
    }
  } catch (_error) {
    await loadTaskWorkflowForUi(viewModel.taskId, { forceRefresh: true });
    singleImageRunError = "生成失败";
  } finally {
    isSingleImageRunning = false;
    render();
  }
}

function cancelTask() {
  if (viewModel.execution.status !== "running") return;
  clearTimers();
  viewModel.execution = {
    status: "canceled",
    progress: viewModel.execution.progress,
  };
  viewModel.cancellation = {
    canCancel: false,
    canceledAt: new Date().toISOString(),
  };
  viewModel.result = {
    status: "empty",
    items: [],
  };
  viewModel.failureReview = createFailureReview({
    status: "needs_review",
    summary: "本次演示执行已停止，建议人工检查任务描述后再继续。",
    possibleCauses: [
      "任务被人工停止。",
      "当前为只读预览模式，不会触发自动恢复。",
    ],
    nextSteps: [
      "检查任务描述是否完整。",
      "修改任务后重新查看执行预览。",
    ],
  });
  setStatus("canceled");
  render();
}

function startRevise() {
  clearTimers();
  viewModel.composer = {
    mode: "revise",
    draftPrompt: viewModel.prompt,
    preserveReferences: true,
    preserveOptions: true,
  };
  render();
  elements.composerPrompt.focus();
}

function retryAnalysis() {
  elements.composerPrompt.value = viewModel.prompt;
  startParsing();
}

function retryPreview() {
  viewModel.preview = {
    status: "loading",
    items: [],
  };
  viewModel.approval = {
    required: true,
    status: "none",
  };
  setStatus("parsing");
  render();
  parsingTimer = setTimeout(() => {
    parsingTimer = null;
    setPreviewReady();
  }, 900);
}

async function resetMock() {
  clearTimers();
  revokeLocalReferences();
  previewRevision = 1;
  await loadTaskWorkflowForUi(DEFAULT_TASK_ID, { forceRefresh: true });
  await loadRecentTasksForUi({ forceRefresh: true });
}

function revokeLocalReferences() {
  if (!viewModel) return;
  for (const reference of viewModel.referenceImages) {
    if (reference.localUrl) URL.revokeObjectURL(reference.url);
  }
}

function addReferenceFiles(files) {
  const images = Array.from(files || []).filter((file) => file.type.startsWith("image/"));
  for (const file of images) {
    viewModel.referenceImages.push({
      id: `ref-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      name: file.name,
      url: URL.createObjectURL(file),
      localUrl: true,
    });
  }
  render();
}

function removeReference(referenceId) {
  const reference = viewModel.referenceImages.find((item) => item.id === referenceId);
  if (reference && reference.localUrl) URL.revokeObjectURL(reference.url);
  viewModel.referenceImages = viewModel.referenceImages.filter((item) => item.id !== referenceId);
  render();
}

function openLightbox(items, index, title) {
  if (!items.length) return;
  lightboxState = {
    open: true,
    items,
    index: Math.max(0, Math.min(index, items.length - 1)),
    title,
  };
  updateLightbox();
  elements.previewLightbox.classList.add("open");
  elements.previewLightbox.setAttribute("aria-hidden", "false");
}

function closeLightbox() {
  lightboxState.open = false;
  elements.previewLightbox.classList.remove("open");
  elements.previewLightbox.setAttribute("aria-hidden", "true");
}

function updateLightbox() {
  const item = lightboxState.items[lightboxState.index];
  if (!item) return;
  elements.lightboxImage.src = item.url;
  elements.lightboxTitle.textContent = lightboxDisplayTitle(item, lightboxState.title);
  elements.lightboxCounter.textContent = `${lightboxState.index + 1} / ${lightboxState.items.length}`;
}

function moveLightbox(direction) {
  if (!lightboxState.open || lightboxState.items.length < 2) return;
  const total = lightboxState.items.length;
  lightboxState.index = (lightboxState.index + direction + total) % total;
  updateLightbox();
}

elements.workflowTimeline.addEventListener("click", (event) => {
  const actionElement = event.target.closest("[data-action]");
  if (!actionElement) return;

  const action = actionElement.dataset.action;
  if (action === "open-preview") {
    const previewId = actionElement.dataset.previewId;
    const index = Number(actionElement.dataset.index || 0);
    viewModel.selectedPreviewId = previewId;
    viewModel.preview.selectedPreviewId = previewId;
    render();
    openLightbox(viewModel.preview.items, index, "执行预览");
  }
  if (action === "open-result") {
    openLightbox(viewModel.result.items, Number(actionElement.dataset.index || 0), "生成结果");
  }
  if (action === "modify-task") startRevise();
  if (action === "confirm-manual-gate") confirmManualGate();
  if (action === "run-single-image") runSingleImageGeneration();
  if (action === "cancel-task") cancelTask();
  if (action === "retry-analysis") retryAnalysis();
  if (action === "retry-preview") retryPreview();
});

elements.composerForm.addEventListener("submit", (event) => {
  event.preventDefault();
  startParsing();
});

elements.composerPrompt.addEventListener("input", () => {
  viewModel.composer.draftPrompt = elements.composerPrompt.value;
});

elements.modelSelector.addEventListener("change", () => {
  viewModel.options.model = elements.modelSelector.value;
});

elements.aspectRatioSelector.addEventListener("change", () => {
  viewModel.options.aspectRatio = elements.aspectRatioSelector.value;
});

elements.uploadReferenceBtn.addEventListener("click", () => {
  elements.referenceFileInput.click();
});

elements.referenceFileInput.addEventListener("change", (event) => {
  addReferenceFiles(event.target.files);
  event.target.value = "";
});

elements.referencePreviewList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-reference-id]");
  if (button) removeReference(button.dataset.referenceId);
});

elements.recentTaskList.addEventListener("click", (event) => {
  const card = event.target.closest("[data-task-id]");
  if (!card) return;
  loadTaskWorkflowForUi(card.dataset.taskId).catch((error) => {
    console.warn("[HermesConsole] read-only task load failed", {
      errorName: error && error.name ? error.name : "UnknownError",
      errorMessage: error && error.message ? error.message : "Task load failed",
    });
  });
});

elements.recentTaskList.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  const card = event.target.closest("[data-task-id]");
  if (!card) return;
  event.preventDefault();
  card.click();
});

for (const eventName of ["dragenter", "dragover"]) {
  elements.dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    elements.dropZone.classList.add("dragging");
  });
}

for (const eventName of ["dragleave", "drop"]) {
  elements.dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    elements.dropZone.classList.remove("dragging");
  });
}

elements.dropZone.addEventListener("drop", (event) => {
  addReferenceFiles(event.dataTransfer.files);
});

elements.mockAnalysisFailedBtn.addEventListener("click", () => {
  elements.composerPrompt.value = viewModel.prompt;
  startParsing({ failureMode: "analysis_failed" });
});

elements.mockPreviewFailedBtn.addEventListener("click", () => {
  elements.composerPrompt.value = viewModel.prompt;
  startParsing({ failureMode: "preview_failed" });
});

elements.refreshDataBtn.addEventListener("click", () => {
  refreshReadOnlyData().catch((error) => {
    console.warn("[HermesConsole] read-only refresh failed", {
      errorName: error && error.name ? error.name : "UnknownError",
      errorMessage: error && error.message ? error.message : "Refresh failed",
    });
  });
});

elements.resetMockBtn.addEventListener("click", resetMock);

elements.newTaskNav.addEventListener("click", () => {
  clearTimers();
  viewModel.composer = {
    mode: "create",
    draftPrompt: "",
    preserveReferences: true,
    preserveOptions: true,
  };
  setStatus("draft");
  viewModel.prompt = "";
  viewModel.title = "新的 Hermes 图像任务";
  viewModel.analysis = {
    status: "idle",
    intentSummary: "",
    referenceSummary: "",
    lockedElements: [],
  };
  viewModel.preview = {
    status: "empty",
    items: [],
  };
  viewModel.approval = {
    required: true,
    status: "none",
  };
  viewModel.execution = {
    status: "idle",
    progress: 0,
  };
  viewModel.result = {
    status: "empty",
    items: [],
  };
  viewModel.failureReview = createFailureReview({
    status: "no_failure",
    summary: "新任务尚未提交，暂无失败信息。",
    fallbackChain: [],
    safeLogStatus: {
      logsAvailable: false,
      executionPlanAvailable: false,
      debugArtifactAvailable: false,
    },
  });
  render();
  elements.composerPrompt.focus();
});

document.querySelectorAll("[data-lightbox-close]").forEach((element) => {
  element.addEventListener("click", closeLightbox);
});

elements.lightboxPrevBtn.addEventListener("click", () => moveLightbox(-1));
elements.lightboxNextBtn.addEventListener("click", () => moveLightbox(1));

document.addEventListener("keydown", (event) => {
  if (!lightboxState.open) return;
  if (event.key === "Escape") closeLightbox();
  if (event.key === "ArrowLeft") moveLightbox(-1);
  if (event.key === "ArrowRight") moveLightbox(1);
});

window.addEventListener("beforeunload", () => {
  clearTimers();
  revokeLocalReferences();
});

async function initializeConsole() {
  await loadTaskWorkflowForUi(DEFAULT_TASK_ID);
  await loadRecentTasksForUi();
}

initializeConsole().catch((error) => {
  console.error("Hermes Console initialization failed", error);
});
