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
  draft: "Draft",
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
  styleSelector: document.getElementById("styleSelector"),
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

const DEFAULT_TASK_ID = "mock_task_001";

let recentTasks = [];

let parsingTimer = null;
let progressTimer = null;
let previewRevision = 1;
let lightboxState = { open: false, items: [], index: 0, title: "" };
let latestTaskRequestSeq = 0;
let latestRecentRequestSeq = 0;
let latestRefreshSeq = 0;
let isRefreshing = false;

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
  if (!model) return "Loading";
  const source = model.dataSource || "unknown";
  const sourceLabel = source === "api_readonly"
    ? "API"
    : source === "static_json"
      ? "Static JSON"
      : source === "mock"
        ? "Mock"
        : source;
  const suffix = model.cacheHit ? " cached" : model.isFallback ? " fallback" : "";
  return `${sourceLabel}${suffix}`;
}

function dataSourceName(source) {
  if (source === "api_readonly") return "API";
  if (source === "static_json") return "Static JSON";
  if (source === "mock") return "Mock";
  return source || "Unknown";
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
      <span><strong>Data Source</strong>${escapeText(dataSourceName(model.dataSource))}</span>
      <span><strong>Fallback</strong>${model.isFallback ? "Yes" : "No"}</span>
      <span><strong>Cache</strong>${model.cacheHit ? "Cached" : "Fresh"}</span>
      <span><strong>Loaded</strong>${escapeText(formatLoadedAt(model.loadedAt))}</span>
      <span class="source-chain"><strong>Chain</strong>${escapeText(chainText)}</span>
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
  elements.refreshDataBtn.textContent = refreshing ? "Refreshing..." : "Refresh Data";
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
    elements.recentTaskList.innerHTML = `<p class="empty-note compact">No recent tasks</p>`;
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
            <span class="mini-status ${statusClass(task.status)}">${escapeText(task.statusLabel || task.status)}</span>
            <span>${escapeText(formatLoadedAt(task.updatedAt || task.loadedAt))}</span>
          </div>
          <div class="recent-source">${escapeText(dataSourceName(task.dataSource))}${task.cacheHit ? " cached" : task.isFallback ? " fallback" : ""}</div>
        </div>
      </div>
    </article>
  `).join("");
}

function renderHeader() {
  elements.taskTitle.textContent = viewModel.title;
  elements.taskPromptSummary.textContent = viewModel.prompt || "等待输入新的创作任务。";
  elements.statusBadge.textContent = STATUS_LABELS[viewModel.status] || viewModel.status;
  elements.statusBadge.className = `status-badge ${statusClass(viewModel.status)}`;
  updateDataSourceBadge();
}

function renderComposer() {
  elements.composerPrompt.value = viewModel.composer.draftPrompt;
  elements.modelSelector.value = displayModel(viewModel.options.model);
  if (!elements.modelSelector.value) {
    elements.modelSelector.value = "GPT Image 2.0";
  }
  elements.aspectRatioSelector.value = viewModel.options.aspectRatio;
  elements.styleSelector.value = viewModel.options.style;

  if (viewModel.composer.mode === "revise") {
    elements.composerModeHint.hidden = false;
    elements.composerModeHint.textContent = "正在修改当前任务，提交后将重新生成执行预览。";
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
  const steps = [
    renderTaskInputStep(),
    renderDataStatusStep(),
    renderAnalysisStep(),
    renderApplyPreviewStep(),
    renderExecutionStep(),
    renderResultStep(),
  ].filter(Boolean);
  elements.workflowTimeline.innerHTML = steps.join("");
}

function safeSummaryHtml() {
  if (!viewModel) return "";
  const summary = viewModel.errorSummary || {};
  const fallbackChain = Array.isArray(viewModel.fallbackChain) ? viewModel.fallbackChain : [];
  const details = [];

  if (viewModel.isFallback) {
    details.push(`Showing ${dataSourceName(viewModel.dataSource)} fallback data.`);
  }
  if (viewModel.status === "failed" || (viewModel.result && viewModel.result.status === "failed")) {
    details.push(`Task status: ${viewModel.status}`);
  }
  if (summary.errorName || summary.errorMessage) {
    details.push(`${summary.errorName || "Error"}: ${summary.errorMessage || "Read failed"}`);
  }
  if (fallbackChain.length) {
    details.push(`Fallback chain: ${fallbackChain.join(" > ")}`);
  }

  if (!details.length) return "";
  return `
    <div class="safe-summary">
      <strong>Safe summary</strong>
      ${details.map((item) => `<span>${escapeText(item)}</span>`).join("")}
    </div>
  `;
}

function renderDataStatusStep() {
  const summary = `${dataSourceName(viewModel.dataSource)} / ${viewModel.cacheHit ? "Cached" : "Fresh"} / ${viewModel.isFallback ? "Fallback" : "Primary"}`;
  return stepHtml({
    number: "D",
    title: "Read-only data",
    kicker: "Source / cache / fallback",
    state: viewModel.isFallback ? "running" : "done",
    body: `
      <div class="readonly-strip">
        <span class="readonly-pill">${escapeText(summary)}</span>
        <span class="readonly-pill">Loaded ${escapeText(formatLoadedAt(viewModel.loadedAt))}</span>
      </div>
      <details class="details-panel">
        <summary>Read-only details</summary>
        ${sourceMetaHtml(viewModel)}
        ${safeSummaryHtml() || `<p class="empty-note compact">No fallback details</p>`}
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
    kicker: viewModel.mode === "video" ? "Video placeholder" : "Image task",
    state: "done",
    body: `
      <p class="task-prompt">${escapeText(viewModel.prompt || "尚未提交任务。")}</p>
      <div class="tag-list" aria-label="Task options">
        <span class="tag">${escapeText(displayModel(viewModel.options.model))}</span>
        <span class="tag">${escapeText(viewModel.options.aspectRatio)}</span>
        <span class="tag">${escapeText(viewModel.options.style)}</span>
        <span class="tag">${escapeText(referenceText)}</span>
      </div>
    `,
  });
}

