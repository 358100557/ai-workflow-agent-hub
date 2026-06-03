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
  resetMockBtn: document.getElementById("resetMockBtn"),
  newTaskNav: document.getElementById("newTaskNav"),
  previewLightbox: document.getElementById("previewLightbox"),
  lightboxImage: document.getElementById("lightboxImage"),
  lightboxTitle: document.getElementById("lightboxTitle"),
  lightboxCounter: document.getElementById("lightboxCounter"),
  lightboxPrevBtn: document.getElementById("lightboxPrevBtn"),
  lightboxNextBtn: document.getElementById("lightboxNextBtn"),
};

const recentTasks = [
  ["未来都市概念海报", "Draft"],
  ["高尔夫广告图生成任务", "进行中"],
  ["产品发布主视觉", "已完成"],
  ["轻奢香氛广告图", "草稿"],
  ["运动品牌KV设计", "等待确认"],
];

let parsingTimer = null;
let progressTimer = null;
let previewRevision = 1;
let lightboxState = { open: false, items: [], index: 0, title: "" };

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

function previewItems(revision = 1) {
  const palettes = [
    ["#122B5B", "#2563eb", "#f97316", "#020617"],
    ["#243B63", "#7c3aed", "#38bdf8", "#111827"],
    ["#164E63", "#0891b2", "#facc15", "#0f172a"],
    ["#312E81", "#2563eb", "#fb7185", "#111827"],
  ];
  return palettes.map((palette, index) => {
    const id = `preview-r${revision}-${index + 1}`;
    return {
      id,
      candidate_id: `candidate-r${revision}-${index + 1}`,
      title: `Apply Preview ${index + 1}`,
      description: ["城市全景构图", "飞行汽车主体", "黄昏霓虹色调", "赛博朋克商业海报"][index],
      actions: ["解析意图", "保留锁定要素", "生成图像候选", "输出结果图"],
      dry_run_compatible: true,
      url: svgImage({
        title: `Preview ${index + 1}`,
        subtitle: `candidate_id: candidate-r${revision}-${index + 1}`,
        palette,
        variant: index,
      }),
    };
  });
}

function resultItemFromPreview(item) {
  return {
    id: `result-${item ? item.id : "mock"}`,
    title: "未来都市概念海报 - 生成结果",
    url: svgImage({
      title: "Final Result",
      subtitle: item ? `${item.candidate_id} · succeeded` : "mock result · succeeded",
      palette: ["#0f172a", "#2563eb", "#f97316", "#020617"],
      variant: 1,
    }),
  };
}

function createInitialViewModel() {
  const previews = previewItems(previewRevision);
  return {
    taskId: "mock-task-10a-001",
    title: "未来都市概念海报",
    mode: "image",
    status: "waiting_approval",
    prompt: "赛博朋克黄昏城市，飞行汽车穿过城市全景，商业海报质感。",
    referenceImages: [],
    options: {
      model: "Hermes 2.0",
      aspectRatio: "16:9",
      style: "赛博朋克",
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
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
      intentSummary: "生成一张未来都市主题的横版概念海报，强调城市纵深与商业视觉冲击。",
      referenceSummary: "当前任务未上传真实参考图，Hermes 使用 prompt 中的构图、主体和风格要素生成执行预览。",
      lockedElements: ["构图：城市全景", "主体：飞行汽车", "色调：黄昏", "风格：赛博朋克"],
    },
    preview: {
      status: "ready",
      selectedPreviewId: previews[0].id,
      items: previews,
    },
    approval: {
      required: true,
      status: "waiting",
    },
    execution: {
      status: "idle",
      progress: 0,
      message: "等待人工确认",
    },
    result: {
      status: "empty",
      items: [],
    },
  };
}

let viewModel = createInitialViewModel();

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
  renderRecentTasks();
  renderHeader();
  renderComposer();
  renderTimeline();
}

function renderRecentTasks() {
  elements.recentTaskList.innerHTML = recentTasks.map(([title, status], index) => `
    <article class="recent-card ${index === 0 ? "active" : ""}">
      <div class="recent-title">${escapeText(title)}</div>
      <div class="recent-meta">${escapeText(status)}</div>
    </article>
  `).join("");
}

function renderHeader() {
  elements.taskTitle.textContent = viewModel.title;
  elements.taskPromptSummary.textContent = viewModel.prompt || "等待输入新的创作任务。";
  elements.statusBadge.textContent = STATUS_LABELS[viewModel.status] || viewModel.status;
  elements.statusBadge.className = `status-badge ${statusClass(viewModel.status)}`;
}

function renderComposer() {
  elements.composerPrompt.value = viewModel.composer.draftPrompt;
  elements.modelSelector.value = viewModel.options.model;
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
    renderAnalysisStep(),
    renderApplyPreviewStep(),
    renderExecutionStep(),
    renderResultStep(),
  ].filter(Boolean);
  elements.workflowTimeline.innerHTML = steps.join("");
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
        <span class="tag">${escapeText(viewModel.options.model)}</span>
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
            <button class="secondary-button" type="button" data-action="retry-analysis">重新解析</button>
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
            <button class="secondary-button" type="button" data-action="retry-preview">重新生成预览</button>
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
      body: `<p class="empty-note">提交任务后会在这里显示 4 张执行预览缩略图。</p>`,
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
            <div class="approval-note">确认后将消耗 1 次生成额度</div>
          </div>
          <div class="approval-actions">
            <button class="secondary-button" type="button" data-action="modify-task">修改任务</button>
            <button class="primary-button" type="button" data-action="confirm-execution">确认执行</button>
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
      kicker: "Mock progress",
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
          <div>
            <div class="running-actions">
              <button class="danger-button" type="button" data-action="cancel-task">取消任务</button>
            </div>
          </div>
        </div>
      `,
    });
  }

  if (viewModel.execution.status === "canceled") {
    return stepHtml({
      number: "4",
      title: "本次执行已停止，可修改任务后重新生成预览。",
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
            <span>Hermes 已完成 mock 生成结果</span>
            <strong>100%</strong>
          </div>
        </div>
      `,
    });
  }

  return stepHtml({
    number: "4",
    title: hasRecoverableFailure ? "等待恢复" : viewModel.status === "waiting_approval" ? "等待确认" : "执行中",
    kicker: "Manual Gate required",
    state: "",
    body: hasRecoverableFailure
      ? `<p class="empty-note">请先重新解析 / 重新生成预览，或修改任务后重新开始。</p>`
      : `<p class="empty-note">只有点击确认执行后，mock 状态才会进入 running。</p>`,
  });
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
      `,
    });
  }

  return stepHtml({
    number: "5",
    title: "生成结果",
    kicker: "Result",
    state: "",
    body: `<p class="empty-note">确认执行并完成后，结果将在这里显示。</p>`,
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

function resetMock() {
  clearTimers();
  revokeLocalReferences();
  previewRevision = 1;
  viewModel = createInitialViewModel();
  render();
}

function revokeLocalReferences() {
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

render();