function renderAnalysisStep() {
  if (viewModel.analysis.status === "failed") {
    return stepHtml({
      number: "2",
      title: "Hermes 分析失败",
      kicker: "Analysis",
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
      kicker: "Parsing",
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
    kicker: "Intent / References / Locks",
    state: "done",
    body: `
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
      <div class="locked-list" aria-label="Locked elements">
        ${viewModel.analysis.lockedElements.map((item) => `<span class="locked-tag">${escapeText(item)}</span>`).join("")}
      </div>
    `,
  });
}

function renderApplyPreviewStep() {
  if (viewModel.preview.status === "loading") {
    return stepHtml({
      number: "3",
      title: "执行预览（Apply Preview）",
      kicker: "Structured apply_preview.json",
      state: "running",
      body: `
        <div class="preview-section">
          <div class="skeleton-grid">
            <div class="skeleton-thumb"></div>
            <div class="skeleton-thumb"></div>
            <div class="skeleton-thumb"></div>
            <div class="skeleton-thumb"></div>
          </div>
          <p class="empty-note">正在生成结构化执行预览。</p>
        </div>
      `,
    });
  }

  if (viewModel.preview.status === "failed") {
    return stepHtml({
      number: "3",
      title: "执行预览生成失败",
      kicker: "Apply Preview",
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
      title: "执行预览（Apply Preview）",
      kicker: "Structured apply_preview.json",
      state: "",
      body: `<p class="empty-note">No apply preview yet</p>`,
    });
  }

  const canApprove = viewModel.status === "waiting_approval" && viewModel.approval.status === "waiting";
  const previewBody = `
    <div class="preview-section">
      <div class="preview-grid">
        ${viewModel.preview.items.map((item, index) => `
          <button
            class="preview-thumb ${item.id === viewModel.selectedPreviewId ? "selected" : ""}"
            type="button"
            data-action="open-preview"
            data-preview-id="${item.id}"
            data-index="${index}"
            aria-label="打开 ${escapeText(item.title)}"
          >
            <img src="${item.url}" alt="${escapeText(item.description)}" />
            <span class="zoom-icon" aria-hidden="true">⌕</span>
          </button>
        `).join("")}
      </div>
      <div class="tag-list">
        <span class="tag">candidate_id: ${escapeText(selectedPreview()?.candidate_id || "-")}</span>
        <span class="tag">actions: ${escapeText(String(selectedPreview()?.actions.length || 0))}</span>
        <span class="tag">dry_run_compatible: true</span>
      </div>
      ${canApprove ? `
        <div class="approval-row">
          <div>
            <div class="step-title">修改任务 / 确认执行</div>
            <div class="approval-note">当前为 read-only preview，占位按钮不会触发真实执行。</div>
          </div>
          <div class="approval-actions">
            <button class="secondary-button" type="button" data-action="modify-task">修改任务</button>
            <button class="primary-button" type="button" disabled aria-disabled="true" title="Read-only preview phase">确认执行（只读预览）</button>
          </div>
        </div>
      ` : ""}
    </div>
  `;

  return stepHtml({
    number: "3",
    title: "执行预览（Apply Preview）",
    kicker: "Structured apply_preview.json",
    state: viewModel.preview.status === "ready" ? "done" : "",
    body: previewBody,
  });
}

function renderExecutionStep() {
  const hasRecoverableFailure = viewModel.analysis.status === "failed" || viewModel.preview.status === "failed";

  if (viewModel.execution.status === "running") {
    return stepHtml({
      number: "4",
      title: "执行中",
      kicker: "Read-only status",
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
            <span class="readonly-pill">只读展示，不提供取消或执行操作</span>
          </div>
        </div>
      `,
    });
  }

  if (viewModel.execution.status === "canceled") {
    return stepHtml({
      number: "4",
      title: "本次执行已停止，可修改任务后重新查看预览。",
      kicker: "Canceled",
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
      kicker: "Succeeded",
      state: "done",
      body: `
        <div class="progress-shell">
          <div class="progress-bar">
            <div class="progress-fill" style="width: 100%"></div>
          </div>
          <div class="progress-meta">
            <span>已展示安全归一化结果</span>
            <strong>100%</strong>
          </div>
        </div>
      `,
    });
  }

  return stepHtml({
    number: "4",
    title: hasRecoverableFailure ? "等待恢复" : viewModel.status === "waiting_approval" ? "等待确认" : "执行中",
    kicker: "Read-only gate",
    state: "",
    body: hasRecoverableFailure
      ? `<p class="empty-note">请修改任务后重新查看安全预览。</p>`
      : `<p class="empty-note">当前阶段仅展示执行状态，不触发真实执行。</p>`,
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

function renderSafeOutputs(outputs) {
  const entries = collectOutputEntries(outputs || {});
  if (!entries.length) {
    return `<p class="empty-note compact">No outputs yet</p>`;
  }

  return `
    <div class="output-list">
      ${entries.map((entry) => {
        const value = escapeText(entry.value);
        const label = escapeText(entry.label);
        const image = isImageOutput(entry.value)
          ? `<img src="${value}" alt="${label}" />`
          : "";
        return `
          <div class="output-card">
            ${image}
            <div>
              <strong>${label}</strong>
              <span>${value}</span>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function renderResultStep() {
  if (viewModel.result.status === "ready") {
    return stepHtml({
      number: "5",
      title: "生成结果",
      kicker: "Result",
      state: "done",
      body: `
        <div class="result-grid">
          ${viewModel.result.items.map((item, index) => `
            <button class="result-thumb" type="button" data-action="open-result" data-index="${index}" aria-label="打开结果图">
              <img src="${item.url}" alt="${escapeText(item.title)}" />
              <span class="zoom-icon" aria-hidden="true">⌕</span>
            </button>
          `).join("")}
        </div>
        ${renderSafeOutputs(viewModel.result.outputs)}
      `,
    });
  }

  return stepHtml({
    number: "5",
    title: "生成结果",
    kicker: "Result",
    state: "",
    body: renderSafeOutputs(viewModel.result.outputs),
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
    style: elements.styleSelector.value,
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
      intentSummary: "生成一张高质量商业海报，保留城市全景、飞行汽车、黄昏色调与赛博朋克风格。",
      referenceSummary: viewModel.referenceImages.length
        ? `已读取 ${viewModel.referenceImages.length} 张本地参考缩略图，仅用于前端 mock 展示。`
        : "没有参考图，使用 prompt 中的视觉要素生成执行预览。",
      lockedElements: ["构图：城市全景", "主体：飞行汽车", "色调：黄昏", "风格：赛博朋克"],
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
  setStatus("failed");
  render();
}

function confirmExecution() {
  if (viewModel.status !== "waiting_approval" || viewModel.approval.status !== "waiting") return;
  clearTimers();
  viewModel.approval.status = "approved";
  viewModel.execution = {
    status: "running",
    progress: 0,
    message: "Hermes 正在生成高质量结果",
  };
  viewModel.cancellation = {
    canCancel: true,
  };
  setStatus("running");
  render();

  progressTimer = setInterval(() => {
    const nextProgress = Math.min(100, viewModel.execution.progress + 8 + Math.floor(Math.random() * 9));
    viewModel.execution.progress = nextProgress;
    viewModel.execution.message = nextProgress < 72
      ? "Hermes 正在生成高质量结果"
      : "正在收束细节并准备结果";
    updateTimestamp();
    render();

    if (nextProgress >= 100) {
      completeExecution();
    }
  }, 420);
}

function completeExecution() {
  if (progressTimer) {
    clearInterval(progressTimer);
    progressTimer = null;
  }
  viewModel.execution = {
    status: "succeeded",
    progress: 100,
    message: "执行完成",
  };
  viewModel.result = {
    status: "ready",
    items: [resultItemFromPreview(selectedPreview())],
  };
  viewModel.cancellation = {
    canCancel: false,
  };
  setStatus("succeeded");
  render();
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
  elements.lightboxTitle.textContent = item.title || lightboxState.title;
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
    openLightbox(viewModel.preview.items, index, "Apply Preview");
  }
  if (action === "open-result") {
    openLightbox(viewModel.result.items, Number(actionElement.dataset.index || 0), "生成结果");
  }
  if (action === "modify-task") startRevise();
  if (action === "confirm-execution") confirmExecution();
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

elements.styleSelector.addEventListener("change", () => {
  viewModel.options.style = elements.styleSelector.value;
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
