const API_BASE = new URLSearchParams(window.location.search).get("api") || "http://127.0.0.1:8788";

const healthResult = document.getElementById("healthResult");
const healthBadge = document.getElementById("healthBadge");
const createResult = document.getElementById("createResult");
const runResult = document.getElementById("runResult");
const taskList = document.getElementById("taskList");
const modeSelect = document.getElementById("modeSelect");
const statusFilter = document.getElementById("statusFilter");
const categoryFilter = document.getElementById("categoryFilter");
const searchInput = document.getElementById("searchInput");
const detailResult = document.getElementById("detailResult");
const fileResult = document.getElementById("fileResult");
const fileActions = document.getElementById("fileActions");
const workflowSummary = document.getElementById("workflowSummary");
const workflowStages = document.getElementById("workflowStages");
const failedWorkflowPanel = document.getElementById("failedWorkflowPanel");
const failureReviewPanel = document.getElementById("failureReviewPanel");
const failureReviewSortSelect = document.getElementById("failureReviewSortSelect");
const failureReviewStatusFilter = document.getElementById("failureReviewStatusFilter");
const failureReviewDecisionFilter = document.getElementById("failureReviewDecisionFilter");
const failureReviewSearchInput = document.getElementById("failureReviewSearchInput");
const replanCandidatePanel = document.getElementById("replanCandidatePanel");
const replanCandidateSortSelect = document.getElementById("replanCandidateSortSelect");
const replanCandidateStatusFilter = document.getElementById("replanCandidateStatusFilter");
const replanCandidateTypeFilter = document.getElementById("replanCandidateTypeFilter");
const replanCandidateRiskFilter = document.getElementById("replanCandidateRiskFilter");
const replanCandidateSearchInput = document.getElementById("replanCandidateSearchInput");
const similarFailureMemoryPanel = document.getElementById("similarFailureMemoryPanel");
const failureMemoryPanel = document.getElementById("failureMemoryPanel");
const goldenMemoryPanel = document.getElementById("goldenMemoryPanel");
const goldenMemoryDetailPanel = document.getElementById("goldenMemoryDetailPanel");
const goldenMemoryStatusFilter = document.getElementById("goldenMemoryStatusFilter");
const applyPreviewGoldenMemoryPanel = document.getElementById("applyPreviewGoldenMemoryPanel");
const workflowCreateResult = document.getElementById("workflowCreateResult");
const reviewResult = document.getElementById("reviewResult");
const providerCapabilities = document.getElementById("providerCapabilities");

let currentTasks = [];
let currentWorkflows = [];
let selectedTaskId = "";
let selectedWorkflowId = "";
let selectedWorkflowDetail = null;
let videoProviderCapabilities = {};
let currentFailureReviews = [];
let currentFailureReviewContextStatus = "";
let currentReplanCandidates = [];
let currentReplanCandidateSummary = {};
let currentCandidateApplyPreviews = [];
let currentFailureMemory = [];
let currentSimilarFailureMemory = [];
let currentGoldenMemories = [];
let selectedGoldenMemoryId = "";

function renderJson(element, value) {
  element.textContent = JSON.stringify(value, null, 2);
}

function renderError(element, error) {
  element.textContent = error instanceof Error ? error.message : String(error);
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  const text = await response.text();
  let payload;
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = { raw: text };
  }
  if (!response.ok) {
    const detail = payload && payload.detail ? payload.detail : payload;
    throw new Error(typeof detail === "string" ? detail : JSON.stringify(detail, null, 2));
  }
  return payload;
}

function normalized(value) {
  return String(value || "").trim().toLowerCase();
}

function taskDisplayStatus(task) {
  const status = normalized(task.status);
  const location = normalized(task.location);
  if (status === "waiting_review") return "Waiting Review";
  if (status === "running" || location === "running") return "Running";
  if (status === "failed" || location === "failed") return "Failed";
  if (status === "done" || status === "success" || location === "done") return "Done";
  return "Created";
}

function workflowDisplayStatus(workflow) {
  const status = normalized(workflow.status);
  if (status === "waiting_review") return "Waiting Review";
  if (status === "success") return "Success";
  if (status === "done") return "Done";
  if (status === "failed") return "Failed";
  if (status === "running") return "Running";
  if (status === "pending") return "Pending";
  return "Created";
}

function stageDisplayStatus(status) {
  const value = normalized(status);
  if (value === "success") return "Success";
  if (value === "failed") return "Failed";
  if (value === "running") return "Running";
  if (value === "skipped") return "Skipped";
  if (value === "pending") return "Pending";
  return value ? value[0].toUpperCase() + value.slice(1) : "Pending";
}

function statusClass(status) {
  const value = normalized(status);
  if (value === "success" || value === "done") return "done";
  if (value === "failed") return "failed";
  if (value === "waiting review" || value === "waiting_review") return "waiting-review";
  if (value === "running") return "running";
  if (value === "pending" || value === "created") return "created";
  if (value === "skipped") return "muted";
  return value || "muted";
}

function makeStatusLabel(text) {
  const label = document.createElement("span");
  label.className = `status-label ${statusClass(text)}`;
  label.textContent = text;
  return label;
}

function reviewNeedsHuman(review) {
  return normalized(review.status) === "waiting_review" || normalized(review.decision) === "need_human_review";
}

function reviewAlreadyHandled(review) {
  return ["ignored", "resolved", "retry_requested", "replan_requested", "stopped", "cancelled"].includes(normalized(review.status))
    || ["ignored", "resolved", "retry_requested", "replan_requested", "stopped", "cancelled"].includes(normalized(review.decision));
}

function reviewField(review, field) {
  return String(review[field] || "");
}

function populateReviewSelect(select, reviews, field) {
  if (!select) return;
  const current = select.value || "all";
  const values = Array.from(new Set(reviews.map((review) => reviewField(review, field)).filter(Boolean))).sort();
  select.innerHTML = "";
  const all = document.createElement("option");
  all.value = "all";
  all.textContent = "All";
  select.appendChild(all);
  for (const value of values) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    select.appendChild(option);
  }
  select.value = values.includes(current) ? current : "all";
}

function setFailureReviews(reviews, contextStatus) {
  currentFailureReviews = Array.isArray(reviews) ? reviews.filter((item) => item && typeof item === "object") : [];
  currentFailureReviewContextStatus = contextStatus || "";
  populateReviewSelect(failureReviewStatusFilter, currentFailureReviews, "status");
  populateReviewSelect(failureReviewDecisionFilter, currentFailureReviews, "decision");
  renderFailureReviews();
}

function reviewMatchesFilters(review) {
  const statusFilterValue = failureReviewStatusFilter ? failureReviewStatusFilter.value : "all";
  const decisionFilterValue = failureReviewDecisionFilter ? failureReviewDecisionFilter.value : "all";
  if (statusFilterValue !== "all" && reviewField(review, "status") !== statusFilterValue) return false;
  if (decisionFilterValue !== "all" && reviewField(review, "decision") !== decisionFilterValue) return false;

  const query = normalized(failureReviewSearchInput ? failureReviewSearchInput.value : "");
  if (!query) return true;
  return [
    "review_id",
    "task_id",
    "trace_id",
    "step_id",
    "decision",
    "status",
    "error_type",
    "error",
    "reason",
    "summary",
  ].some((field) => normalized(reviewField(review, field)).includes(query));
}

function sortedFailureReviews() {
  const sortField = failureReviewSortSelect ? failureReviewSortSelect.value : "created_at";
  return [...currentFailureReviews].filter(reviewMatchesFilters).sort((a, b) => {
    const left = reviewField(a, sortField);
    const right = reviewField(b, sortField);
    if (sortField === "created_at" || sortField === "updated_at") {
      return right.localeCompare(left);
    }
    return left.localeCompare(right);
  });
}

function appendReviewField(container, label, value, className = "failure-review-field") {
  const item = document.createElement("div");
  item.className = className;
  item.textContent = `${label}: ${value || "-"}`;
  container.appendChild(item);
}

function metadataObject(value) {
  return value && typeof value === "object" && value.metadata && typeof value.metadata === "object"
    ? value.metadata
    : {};
}

function contextTags(value) {
  if (Array.isArray(value)) return value.filter(Boolean).map((item) => String(item));
  if (typeof value === "string") return value.split(",").map((item) => item.trim()).filter(Boolean);
  return [];
}

function relevantGoldenMemoryQuery(context) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(context || {})) {
    if (key === "tags") {
      for (const tag of contextTags(value)) params.append("tags", tag);
      continue;
    }
    if (value !== undefined && value !== null && String(value).trim()) {
      params.set(key, String(value).trim());
    }
  }
  params.set("limit", "2");
  return params.toString();
}

function relevantGoldenMemoryContextFromReview(review) {
  const metadata = metadataObject(review);
  return {
    source_type: "failure_review",
    task_id: review.task_id || selectedContextId(),
    review_id: review.review_id || "",
    step_id: review.step_id || "",
    error_type: review.error_type || metadata.error_type || "",
    action_type: review.action_type || metadata.action_type || "",
    candidate_action_type: review.candidate_action_type || metadata.candidate_action_type || "",
    scope: review.scope || metadata.scope || "",
    tags: contextTags(review.tags).length ? review.tags : metadata.tags,
    human_decision: review.decision || "",
  };
}

function relevantGoldenMemoryContextFromPreview(preview) {
  const metadata = metadataObject(preview);
  return {
    source_type: "apply_preview",
    task_id: preview.source_task_id || selectedContextId(),
    review_id: preview.source_review_id || "",
    step_id: preview.step_id || "",
    error_type: preview.error_type || metadata.error_type || "",
    action_type: preview.action_type || "",
    candidate_action_type: preview.candidate_action_type || preview.action_type || "",
    scope: preview.scope || metadata.scope || "",
    tags: contextTags(preview.tags).length ? preview.tags : metadata.tags,
    human_decision: preview.human_decision || metadata.human_decision || "",
  };
}

function clearApplyPreviewRelevantGoldenMemory() {
  if (applyPreviewGoldenMemoryPanel) applyPreviewGoldenMemoryPanel.innerHTML = "";
}

function openGoldenMemoryDetailFromReference(memoryId) {
  if (!memoryId) return;
  loadGoldenMemoryDetail(memoryId);
  const section = document.getElementById("goldenMemorySection");
  if (section && typeof section.scrollIntoView === "function") {
    section.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function renderRelevantGoldenMemoryItems(container, items) {
  container.innerHTML = "";
  const header = document.createElement("div");
  header.className = "relevant-golden-memory-header";
  const title = document.createElement("strong");
  title.textContent = "Relevant Golden Memory";
  header.appendChild(title);
  header.appendChild(makeStatusLabel("Reference only"));
  container.appendChild(header);

  const note = document.createElement("div");
  note.className = "failure-review-field";
  note.textContent = "仅供人工复盘参考";
  container.appendChild(note);

  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "failure-review-field";
    empty.textContent = "No relevant Golden Memory";
    container.appendChild(empty);
    return;
  }

  for (const memory of items.slice(0, 2)) {
    const card = document.createElement("div");
    card.className = "relevant-golden-memory-card";

    const cardTitle = document.createElement("div");
    cardTitle.className = "relevant-golden-memory-title";
    const name = document.createElement("strong");
    name.textContent = memory.title || memory.id || "Golden Memory";
    cardTitle.appendChild(name);
    cardTitle.appendChild(makeStatusLabel("Reference only"));
    if (memory.pinned) cardTitle.appendChild(makeStatusLabel("Pinned"));
    card.appendChild(cardTitle);

    appendReviewField(card, "match_reason", Array.isArray(memory.match_reason) ? memory.match_reason.join(", ") : "");
    appendReviewField(card, "scope", memory.scope);
    appendReviewField(card, "tags", Array.isArray(memory.tags) ? memory.tags.join(", ") : "");
    appendReviewField(card, "recommended_practice", memory.recommended_practice, "failure-review-text");
    if (memory.avoid_next_time) {
      const avoid = document.createElement("div");
      avoid.className = "relevant-golden-memory-avoid";
      avoid.textContent = `曾记录避免: ${memory.avoid_next_time}`;
      card.appendChild(avoid);
    }

    const actions = document.createElement("div");
    actions.className = "golden-memory-actions";
    actions.appendChild(makeButton("View Detail", () => openGoldenMemoryDetailFromReference(memory.id), false, "secondary"));
    card.appendChild(actions);
    container.appendChild(card);
  }
}

async function loadRelevantGoldenMemory(container, context) {
  if (!container) return;
  container.innerHTML = "";
  const loading = document.createElement("div");
  loading.className = "failure-review-field";
  loading.textContent = "Loading Relevant Golden Memory...";
  container.appendChild(loading);
  try {
    const query = relevantGoldenMemoryQuery(context);
    const data = await requestJson(`${API_BASE}/api/golden-memory/relevant?${query}`);
    const items = Array.isArray(data.items) ? data.items.filter((item) => item && typeof item === "object") : [];
    renderRelevantGoldenMemoryItems(container, items);
  } catch {
    renderRelevantGoldenMemoryItems(container, []);
  }
}

function reviewActionButtons(review) {
  const actions = document.createElement("div");
  actions.className = "failure-review-actions";
  if (reviewAlreadyHandled(review)) {
    actions.appendChild(makeStatusLabel("Handled"));
    return actions;
  }
  if (!reviewNeedsHuman(review)) {
    actions.appendChild(makeStatusLabel("Read Only"));
    return actions;
  }
  const actionItems = [
    ["Ignore", "ignore"],
    ["Resolve", "mark_resolved"],
    ["Request Retry", "request_retry"],
    ["Request Replan", "request_replan"],
    ["Stop", "stop"],
  ];
  for (const [label, action] of actionItems) {
    actions.appendChild(makeButton(label, () => submitFailureReviewAction(review, action), false, action === "stop" ? "" : "secondary"));
  }
  return actions;
}

function renderFailureReviews() {
  if (!failureReviewPanel) return;
  failureReviewPanel.innerHTML = "";
  if (!currentFailureReviews.length) {
    failureReviewPanel.textContent = "No failure reviews.";
    return;
  }

  const reviews = sortedFailureReviews();
  if (!reviews.length) {
    failureReviewPanel.textContent = "No failure reviews match the current filters.";
    return;
  }

  const header = document.createElement("div");
  header.className = "failure-review-field";
  const waitingCount = currentFailureReviews.filter(reviewNeedsHuman).length;
  header.textContent = `context_status: ${currentFailureReviewContextStatus || "-"} | reviews: ${currentFailureReviews.length} | waiting_review: ${waitingCount}`;
  failureReviewPanel.appendChild(header);

  for (const review of reviews) {
    const row = document.createElement("div");
    row.className = `failure-review-row ${reviewNeedsHuman(review) ? "waiting-review" : ""}`;

    const meta = document.createElement("div");
    meta.className = "failure-review-meta";

    const title = document.createElement("div");
    title.className = "failure-review-title";
    const id = document.createElement("strong");
    id.textContent = review.review_id || "review";
    title.appendChild(id);
    title.appendChild(makeStatusLabel(review.status || "created"));
    title.appendChild(makeStatusLabel(review.decision || "pending"));
    meta.appendChild(title);

    appendReviewField(meta, "task_id", review.task_id);
    appendReviewField(meta, "trace_id", review.trace_id);
    appendReviewField(meta, "step_id", review.step_id);
    appendReviewField(meta, "error_type", review.error_type);
    appendReviewField(meta, "reason", review.reason);
    appendReviewField(meta, "summary", review.summary);
    appendReviewField(meta, "error", review.error, "failure-review-text");
    appendReviewField(meta, "created_at", review.created_at);
    appendReviewField(meta, "updated_at", review.updated_at);
    const relevantPanel = document.createElement("div");
    relevantPanel.className = "relevant-golden-memory-panel";
    meta.appendChild(relevantPanel);
    loadRelevantGoldenMemory(relevantPanel, relevantGoldenMemoryContextFromReview(review));

    row.appendChild(meta);
    row.appendChild(reviewActionButtons(review));
    failureReviewPanel.appendChild(row);
  }
}

async function submitFailureReviewAction(review, action) {
  const taskId = review.task_id || selectedTaskId || selectedWorkflowId;
  if (!taskId || !review.review_id) {
    renderError(fileResult, "Missing task_id or review_id for failure review action.");
    return;
  }
  const reason = window.prompt(`Reason for ${action}`, "") || "";
  try {
    const data = await requestJson(`${API_BASE}/api/failure-reviews/action`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        task_id: taskId,
        review_id: review.review_id,
        action,
        reason,
        operator: "local_user",
        metadata: { source: "hermes_console" },
      }),
    });
    renderJson(fileResult, data);
    if (selectedWorkflowId) {
      await loadWorkflowDetail(selectedWorkflowId);
    } else if (selectedTaskId) {
      await loadTaskDetail(selectedTaskId);
    }
    await refreshAll();
  } catch (error) {
    renderError(fileResult, error);
  }
}

function candidateField(candidate, field) {
  return String(candidate[field] || "");
}

function populateCandidateSelect(select, candidates, field, defaults = []) {
  if (!select) return;
  const current = select.value || "all";
  const values = Array.from(
    new Set([
      ...defaults,
      ...candidates.map((candidate) => candidateField(candidate, field)).filter(Boolean),
    ]),
  ).sort();
  select.innerHTML = "";
  const all = document.createElement("option");
  all.value = "all";
  all.textContent = "All";
  select.appendChild(all);
  for (const value of values) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    select.appendChild(option);
  }
  select.value = values.includes(current) ? current : "all";
}

function setReplanCandidates(candidates, summary) {
  currentReplanCandidates = Array.isArray(candidates) ? candidates.filter((item) => item && typeof item === "object") : [];
  currentReplanCandidateSummary = summary && typeof summary === "object" ? summary : {};
  populateCandidateSelect(replanCandidateStatusFilter, currentReplanCandidates, "status", ["proposed", "selected", "dismissed"]);
  populateCandidateSelect(
    replanCandidateTypeFilter,
    currentReplanCandidates,
    "type",
    ["retry_step", "replan_step", "stop_task", "ignore_failure"],
  );
  populateCandidateSelect(replanCandidateRiskFilter, currentReplanCandidates, "risk_level", ["low", "medium", "high", "unknown"]);
  renderReplanCandidates();
}

function setCandidateApplyPreviews(previews) {
  currentCandidateApplyPreviews = Array.isArray(previews)
    ? previews.filter((item) => item && typeof item === "object").sort((a, b) => candidateField(b, "updated_at").localeCompare(candidateField(a, "updated_at")))
    : [];
}

function memoryField(memory, field) {
  return String(memory[field] || "");
}

function setFailureMemory(memoryEntries, similarEntries) {
  currentFailureMemory = Array.isArray(memoryEntries) ? memoryEntries.filter((item) => item && typeof item === "object") : [];
  currentSimilarFailureMemory = Array.isArray(similarEntries) ? similarEntries.filter((item) => item && typeof item === "object") : [];
  renderFailureMemory();
  renderSimilarFailureMemory();
}

function memoryActionType(memory) {
  return memoryField(memory, "candidate_action_type") || memoryField(memory, "action_type") || "-";
}

function renderFailureMemoryDetail(memory) {
  const lines = [
    "Phase 8 memory only, no execution.",
    `memory_id: ${memory.memory_id || ""}`,
    `source_task_id: ${memory.source_task_id || ""}`,
    `source_review_id: ${memory.source_review_id || ""}`,
    `source_decision_id: ${memory.source_decision_id || ""}`,
    `source_candidate_id: ${memory.source_candidate_id || ""}`,
    `source_preview_id: ${memory.source_preview_id || ""}`,
    `trace_id: ${memory.trace_id || ""}`,
    `plan_id: ${memory.plan_id || ""}`,
    `step_id: ${memory.step_id || ""}`,
    `error_type: ${memory.error_type || ""}`,
    `action_type: ${memoryActionType(memory)}`,
    `human_decision: ${memory.human_decision || ""}`,
    `candidate_status: ${memory.candidate_status || ""}`,
    `apply_preview_status: ${memory.apply_preview_status || ""}`,
    `final_handling_status: ${memory.final_handling_status || ""}`,
    `created_at: ${memory.created_at || ""}`,
    `updated_at: ${memory.updated_at || ""}`,
    "",
    "failure_memory.json summary:",
    JSON.stringify(memory, null, 2),
  ];
  fileResult.textContent = lines.join("\n");
}

function renderFailureMemoryRows(panel, entries, emptyText, mode) {
  if (!panel) return;
  panel.innerHTML = "";
  const header = document.createElement("div");
  header.className = "failure-review-field";
  header.textContent = mode === "similar"
    ? `Phase 8 memory only, no execution. similar records: ${entries.length}`
    : `Phase 8 memory only, no execution. recent failure memory: ${entries.length}/5`;
  panel.appendChild(header);
  if (!entries.length) {
    const empty = document.createElement("div");
    empty.className = "failure-review-field";
    empty.textContent = emptyText;
    panel.appendChild(empty);
    return;
  }
  for (const memory of entries) {
    const row = document.createElement("div");
    row.className = "failure-memory-row";

    const meta = document.createElement("div");
    meta.className = "failure-memory-meta";

    const title = document.createElement("div");
    title.className = "failure-memory-title";
    const id = document.createElement("strong");
    id.textContent = memory.memory_id || "failure_memory";
    title.appendChild(id);
    title.appendChild(makeStatusLabel(memory.error_type || "unknown_error"));
    title.appendChild(makeStatusLabel(memory.final_handling_status || "recorded"));
    meta.appendChild(title);

    appendReviewField(meta, "error_type", memory.error_type);
    appendReviewField(meta, "step_id", memory.step_id);
    appendReviewField(meta, "action_type", memoryActionType(memory));
    appendReviewField(meta, "human_decision", memory.human_decision);
    appendReviewField(meta, "apply_preview_status", memory.apply_preview_status);
    appendReviewField(meta, "created_at", memory.created_at);
    appendReviewField(meta, "source_task_id", memory.source_task_id);
    appendReviewField(meta, "source_review_id", memory.source_review_id);
    appendReviewField(meta, "source_decision_id", memory.source_decision_id);
    appendReviewField(meta, "source_candidate_id", memory.source_candidate_id);
    appendReviewField(meta, "source_preview_id", memory.source_preview_id);
    if (mode === "similar") {
      appendReviewField(meta, "similarity", `${memory.similarity_score || 0} ${Array.isArray(memory.similarity_reasons) ? memory.similarity_reasons.join("; ") : ""}`);
    }

    const actions = document.createElement("div");
    actions.className = "failure-memory-actions";
    actions.appendChild(makeButton("View Memory Detail", () => renderFailureMemoryDetail(memory), false, "secondary"));
    row.appendChild(meta);
    row.appendChild(actions);
    panel.appendChild(row);
  }
}

function renderFailureMemory() {
  renderFailureMemoryRows(failureMemoryPanel, currentFailureMemory, "No failure memory yet.", "recent");
}

function renderSimilarFailureMemory() {
  renderFailureMemoryRows(similarFailureMemoryPanel, currentSimilarFailureMemory, "No similar failure memory.", "similar");
}

function goldenMemoryField(memory, field) {
  const value = memory ? memory[field] : "";
  if (value === true) return "true";
  if (value === false) return "false";
  if (Array.isArray(value)) return value.join(", ");
  if (value && typeof value === "object") return JSON.stringify(value);
  return String(value || "");
}

function goldenMemoryTags(memory) {
  return Array.isArray(memory?.tags) ? memory.tags.join(", ") : "";
}

function goldenMemorySourceRefs(memory) {
  return Array.isArray(memory?.source_refs) ? memory.source_refs.filter((item) => item && typeof item === "object") : [];
}

function goldenMemoryStatus(memory) {
  return normalized(memory?.status || "draft") || "draft";
}

function appendGoldenMemoryField(container, label, value, className = "failure-review-field") {
  const item = document.createElement("div");
  item.className = className;
  let rendered = value;
  if (value === true) rendered = "true";
  if (value === false) rendered = "false";
  if (value === null || value === undefined || value === "") rendered = "-";
  if (Array.isArray(value) || (value && typeof value === "object")) rendered = JSON.stringify(value, null, 2);
  item.textContent = `${label}: ${rendered}`;
  container.appendChild(item);
}

function goldenMemoryApiListUrl() {
  const filter = goldenMemoryStatusFilter ? goldenMemoryStatusFilter.value : "all";
  const params = new URLSearchParams();
  if (filter === "pinned") {
    params.set("pinned", "true");
  } else if (filter && filter !== "all") {
    params.set("status", filter);
  }
  const query = params.toString();
  return `${API_BASE}/api/golden-memory${query ? `?${query}` : ""}`;
}

function renderGoldenMemoryList(limitWarning = null) {
  if (!goldenMemoryPanel) return;
  goldenMemoryPanel.innerHTML = "";
  const header = document.createElement("div");
  header.className = "failure-review-field";
  const warningText = limitWarning && limitWarning.limit_reached
    ? ` | limit_warning: ${limitWarning.approved_count} approved`
    : "";
  header.textContent = `Phase 9B management only, no execution. entries: ${currentGoldenMemories.length}${warningText}`;
  goldenMemoryPanel.appendChild(header);

  if (!currentGoldenMemories.length) {
    const empty = document.createElement("div");
    empty.className = "failure-review-field";
    empty.textContent = "No Golden Memory entries match the current filter.";
    goldenMemoryPanel.appendChild(empty);
    return;
  }

  for (const memory of currentGoldenMemories) {
    const status = goldenMemoryStatus(memory);
    const row = document.createElement("div");
    row.className = `golden-memory-row ${status}${memory.id === selectedGoldenMemoryId ? " selected" : ""}`;

    const meta = document.createElement("div");
    meta.className = "golden-memory-meta";

    const title = document.createElement("div");
    title.className = "golden-memory-title";
    const id = document.createElement("strong");
    id.textContent = memory.title || memory.id || "golden_memory";
    title.appendChild(id);
    title.appendChild(makeStatusLabel(status));
    if (memory.pinned) title.appendChild(makeStatusLabel("Pinned"));
    meta.appendChild(title);

    appendGoldenMemoryField(meta, "scope", memory.scope);
    appendGoldenMemoryField(meta, "tags", goldenMemoryTags(memory));
    appendGoldenMemoryField(meta, "pinned", memory.pinned === true);
    appendGoldenMemoryField(meta, "source_count", goldenMemorySourceRefs(memory).length);
    appendGoldenMemoryField(meta, "updated_at", memory.updated_at);

    const actions = document.createElement("div");
    actions.className = "golden-memory-actions";
    actions.appendChild(makeButton("View Memory Detail", () => loadGoldenMemoryDetail(memory.id), false, "secondary"));

    row.appendChild(meta);
    row.appendChild(actions);
    row.addEventListener("click", (event) => {
      if (event.target && event.target.tagName === "BUTTON") return;
      loadGoldenMemoryDetail(memory.id);
    });
    goldenMemoryPanel.appendChild(row);
  }
}

async function loadGoldenMemoryList() {
  if (!goldenMemoryPanel) return;
  goldenMemoryPanel.textContent = "Loading Golden Memory...";
  try {
    const data = await requestJson(goldenMemoryApiListUrl());
    currentGoldenMemories = Array.isArray(data.entries) ? data.entries.filter((item) => item && typeof item === "object") : [];
    renderGoldenMemoryList(data.limit_warning || null);
  } catch (error) {
    goldenMemoryPanel.textContent = "";
    renderError(goldenMemoryPanel, error);
  }
}

function addGoldenMemorySection(titleText) {
  const section = document.createElement("div");
  section.className = "golden-memory-detail-section";
  const title = document.createElement("h3");
  title.textContent = titleText;
  section.appendChild(title);
  return section;
}

function renderGoldenMemoryMatchCondition(section, memory) {
  const match = memory.match_condition && typeof memory.match_condition === "object"
    ? memory.match_condition
    : { logic: "all", conditions: [] };
  appendGoldenMemoryField(section, "logic", match.logic || "all");
  const conditions = Array.isArray(match.conditions) ? match.conditions : [];
  if (!conditions.length) {
    appendGoldenMemoryField(section, "conditions", "none");
    return;
  }
  conditions.forEach((condition, index) => {
    appendGoldenMemoryField(
      section,
      `condition_${index + 1}`,
      `${condition.field || "-"} ${condition.operator || "-"} ${Array.isArray(condition.value) ? condition.value.join(", ") : condition.value || "-"}`,
    );
  });
}

function renderGoldenMemorySourceRefs(section, memory) {
  const refs = goldenMemorySourceRefs(memory);
  if (!refs.length) {
    appendGoldenMemoryField(section, "source_refs", "Source archived");
    return;
  }
  refs.forEach((ref, index) => {
    const item = document.createElement("div");
    item.className = "golden-memory-source";
    appendGoldenMemoryField(item, `source_${index + 1}_type`, ref.source_type);
    appendGoldenMemoryField(item, "source_task_id", ref.source_task_id);
    appendGoldenMemoryField(item, "source_review_id", ref.source_review_id);
    appendGoldenMemoryField(item, "source_failure_memory_id", ref.source_failure_memory_id);
    appendGoldenMemoryField(item, "View Source", "Source link pending; Source archived if unavailable.");
    section.appendChild(item);
  });
}

function renderGoldenMemoryDetail(memory) {
  if (!goldenMemoryDetailPanel) return;
  selectedGoldenMemoryId = memory.id || "";
  renderGoldenMemoryList();
  goldenMemoryDetailPanel.innerHTML = "";

  const notice = document.createElement("div");
  notice.className = "failure-review-field";
  notice.textContent = "Phase 9B management only, no execution. Golden Memory is saved, read, approved, deprecated, and traced only.";
  goldenMemoryDetailPanel.appendChild(notice);

  const actions = document.createElement("div");
  actions.className = "golden-memory-actions";
  const status = goldenMemoryStatus(memory);
  if (status === "draft") {
    actions.appendChild(makeButton("Edit Draft", () => renderGoldenMemoryEditor(memory), false, "secondary"));
    actions.appendChild(makeButton("Approve Golden Memory", () => submitGoldenMemoryApprove(memory), false, "secondary"));
    actions.appendChild(makeButton("Deprecate Draft", () => submitGoldenMemoryDeprecate(memory), false, "secondary"));
  } else if (status === "approved") {
    actions.appendChild(makeButton("Deprecate Golden Memory", () => submitGoldenMemoryDeprecate(memory), false, "secondary"));
  } else {
    actions.appendChild(makeStatusLabel("Read Only"));
  }
  goldenMemoryDetailPanel.appendChild(actions);

  const summary = addGoldenMemorySection("Summary");
  appendGoldenMemoryField(summary, "id", memory.id);
  appendGoldenMemoryField(summary, "title", memory.title);
  appendGoldenMemoryField(summary, "status", memory.status);
  appendGoldenMemoryField(summary, "scope", memory.scope);
  appendGoldenMemoryField(summary, "pinned", memory.pinned === true);
  appendGoldenMemoryField(summary, "confidence", memory.confidence);
  appendGoldenMemoryField(summary, "human_approved", memory.human_approved === true);
  goldenMemoryDetailPanel.appendChild(summary);

  const content = addGoldenMemorySection("Best Practice");
  appendGoldenMemoryField(content, "problem_pattern", memory.problem_pattern, "failure-review-text");
  appendGoldenMemoryField(content, "root_cause", memory.root_cause, "failure-review-text");
  appendGoldenMemoryField(content, "recommended_practice", memory.recommended_practice, "failure-review-text");
  appendGoldenMemoryField(content, "avoid_next_time", memory.avoid_next_time, "failure-review-text");
  appendGoldenMemoryField(content, "tags", goldenMemoryTags(memory));
  goldenMemoryDetailPanel.appendChild(content);

  const match = addGoldenMemorySection("Match Condition");
  renderGoldenMemoryMatchCondition(match, memory);
  goldenMemoryDetailPanel.appendChild(match);

  const refs = addGoldenMemorySection("Source Refs");
  renderGoldenMemorySourceRefs(refs, memory);
  goldenMemoryDetailPanel.appendChild(refs);

  const timeline = addGoldenMemorySection("Metadata / Timeline");
  appendGoldenMemoryField(timeline, "created_at", memory.created_at);
  appendGoldenMemoryField(timeline, "updated_at", memory.updated_at);
  appendGoldenMemoryField(timeline, "approved_at", memory.approved_at);
  appendGoldenMemoryField(timeline, "deprecated_at", memory.deprecated_at);
  appendGoldenMemoryField(timeline, "deprecated_reason", memory.deprecated_reason);
  appendGoldenMemoryField(timeline, "supersedes_approved_id", memory.supersedes_approved_id);
  goldenMemoryDetailPanel.appendChild(timeline);
}

async function loadGoldenMemoryDetail(memoryId) {
  if (!memoryId || !goldenMemoryDetailPanel) return;
  goldenMemoryDetailPanel.textContent = "Loading Golden Memory detail...";
  try {
    const data = await requestJson(`${API_BASE}/api/golden-memory/${encodeURIComponent(memoryId)}`);
    renderGoldenMemoryDetail(data.entry || {});
  } catch (error) {
    goldenMemoryDetailPanel.textContent = "";
    renderError(goldenMemoryDetailPanel, error);
  }
}

function addGoldenMemoryInput(form, labelText, value, options = {}) {
  const wrapper = document.createElement("div");
  const label = document.createElement("label");
  label.textContent = labelText;
  wrapper.appendChild(label);
  let input;
  if (options.checkbox) {
    label.className = "checkbox-line";
    input = document.createElement("input");
    input.type = "checkbox";
    input.checked = value === true;
    label.textContent = "";
    label.appendChild(input);
    const text = document.createElement("span");
    text.textContent = labelText;
    label.appendChild(text);
  } else if (options.multiline) {
    input = document.createElement("textarea");
    input.rows = options.rows || 3;
    input.value = String(value || "");
    wrapper.appendChild(input);
  } else {
    input = document.createElement("input");
    input.type = "text";
    input.value = String(value || "");
    wrapper.appendChild(input);
  }
  form.appendChild(wrapper);
  return input;
}

function renderGoldenMemoryEditor(memory) {
  if (!goldenMemoryDetailPanel) return;
  goldenMemoryDetailPanel.innerHTML = "";
  const notice = document.createElement("div");
  notice.className = "failure-review-field";
  notice.textContent = "Edit Draft only. Immutable fields, source_refs, approval metadata, and status are managed by the store.";
  goldenMemoryDetailPanel.appendChild(notice);

  const form = document.createElement("div");
  form.className = "golden-memory-editor";
  const titleInput = addGoldenMemoryInput(form, "title", memory.title);
  const problemInput = addGoldenMemoryInput(form, "problem_pattern", memory.problem_pattern, { multiline: true });
  const rootCauseInput = addGoldenMemoryInput(form, "root_cause", memory.root_cause, { multiline: true });
  const practiceInput = addGoldenMemoryInput(form, "recommended_practice", memory.recommended_practice, { multiline: true });
  const avoidInput = addGoldenMemoryInput(form, "avoid_next_time", memory.avoid_next_time, { multiline: true });
  const tagsInput = addGoldenMemoryInput(form, "tags", goldenMemoryTags(memory));
  const scopeInput = addGoldenMemoryInput(form, "scope", memory.scope);
  const matchInput = addGoldenMemoryInput(
    form,
    "match_condition JSON",
    JSON.stringify(memory.match_condition || { logic: "all", conditions: [] }, null, 2),
    { multiline: true, rows: 6 },
  );
  const pinnedInput = addGoldenMemoryInput(form, "pinned", memory.pinned === true, { checkbox: true });
  goldenMemoryDetailPanel.appendChild(form);

  const actions = document.createElement("div");
  actions.className = "golden-memory-actions";
  actions.appendChild(makeButton("Save Draft", () => saveGoldenMemoryDraft(memory, {
    titleInput,
    problemInput,
    rootCauseInput,
    practiceInput,
    avoidInput,
    tagsInput,
    scopeInput,
    matchInput,
    pinnedInput,
  })));
  actions.appendChild(makeButton("Cancel", () => renderGoldenMemoryDetail(memory), false, "secondary"));
  actions.appendChild(makeButton("Approve Golden Memory", () => submitGoldenMemoryApprove(memory), false, "secondary"));
  actions.appendChild(makeButton("Deprecate Draft", () => submitGoldenMemoryDeprecate(memory), false, "secondary"));
  goldenMemoryDetailPanel.appendChild(actions);
}

async function saveGoldenMemoryDraft(memory, inputs) {
  if (!memory.id) return;
  let matchCondition;
  try {
    matchCondition = JSON.parse(inputs.matchInput.value || "{}");
  } catch (error) {
    renderError(fileResult, `match_condition JSON is invalid: ${error.message}`);
    return;
  }
  const payload = {
    title: inputs.titleInput.value,
    problem_pattern: inputs.problemInput.value,
    root_cause: inputs.rootCauseInput.value,
    recommended_practice: inputs.practiceInput.value,
    avoid_next_time: inputs.avoidInput.value,
    tags: inputs.tagsInput.value.split(",").map((item) => item.trim()).filter(Boolean),
    scope: inputs.scopeInput.value,
    match_condition: matchCondition,
    pinned: inputs.pinnedInput.checked,
  };
  try {
    const data = await requestJson(`${API_BASE}/api/golden-memory/${encodeURIComponent(memory.id)}/draft`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    renderJson(fileResult, data);
    await loadGoldenMemoryList();
    renderGoldenMemoryDetail(data.entry || {});
  } catch (error) {
    renderError(fileResult, error);
  }
}

async function submitGoldenMemoryApprove(memory) {
  if (!memory.id) return;
  try {
    const data = await requestJson(`${API_BASE}/api/golden-memory/${encodeURIComponent(memory.id)}/approve`, {
      method: "POST",
    });
    renderJson(fileResult, data);
    await loadGoldenMemoryList();
    renderGoldenMemoryDetail(data.entry || {});
  } catch (error) {
    renderError(fileResult, error);
  }
}

async function submitGoldenMemoryDeprecate(memory) {
  if (!memory.id) return;
  const refs = goldenMemorySourceRefs(memory);
  const reason = window.prompt(
    [
      "Deprecated reason is required.",
      `current status: ${memory.status || "-"}`,
      `pinned: ${memory.pinned === true ? "true" : "false"}`,
      `source_refs: ${refs.length}`,
      `supersedes_approved_id: ${memory.supersedes_approved_id || "-"}`,
      `updated_at: ${memory.updated_at || "-"}`,
    ].join("\n"),
    "",
  );
  if (reason === null) return;
  if (!reason.trim()) {
    renderError(fileResult, "golden_memory_deprecate_reason_required");
    return;
  }
  try {
    const data = await requestJson(`${API_BASE}/api/golden-memory/${encodeURIComponent(memory.id)}/deprecate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deprecated_reason: reason }),
    });
    renderJson(fileResult, data);
    await loadGoldenMemoryList();
    renderGoldenMemoryDetail(data.entry || {});
  } catch (error) {
    renderError(fileResult, error);
  }
}

function previewErrorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function alertPreviewError(message) {
  if (typeof window !== "undefined" && typeof window.alert === "function") {
    window.alert(message);
  }
}

function upsertCandidateApplyPreview(preview) {
  if (!preview || typeof preview !== "object" || !preview.preview_id) {
    return null;
  }
  const index = currentCandidateApplyPreviews.findIndex((item) => item.preview_id === preview.preview_id);
  if (index >= 0) {
    currentCandidateApplyPreviews[index] = preview;
  } else {
    currentCandidateApplyPreviews.push(preview);
  }
  setCandidateApplyPreviews(currentCandidateApplyPreviews);
  renderReplanCandidates();
  return preview;
}

function upsertCandidateApplyPreviews(previews) {
  if (!Array.isArray(previews)) return [];
  for (const preview of previews) {
    if (preview && typeof preview === "object" && preview.preview_id) {
      const index = currentCandidateApplyPreviews.findIndex((item) => item.preview_id === preview.preview_id);
      if (index >= 0) {
        currentCandidateApplyPreviews[index] = preview;
      } else {
        currentCandidateApplyPreviews.push(preview);
      }
    }
  }
  setCandidateApplyPreviews(currentCandidateApplyPreviews);
  renderReplanCandidates();
  return previews;
}

async function refreshCandidateApplyPreviewsForCandidate(taskId, candidateId) {
  const data = await requestJson(
    `${API_BASE}/api/candidate-apply-previews?task_id=${encodeURIComponent(taskId)}&candidate_id=${encodeURIComponent(candidateId)}`,
  );
  return upsertCandidateApplyPreviews(data.previews || []);
}

async function refreshSelectedDetail() {
  if (selectedWorkflowId) {
    await loadWorkflowDetail(selectedWorkflowId);
  } else if (selectedTaskId) {
    await loadTaskDetail(selectedTaskId);
  }
}

function selectedContextId() {
  return selectedTaskId || selectedWorkflowId || "";
}

function contextIdForCandidate(candidate) {
  return selectedContextId() || candidateField(candidate, "task_id");
}

function contextIdForPreview(preview) {
  return selectedContextId() || candidateField(preview, "source_task_id");
}

function candidateMatchesFilters(candidate) {
  const statusValue = replanCandidateStatusFilter ? replanCandidateStatusFilter.value : "all";
  const typeValue = replanCandidateTypeFilter ? replanCandidateTypeFilter.value : "all";
  const riskValue = replanCandidateRiskFilter ? replanCandidateRiskFilter.value : "all";
  if (statusValue !== "all" && candidateField(candidate, "status") !== statusValue) return false;
  if (typeValue !== "all" && candidateField(candidate, "type") !== typeValue) return false;
  if (riskValue !== "all" && candidateField(candidate, "risk_level") !== riskValue) return false;

  const query = normalized(replanCandidateSearchInput ? replanCandidateSearchInput.value : "");
  if (!query) return true;
  return [
    "candidate_id",
    "task_id",
    "step_id",
    "source_review_id",
    "source_decision_id",
    "summary",
    "reason",
  ].some((field) => normalized(candidateField(candidate, field)).includes(query));
}

function sortedReplanCandidates() {
  const sortField = replanCandidateSortSelect ? replanCandidateSortSelect.value : "created_at";
  return [...currentReplanCandidates].filter(candidateMatchesFilters).sort((a, b) => {
    const left = candidateField(a, sortField);
    const right = candidateField(b, sortField);
    if (sortField === "created_at" || sortField === "updated_at") {
      return right.localeCompare(left);
    }
    return left.localeCompare(right);
  });
}

function renderCandidateDetails(candidate) {
  clearApplyPreviewRelevantGoldenMemory();
  renderJson(fileResult, candidate);
}

function previewsForCandidate(candidate) {
  const candidateId = candidateField(candidate, "candidate_id");
  return currentCandidateApplyPreviews
    .filter((preview) => candidateField(preview, "candidate_id") === candidateId)
    .sort((a, b) => candidateField(b, "updated_at").localeCompare(candidateField(a, "updated_at")));
}

function latestPreviewForCandidate(candidate) {
  return previewsForCandidate(candidate)[0] || null;
}

function renderApplyPreview(preview) {
  const lines = [
    "Phase 7 preview only, no execution.",
    "apply_preview.json",
    `preview_id: ${preview.preview_id || ""}`,
    `candidate_id: ${preview.candidate_id || ""}`,
    `status: ${preview.status || ""}`,
    `action_type: ${preview.action_type || ""}`,
    `risk: ${preview.risk || ""}`,
    `execution_allowed: ${preview.execution_allowed === true ? "true" : "false"}`,
    `source_task_id: ${preview.source_task_id || ""}`,
    `source_review_id: ${preview.source_review_id || ""}`,
    `source_decision_id: ${preview.source_decision_id || ""}`,
    `trace_id: ${preview.trace_id || ""}`,
    `plan_id: ${preview.plan_id || ""}`,
    `step_id: ${preview.step_id || ""}`,
    `summary: ${preview.summary || ""}`,
    "",
    "planned_changes:",
    ...(Array.isArray(preview.planned_changes) ? preview.planned_changes.map((item) => `- ${item}`) : []),
    "",
    "affected_files:",
    ...(Array.isArray(preview.affected_files) && preview.affected_files.length ? preview.affected_files.map((item) => `- ${item}`) : ["-"]),
    "",
    "expected_outputs:",
    ...(Array.isArray(preview.expected_outputs) ? preview.expected_outputs.map((item) => `- ${item}`) : []),
    "",
    "apply_preview.json:",
    JSON.stringify(preview, null, 2),
  ];
  fileResult.textContent = lines.join("\n");
  if (preview && preview.preview_id) {
    loadRelevantGoldenMemory(applyPreviewGoldenMemoryPanel, relevantGoldenMemoryContextFromPreview(preview));
  } else {
    clearApplyPreviewRelevantGoldenMemory();
  }
}

function candidateActionButtons(candidate) {
  const actions = document.createElement("div");
  actions.className = "replan-candidate-actions";
  const status = normalized(candidate.status);
  const preview = latestPreviewForCandidate(candidate);
  actions.appendChild(makeButton("Details", () => renderCandidateDetails(candidate), false, "secondary"));
  if (preview) {
    actions.appendChild(makeStatusLabel(`Preview ${preview.status || "created"}`));
    actions.appendChild(makeButton("View Apply Preview", () => renderApplyPreview(preview), false, "secondary"));
    if (normalized(preview.status) === "preview_created") {
      actions.appendChild(makeButton("Approve Preview", () => submitCandidateApplyPreviewStatus(preview, "approved"), false, "secondary"));
      actions.appendChild(makeButton("Cancel Preview", () => submitCandidateApplyPreviewStatus(preview, "canceled"), false, "secondary"));
    }
  }
  if (status === "proposed") {
    actions.appendChild(makeButton("Mark Selected", () => submitReplanCandidateStatus(candidate, "selected"), false, "secondary"));
    actions.appendChild(makeButton("Dismiss", () => submitReplanCandidateStatus(candidate, "dismissed"), false, "secondary"));
    return actions;
  }
  if (status === "selected") {
    if (!preview) {
      actions.appendChild(makeButton("Generate Apply Preview", () => submitCandidateApplyPreviewCreate(candidate), false, "secondary"));
    }
    actions.appendChild(makeButton("Dismiss", () => submitReplanCandidateStatus(candidate, "dismissed"), false, "secondary"));
    return actions;
  }
  if (status === "dismissed") {
    actions.appendChild(makeStatusLabel("Dismissed"));
    return actions;
  }
  actions.appendChild(makeStatusLabel("Read Only"));
  return actions;
}

function renderReplanCandidates() {
  if (!replanCandidatePanel) return;
  replanCandidatePanel.innerHTML = "";
  if (!currentReplanCandidates.length) {
    replanCandidatePanel.textContent = "No replan candidates.";
    return;
  }

  const candidates = sortedReplanCandidates();
  if (!candidates.length) {
    replanCandidatePanel.textContent = "No replan candidates match the current filters.";
    return;
  }

  const summary = currentReplanCandidateSummary || {};
  const header = document.createElement("div");
  header.className = "failure-review-field";
  header.textContent = `Phase 7 preview only, no execution. candidates: ${summary.total ?? currentReplanCandidates.length} | proposed: ${summary.proposed_count || 0} | selected: ${summary.selected_count || 0} | dismissed: ${summary.dismissed_count || 0} | apply_previews: ${currentCandidateApplyPreviews.length}`;
  replanCandidatePanel.appendChild(header);

  for (const candidate of candidates) {
    const row = document.createElement("div");
    row.className = "replan-candidate-row";

    const meta = document.createElement("div");
    meta.className = "replan-candidate-meta";

    const title = document.createElement("div");
    title.className = "replan-candidate-title";
    const id = document.createElement("strong");
    id.textContent = candidate.candidate_id || "candidate";
    title.appendChild(id);
    title.appendChild(makeStatusLabel(candidate.status || "proposed"));
    title.appendChild(makeStatusLabel(candidate.type || "replan_step"));
    title.appendChild(makeStatusLabel(candidate.risk_level || "unknown"));
    meta.appendChild(title);

    appendReviewField(meta, "title", candidate.title);
    appendReviewField(meta, "summary", candidate.summary);
    appendReviewField(meta, "reason", candidate.reason);
    appendReviewField(meta, "expected_action", candidate.expected_action);
    appendReviewField(meta, "source_review_id", candidate.source_review_id);
    appendReviewField(meta, "source_decision_id", candidate.source_decision_id);
    appendReviewField(meta, "task_id", candidate.task_id);
    appendReviewField(meta, "trace_id", candidate.trace_id);
    appendReviewField(meta, "plan_id", candidate.plan_id);
    appendReviewField(meta, "step_id", candidate.step_id);
    appendReviewField(meta, "created_at", candidate.created_at);
    appendReviewField(meta, "updated_at", candidate.updated_at);
    const latestPreview = latestPreviewForCandidate(candidate);
    if (latestPreview) {
      appendReviewField(meta, "apply_preview_id", latestPreview.preview_id);
      appendReviewField(meta, "apply_preview_status", latestPreview.status);
      appendReviewField(meta, "execution_allowed", latestPreview.execution_allowed === true ? "true" : "false");
    }
    if (candidate.metadata && candidate.metadata.missing_source) {
      appendReviewField(meta, "source", "missing_source", "failure-review-text");
    }

    row.appendChild(meta);
    row.appendChild(candidateActionButtons(candidate));
    replanCandidatePanel.appendChild(row);
  }
}

async function submitCandidateApplyPreviewCreate(candidate) {
  const taskId = contextIdForCandidate(candidate);
  if (!taskId || !candidate.candidate_id) {
    renderError(fileResult, "Missing task_id or candidate_id for apply preview.");
    return;
  }
  const reason = window.prompt("Reason for apply preview", "") || "";
  try {
    fileResult.textContent = "Creating apply preview...";
    const data = await requestJson(`${API_BASE}/api/candidate-apply-previews/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        task_id: taskId,
        candidate_id: candidate.candidate_id,
        trace_id: candidate.trace_id || "",
        source_review_id: candidate.source_review_id || "",
        source_decision_id: candidate.source_decision_id || "",
        plan_id: candidate.plan_id || "",
        step_id: candidate.step_id || "",
        reason,
        operator: "local_user",
      }),
    });
    const preview = upsertCandidateApplyPreview(data.preview || {});
    await refreshCandidateApplyPreviewsForCandidate(taskId, candidate.candidate_id);
    await refreshSelectedDetail();
    await refreshAll();
    const latestPreview = preview ? currentCandidateApplyPreviews.find((item) => item.preview_id === preview.preview_id) || preview : latestPreviewForCandidate(candidate);
    renderApplyPreview(latestPreview || {});
  } catch (error) {
    const message = `Apply preview create failed: ${previewErrorMessage(error)}`;
    renderError(fileResult, message);
    alertPreviewError(message);
  }
}

async function submitCandidateApplyPreviewStatus(preview, status) {
  const taskId = contextIdForPreview(preview);
  if (!taskId || !preview.preview_id) {
    renderError(fileResult, "Missing task_id or preview_id for apply preview status update.");
    return;
  }
  const reason = window.prompt(`Reason for ${status}`, "") || "";
  try {
    fileResult.textContent = `Updating apply preview status to ${status}...`;
    const data = await requestJson(`${API_BASE}/api/candidate-apply-previews/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        task_id: taskId,
        preview_id: preview.preview_id,
        status,
        reason,
        operator: "local_user",
      }),
    });
    const updatedPreview = upsertCandidateApplyPreview(data.preview || {});
    if (updatedPreview && updatedPreview.candidate_id) {
      await refreshCandidateApplyPreviewsForCandidate(taskId, updatedPreview.candidate_id);
    }
    await refreshSelectedDetail();
    await refreshAll();
    const latestPreview = updatedPreview ? currentCandidateApplyPreviews.find((item) => item.preview_id === updatedPreview.preview_id) || updatedPreview : data.preview;
    renderApplyPreview(latestPreview || {});
  } catch (error) {
    const message = `Apply preview status update failed: ${previewErrorMessage(error)}`;
    renderError(fileResult, message);
    alertPreviewError(message);
  }
}

async function submitReplanCandidateStatus(candidate, status) {
  const taskId = candidate.task_id || selectedTaskId || selectedWorkflowId;
  if (!taskId || !candidate.candidate_id) {
    renderError(fileResult, "Missing task_id or candidate_id for replan candidate status update.");
    return;
  }
  if (normalized(candidate.status) === normalized(status)) {
    renderError(fileResult, `Candidate already has status: ${status}`);
    return;
  }
  const reason = window.prompt(`Reason for ${status}`, "") || "";
  try {
    const data = await requestJson(`${API_BASE}/api/replan-candidates/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        task_id: taskId,
        candidate_id: candidate.candidate_id,
        status,
        reason,
        operator: "local_user",
      }),
    });
    clearApplyPreviewRelevantGoldenMemory();
    renderJson(fileResult, data);
    if (selectedWorkflowId) {
      await loadWorkflowDetail(selectedWorkflowId);
    } else if (selectedTaskId) {
      await loadTaskDetail(selectedTaskId);
    }
    await refreshAll();
  } catch (error) {
    renderError(fileResult, error);
  }
}


function makeButton(text, handler, disabled = false, variant = "") {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  button.disabled = disabled;
  if (variant) button.className = variant;
  button.addEventListener("click", handler);
  return button;
}

function numberValue(id, fallback) {
  const value = Number(document.getElementById(id).value);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function selectedProviderCapabilities() {
  const provider = document.getElementById("videoProviderSelect").value;
  return videoProviderCapabilities[provider] || null;
}

function providerDefaultModel(capabilities) {
  const models = Array.isArray(capabilities?.models) ? capabilities.models : [];
  const defaultModel = models.find((item) => item.default) || models[0];
  return defaultModel ? defaultModel.model : "";
}

function renderProviderCapabilities() {
  const capabilities = selectedProviderCapabilities();
  if (!capabilities) {
    providerCapabilities.textContent = "Provider capabilities unavailable.";
    return;
  }
  const features = capabilities.features || {};
  const duration = capabilities.duration || {};
  const fps = capabilities.fps || {};
  const lines = [
    `provider: ${capabilities.provider}`,
    `display_name: ${capabilities.display_name || capabilities.label || ""}`,
    `status: ${capabilities.status || ""}`,
    `reserved: ${capabilities.reserved ? "true" : "false"}`,
    `models: ${(capabilities.models || []).map((item) => item.model).join(", ") || "-"}`,
    `task_modes: ${(capabilities.supported_task_modes || []).join(", ") || "-"}`,
    `aspect_ratios: ${(capabilities.supported_aspect_ratios || []).join(", ") || "-"}`,
    `resolutions: ${(capabilities.supported_resolutions || []).join(", ") || "-"}`,
    `duration: ${duration.min_sec ?? "-"}-${duration.max_sec ?? "-"} sec, default ${duration.default_sec ?? "-"}`,
    `fps: ${(fps.supported || []).join(", ") || fps.default || "-"}`,
    `first_frame: ${Boolean(features.supports_first_frame)}`,
    `last_frame: ${Boolean(features.supports_last_frame)}`,
    `reference_video: ${Boolean(features.supports_reference_video)}`,
    `seed: ${Boolean(features.supports_seed)}`,
    `negative_prompt: ${Boolean(features.supports_negative_prompt)}`,
    `polling: ${Boolean(features.supports_polling)}`,
    `webhook: ${Boolean(features.supports_webhook)}`,
    `requires_upload: ${Boolean(features.requires_upload)}`,
  ];
  providerCapabilities.textContent = lines.join("\n");

  const createButton = document.getElementById("createWorkflowTaskBtn");
  createButton.disabled = capabilities.status !== "available" || Boolean(capabilities.reserved);
  createButton.title = createButton.disabled ? "Provider reserved / coming soon." : "";
}

function validateWorkflowCapabilityPayload(payload, forCreatePackage) {
  const capabilities = selectedProviderCapabilities();
  if (!capabilities) return "Provider capabilities unavailable.";
  if (forCreatePackage && (capabilities.status !== "available" || capabilities.reserved)) {
    return `Provider reserved / coming soon: ${payload.video.provider}`;
  }
  const models = Array.isArray(capabilities.models) ? capabilities.models.filter((item) => item.status === "available") : [];
  if (models.length && !models.some((item) => item.model === payload.video.model)) {
    return `Model is not available for this provider: ${payload.video.model}`;
  }
  const duration = capabilities.duration || {};
  if (duration.min_sec && payload.video.duration_sec < duration.min_sec) {
    return `Duration is below provider minimum: ${duration.min_sec}`;
  }
  if (duration.max_sec && payload.video.duration_sec > duration.max_sec) {
    return `Duration exceeds provider maximum: ${duration.max_sec}`;
  }
  const ratios = capabilities.supported_aspect_ratios || [];
  if (ratios.length && !ratios.includes(payload.video.aspect_ratio)) {
    return `Aspect ratio is not supported: ${payload.video.aspect_ratio}`;
  }
  const resolutions = capabilities.supported_resolutions || [];
  if (resolutions.length && !resolutions.includes(payload.video.resolution)) {
    return `Resolution is not supported: ${payload.video.resolution}`;
  }
  const fps = capabilities.fps || {};
  if (Array.isArray(fps.supported) && fps.supported.length && !fps.supported.includes(payload.video.fps)) {
    return `FPS is not supported: ${payload.video.fps}`;
  }
  return "";
}

async function loadVideoProviders() {
  try {
    const data = await requestJson(`${API_BASE}/api/providers/video`);
    const providers = Array.isArray(data.providers) ? data.providers : [];
    videoProviderCapabilities = Object.fromEntries(providers.map((item) => [item.provider, item]));
    const select = document.getElementById("videoProviderSelect");
    const currentValue = select.value;
    select.innerHTML = "";
    for (const provider of providers) {
      const option = document.createElement("option");
      option.value = provider.provider;
      option.textContent = `${provider.provider}${provider.status === "reserved" ? " (reserved)" : ""}`;
      select.appendChild(option);
    }
    if (videoProviderCapabilities[currentValue]) {
      select.value = currentValue;
    } else if (data.default_provider && videoProviderCapabilities[data.default_provider]) {
      select.value = data.default_provider;
    }
    const model = providerDefaultModel(selectedProviderCapabilities());
    if (model) document.getElementById("videoModelInput").value = model;
    renderProviderCapabilities();
  } catch (error) {
    renderError(providerCapabilities, error);
  }
}

async function checkHealth() {
  try {
    const data = await requestJson(`${API_BASE}/health`);
    renderJson(healthResult, data);
    healthBadge.textContent = "Health: OK";
    healthBadge.className = "status-label done";
  } catch (error) {
    renderError(healthResult, error);
    healthBadge.textContent = "Health: Failed";
    healthBadge.className = "status-label failed";
  }
}

async function createTask() {
  const taskPrompt = document.getElementById("taskPrompt");
  const prompt = taskPrompt ? taskPrompt.value.trim() : "";
  if (!prompt) {
    createResult.textContent = "Prompt is required.";
    return;
  }
  const mode = modeSelect.value;
  const realRun = mode === "real-run";
  const body = {
    type: "image_generation",
    prompt,
    mode,
    real_run: realRun,
    params: {
      count: 1,
      aspect_ratio: "4:5",
    },
  };

  try {
    const data = await requestJson(`${API_BASE}/api/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    renderJson(createResult, data);
    await refreshAll();
  } catch (error) {
    renderError(createResult, error);
  }
}

function workflowCreatePayload() {
  const prompt = document.getElementById("workflowPromptInput").value.trim();
  return {
    workflow_id: document.getElementById("workflowNameInput").value.trim() || "workflow_demo_video_001",
    template: document.getElementById("workflowTemplateSelect").value,
    mode: document.getElementById("workflowModeSelect").value,
    prompt,
    preview_only: true,
    video: {
      provider: document.getElementById("videoProviderSelect").value,
      model: document.getElementById("videoModelInput").value.trim() || "mock-video-v1",
      mode: document.getElementById("workflowModeSelect").value,
      prompt,
      negative_prompt: "",
      duration_sec: numberValue("durationInput", 6),
      aspect_ratio: document.getElementById("aspectRatioInput").value.trim() || "9:16",
      resolution: document.getElementById("resolutionInput").value.trim() || "1080x1920",
      fps: numberValue("fpsInput", 24),
      input_images: [],
      input_videos: [],
      first_frame: null,
      last_frame: null,
      reference_video: null,
      seed: null,
      extra: {},
    },
  };
}

async function submitWorkflowCreate(previewOnly) {
  const payload = workflowCreatePayload();
  payload.preview_only = Boolean(previewOnly);
  const validationMessage = validateWorkflowCapabilityPayload(payload, !previewOnly);
  if (validationMessage) {
    workflowCreateResult.textContent = validationMessage;
    return;
  }
  try {
    const data = await requestJson(`${API_BASE}/api/workflows/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    renderJson(workflowCreateResult, data);
    if (!previewOnly && data.ok && data.workflow_id) {
      await refreshWorkflows();
      await loadWorkflowDetail(data.workflow_id);
    }
  } catch (error) {
    renderError(workflowCreateResult, error);
  }
}

async function previewWorkflowTask() {
  await submitWorkflowCreate(true);
}

async function createWorkflowTaskPackage() {
  await submitWorkflowCreate(false);
}

function reviewPayload() {
  return {
    review_enabled: Boolean(document.getElementById("reviewEnabledInput").checked),
    review_mode: document.getElementById("reviewEnabledInput").checked ? "optional" : "disabled",
    auto_trigger: false,
    risk_level: document.getElementById("riskLevelSelect").value,
    provider: document.getElementById("reviewerProviderSelect").value,
    model: "mock-reviewer-v1",
    review_type: document.getElementById("reviewTypeSelect").value,
    target_type: "codex_plan",
    target_name: document.getElementById("reviewTargetNameInput").value.trim(),
    rules: [
      "workflow main flow must not hardcode concrete providers",
      "provider integration must use adapter + registry",
      "standard request / result / error / logs are required",
      "real APIs must start with mock / dry-run first",
      "API keys must not be written into code",
      "failures must be diagnosable",
      "regression validation and seal plan are required",
      "Cross-Review is forbidden to auto-trigger by default",
    ],
    content: document.getElementById("reviewContentInput").value.trim(),
    created_by: "hermes_console_cross_review_skeleton_v1",
    extra: {},
  };
}

async function previewReview() {
  try {
    const data = await requestJson(`${API_BASE}/api/reviews/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(reviewPayload()),
    });
    renderJson(reviewResult, data);
  } catch (error) {
    renderError(reviewResult, error);
  }
}

async function createReviewPackage() {
  try {
    const data = await requestJson(`${API_BASE}/api/reviews/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(reviewPayload()),
    });
    renderJson(reviewResult, data);
  } catch (error) {
    renderError(reviewResult, error);
  }
}

function makeTaskEntry(task) {
  return {
    kind: "single",
    id: task.task_id || "",
    type: "single_task",
    subtype: task.type || task.task_type || "image_generation",
    status: taskDisplayStatus(task),
    path: task.path || "",
    updated_at: task.updated_at || "",
    source: task,
  };
}

function makeWorkflowEntry(workflow) {
  return {
    kind: "workflow",
    id: workflow.workflow_id || "",
    type: "workflow_task",
    subtype: workflow.workflow_type || workflow.template || "",
    status: workflowDisplayStatus(workflow),
    path: workflow.path || "",
    updated_at: workflow.updated_at || "",
    source: workflow,
  };
}

function entryMatchesFilter(entry) {
  const category = categoryFilter ? categoryFilter.value : "all";
  if (category === "single" && entry.kind !== "single") return false;
  if (category === "workflow" && entry.kind !== "workflow") return false;

  const filter = statusFilter ? statusFilter.value : "all";
  const status = normalized(entry.status);
  if (filter !== "all") {
    if (filter === "done" && status !== "done" && status !== "success") return false;
    else if (filter === "waiting_review" && status !== "waiting review" && status !== "waiting_review") return false;
    else if (filter !== "done" && filter !== "waiting_review" && status !== filter) return false;
  }

  const query = normalized(searchInput ? searchInput.value : "");
  if (!query) return true;
  return [entry.id, entry.type, entry.subtype, entry.path].some((value) => normalized(value).includes(query));
}

function taskActions(task) {
  const actions = document.createElement("div");
  actions.className = "item-actions";
  const status = taskDisplayStatus(task);

  actions.appendChild(makeButton("Detail", () => loadTaskDetail(task.task_id), false, "secondary"));

  if (status === "Created") {
    actions.appendChild(makeButton("Run", () => runTask(task.task_id)));
  } else if (status === "Running") {
    actions.appendChild(makeButton("Running", () => {}, true));
  } else if (status === "Done") {
    actions.appendChild(makeStatusLabel("Done"));
    actions.appendChild(makeButton("Retry", () => retryTask(task.task_id), false, "secondary"));
  } else if (status === "Failed") {
    actions.appendChild(makeStatusLabel("Failed"));
    actions.appendChild(makeButton("Retry", () => retryTask(task.task_id), false, "secondary"));
  }

  return actions;
}

function workflowActions(workflow) {
  const actions = document.createElement("div");
  actions.className = "item-actions";
  actions.appendChild(makeButton("Detail", () => loadWorkflowDetail(workflow.workflow_id), false, "secondary"));
  actions.appendChild(makeButton("Open Folder", () => openWorkflowFolder(workflow.workflow_id), false, "secondary"));
  actions.appendChild(makeButton("Open Final Package", () => openWorkflowFinalPackage(workflow.workflow_id), false, "secondary"));
  return actions;
}

function itemRow(entry) {
  const row = document.createElement("div");
  row.className = `item-row ${entry.kind === "workflow" && entry.id === selectedWorkflowId ? "selected" : ""}`;

  const meta = document.createElement("div");
  meta.className = "item-meta";

  const title = document.createElement("strong");
  title.textContent = entry.id;
  meta.appendChild(title);

  const type = document.createElement("span");
  type.textContent = `${entry.type} / ${entry.subtype || "unknown"}`;
  meta.appendChild(type);

  const status = document.createElement("span");
  status.appendChild(makeStatusLabel(entry.status));
  meta.appendChild(status);

  const path = document.createElement("span");
  path.textContent = entry.path;
  meta.appendChild(path);

  row.appendChild(meta);
  row.appendChild(entry.kind === "workflow" ? workflowActions(entry.source) : taskActions(entry.source));
  return row;
}

function renderTasks() {
  taskList.innerHTML = "";
  const entries = [
    ...currentWorkflows.map(makeWorkflowEntry),
    ...currentTasks.map(makeTaskEntry),
  ].filter(entryMatchesFilter);
  entries.sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")));

  if (!entries.length) {
    taskList.textContent = "No tasks or workflows found.";
    return;
  }
  for (const entry of entries) {
    taskList.appendChild(itemRow(entry));
  }
}

async function refreshTasks() {
  taskList.innerHTML = "Loading tasks...";
  try {
    const data = await requestJson(`${API_BASE}/api/tasks`);
    currentTasks = Array.isArray(data.tasks) ? data.tasks : [];
    if (Array.isArray(data.errors) && data.errors.length) {
      renderJson(runResult, { task_errors: data.errors });
    }
    renderTasks();
  } catch (error) {
    taskList.textContent = "";
    renderError(runResult, error);
  }
}

async function refreshWorkflows() {
  try {
    const data = await requestJson(`${API_BASE}/api/workflows`);
    currentWorkflows = Array.isArray(data.workflows) ? data.workflows : [];
    if (Array.isArray(data.errors) && data.errors.length) {
      renderJson(fileResult, { workflow_errors: data.errors });
    }
    renderTasks();
  } catch (error) {
    renderError(fileResult, error);
  }
}

async function refreshAll() {
  await Promise.all([refreshTasks(), refreshWorkflows(), loadGoldenMemoryList()]);
}

async function runTask(taskId) {
  if (!taskId) {
    runResult.textContent = "Missing task_id.";
    return;
  }
  try {
    const data = await requestJson(`${API_BASE}/api/tasks/${encodeURIComponent(taskId)}/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ real_run: false }),
    });
    renderJson(runResult, data);
    await refreshAll();
  } catch (error) {
    renderError(runResult, error);
    await refreshAll();
  }
}

async function retryTask(taskId) {
  if (!taskId) {
    runResult.textContent = "Missing task_id.";
    return;
  }
  try {
    const data = await requestJson(`${API_BASE}/api/tasks/${encodeURIComponent(taskId)}/retry`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ real_run: false }),
    });
    renderJson(runResult, data);
    await refreshAll();
    await loadTaskDetail(taskId);
  } catch (error) {
    renderError(runResult, error);
    await refreshAll();
  }
}

function renderTaskDetail(task) {
  selectedTaskId = task.task_id || "";
  selectedWorkflowId = "";
  selectedWorkflowDetail = null;
  clearApplyPreviewRelevantGoldenMemory();
  workflowSummary.textContent = "Select a workflow to inspect.";
  workflowStages.textContent = "No workflow selected.";
  failedWorkflowPanel.textContent = "No failed workflow selected.";
  setFailureReviews(task.failure_reviews || [], task.status || "");
  setCandidateApplyPreviews(task.candidate_apply_previews || []);
  setReplanCandidates(task.replan_candidates || [], task.replan_candidate_summary || {});
  setFailureMemory(task.failure_memory || [], task.similar_failure_memory || []);

  const files = task.files || {};
  const health = task.health_summary || {};
  const latestHealth = task.latest_health_check || {};
  const control = task.control_summary || {};
  const latestControl = task.latest_control_event || {};
  const errors = task.error_summary || {};
  const retries = task.retry_summary || {};
  const failureReviews = task.failure_review_summary || {};
  const replanCandidates = task.replan_candidate_summary || {};
  const failureMemory = task.failure_memory_summary || {};
  const lines = [
    `task_id: ${task.task_id || ""}`,
    `task_type: single_task`,
    `status: ${taskDisplayStatus(task)}`,
    `trace_id: ${task.trace_id || ""}`,
    `plan_id: ${task.plan_id || ""}`,
    `planner_version: ${task.planner_version || ""}`,
    `execution_plan: ${task.execution_plan_path || ""}`,
    `steps: ${task.plan_steps_count || 0}`,
    `health_checks: ${health.total || 0}`,
    `health_status: ${health.status || ""}`,
    `latest_health_adapter: ${latestHealth.adapter || ""}`,
    `latest_health_provider: ${latestHealth.provider || ""}`,
    `latest_health_warnings: ${(latestHealth.warnings || []).join("; ")}`,
    `latest_health_errors: ${(latestHealth.errors || []).join("; ")}`,
    `execution_scope: ${control.execution_scope || ""}`,
    `auto_continue: ${control.auto_continue === true ? "true" : "false"}`,
    `approval_status: ${control.approval_status || ""}`,
    `blocked_steps: ${(control.blocked_steps || []).join(",")}`,
    `skipped_steps: ${control.skipped_steps || 0}`,
    `waiting_approval_steps: ${control.waiting_approval_steps || 0}`,
    `latest_skip_reason: ${control.latest_skip_reason || ""}`,
    `latest_control_event: ${latestControl.event_type || ""} ${latestControl.reason || ""}`,
    `error_events: ${errors.total || 0}`,
    `latest_error_type: ${errors.latest_error_type || ""}`,
    `latest_error_severity: ${errors.latest_severity || ""}`,
    `latest_error_retryable: ${errors.latest_retryable === true ? "true" : "false"}`,
    `latest_suggested_action: ${errors.latest_suggested_action || ""}`,
    `retry_attempts: ${retries.total || 0}`,
    `latest_retry_status: ${retries.latest_status || ""}`,
    `failure_reviews: ${failureReviews.total || 0}`,
    `waiting_failure_reviews: ${failureReviews.waiting_review || 0}`,
    `human_decision_log: ${failureReviews.human_decisions || 0}`,
    `replan_candidates: ${failureReviews.replan_candidates || 0}`,
    `replan_candidates_proposed: ${replanCandidates.proposed_count || 0}`,
    `replan_candidates_selected: ${replanCandidates.selected_count || 0}`,
    `replan_candidates_dismissed: ${replanCandidates.dismissed_count || 0}`,
    `candidate_apply_previews: ${Array.isArray(task.candidate_apply_previews) ? task.candidate_apply_previews.length : 0}`,
    `failure_memory: ${failureMemory.total || 0}`,
    `failure_memory_phase: ${failureMemory.phase || ""}`,
    `failure_memory_execution_performed: ${failureMemory.execution_performed === true ? "true" : "false"}`,
    `latest_failure_review_status: ${failureReviews.latest_status || ""}`,
    `latest_failure_review_decision: ${failureReviews.latest_decision || ""}`,
    `latest_failure_review_error_type: ${failureReviews.latest_error_type || ""}`,
    `current_step: ${task.current_step || ""}`,
    `error_reason: ${task.error_reason || ""}`,
    `prompt: ${task.prompt || ""}`,
    `path: ${task.path || ""}`,
    `output_dir: ${task.output_dir || ""}`,
    `created_at: ${task.created_at || "unknown"}`,
    `updated_at: ${task.updated_at || "unknown"}`,
    `result.json: ${files.result_json ? "Found" : "Not found"}`,
    `adapter_result.json: ${files.adapter_result_json ? "Found" : "Not found"}`,
    `execution_plan.json: ${files.execution_plan_json ? "Found" : "Not found"}`,
    `context.json: ${files.context_json ? "Found" : "Not found"}`,
    `standard_task_request.json: ${files.standard_task_request_json ? "Found" : "Not found"}`,
    `logs.txt: ${files.logs_txt ? "Found" : "Not found"}`,
    `outputs dir: ${files.outputs_dir ? "Found" : "Not found"}`,
  ];
  const outputFiles = Array.isArray(task.output_files) ? task.output_files : [];
  if (outputFiles.length) {
    lines.push("", "output_files:", ...outputFiles.map((item) => `- ${item}`));
  }
  const stepStatuses = Array.isArray(task.step_statuses) ? task.step_statuses : [];
  if (stepStatuses.length) {
    lines.push("", "step_statuses:", ...stepStatuses.map((item) => `- ${item.step_name || item.step_id}: ${item.status || ""}`));
  }
  detailResult.textContent = lines.join("\n");
  renderTaskFileActions(task.task_id);
  renderTasks();
}

function clearActions() {
  fileActions.innerHTML = "";
}

function renderTaskFileActions(taskId) {
  clearActions();
  fileActions.appendChild(makeButton("View Result", () => viewTaskFile(taskId, "result.json")));
  fileActions.appendChild(makeButton("View Adapter Result", () => viewTaskFile(taskId, "adapter_result.json")));
  fileActions.appendChild(makeButton("View Plan", () => viewTaskFile(taskId, "execution_plan.json"), false, "secondary"));
  fileActions.appendChild(makeButton("View Context", () => viewTaskFile(taskId, "context.json"), false, "secondary"));
  fileActions.appendChild(makeButton("View Standard Request", () => viewTaskFile(taskId, "standard_task_request.json"), false, "secondary"));
  fileActions.appendChild(makeButton("View Logs", () => viewTaskFile(taskId, "logs.txt")));
  fileActions.appendChild(makeButton("Open Folder", () => openTaskFolder(taskId), false, "secondary"));
}

async function loadTaskDetail(taskId) {
  if (!taskId) {
    detailResult.textContent = "Missing task_id.";
    return;
  }
  fileResult.textContent = "No file selected.";
  clearApplyPreviewRelevantGoldenMemory();
  try {
    const data = await requestJson(`${API_BASE}/api/tasks/${encodeURIComponent(taskId)}`);
    renderTaskDetail(data.task || data);
  } catch (error) {
    renderError(detailResult, error);
  }
}

function renderWorkflowSummary(workflow) {
  selectedTaskId = "";
  clearApplyPreviewRelevantGoldenMemory();
  setFailureReviews(workflow.failure_reviews || [], workflow.status || "");
  setCandidateApplyPreviews(workflow.candidate_apply_previews || []);
  setReplanCandidates(workflow.replan_candidates || [], workflow.replan_candidate_summary || {});
  setFailureMemory(workflow.failure_memory || [], workflow.similar_failure_memory || []);
  const health = workflow.health_summary || {};
  const latestHealth = workflow.latest_health_check || {};
  const control = workflow.control_summary || {};
  const latestControl = workflow.latest_control_event || {};
  const errors = workflow.error_summary || {};
  const retries = workflow.retry_summary || {};
  const failureReviews = workflow.failure_review_summary || {};
  const replanCandidates = workflow.replan_candidate_summary || {};
  const failureMemory = workflow.failure_memory_summary || {};
  const lines = [
    `workflow_id: ${workflow.workflow_id || ""}`,
    `workflow_type: ${workflow.workflow_type || ""}`,
    `task_type: ${workflow.task_type || "workflow_task"}`,
    `mode: ${workflow.mode || ""}`,
    `status: ${workflowDisplayStatus(workflow)}`,
    `trace_id: ${workflow.trace_id || ""}`,
    `plan_id: ${workflow.plan_id || ""}`,
    `planner_version: ${workflow.planner_version || ""}`,
    `steps: ${workflow.plan_steps_count || 0}`,
    `health_checks: ${health.total || 0}`,
    `health_status: ${health.status || ""}`,
    `latest_health_adapter: ${latestHealth.adapter || ""}`,
    `latest_health_provider: ${latestHealth.provider || ""}`,
    `latest_health_warnings: ${(latestHealth.warnings || []).join("; ")}`,
    `latest_health_errors: ${(latestHealth.errors || []).join("; ")}`,
    `execution_scope: ${control.execution_scope || ""}`,
    `auto_continue: ${control.auto_continue === true ? "true" : "false"}`,
    `approval_status: ${control.approval_status || ""}`,
    `blocked_steps: ${(control.blocked_steps || []).join(",")}`,
    `skipped_steps: ${control.skipped_steps || 0}`,
    `waiting_approval_steps: ${control.waiting_approval_steps || 0}`,
    `latest_skip_reason: ${control.latest_skip_reason || ""}`,
    `latest_control_event: ${latestControl.event_type || ""} ${latestControl.reason || ""}`,
    `error_events: ${errors.total || 0}`,
    `latest_error_type: ${errors.latest_error_type || ""}`,
    `latest_error_severity: ${errors.latest_severity || ""}`,
    `latest_error_retryable: ${errors.latest_retryable === true ? "true" : "false"}`,
    `latest_suggested_action: ${errors.latest_suggested_action || ""}`,
    `retry_attempts: ${retries.total || 0}`,
    `latest_retry_status: ${retries.latest_status || ""}`,
    `failure_reviews: ${failureReviews.total || 0}`,
    `waiting_failure_reviews: ${failureReviews.waiting_review || 0}`,
    `human_decision_log: ${failureReviews.human_decisions || 0}`,
    `replan_candidates: ${failureReviews.replan_candidates || 0}`,
    `replan_candidates_proposed: ${replanCandidates.proposed_count || 0}`,
    `replan_candidates_selected: ${replanCandidates.selected_count || 0}`,
    `replan_candidates_dismissed: ${replanCandidates.dismissed_count || 0}`,
    `candidate_apply_previews: ${Array.isArray(workflow.candidate_apply_previews) ? workflow.candidate_apply_previews.length : 0}`,
    `failure_memory: ${failureMemory.total || 0}`,
    `failure_memory_phase: ${failureMemory.phase || ""}`,
    `failure_memory_execution_performed: ${failureMemory.execution_performed === true ? "true" : "false"}`,
    `latest_failure_review_status: ${failureReviews.latest_status || ""}`,
    `latest_failure_review_decision: ${failureReviews.latest_decision || ""}`,
    `latest_failure_review_error_type: ${failureReviews.latest_error_type || ""}`,
    `current_step: ${workflow.current_step || ""}`,
    `error_reason: ${workflow.error_reason || ""}`,
    `path: ${workflow.path || ""}`,
    `source: ${workflow.source || ""}`,
    `package_path: ${workflow.package_path || ""}`,
    `provider: ${workflow.provider || ""}`,
    `model: ${workflow.model || ""}`,
    `workflow_result.json: ${workflow.workflow_result ? "Found" : "Not Found"}`,
    `workflow_state.json: ${workflow.workflow_state ? "Found" : "Not Found"}`,
    `result.json: ${workflow.result_json ? "Found" : "Not Found"}`,
    `adapter_result.json: ${workflow.adapter_result_json ? "Found" : "Not Found"}`,
    `logs.txt: ${workflow.logs_txt ? "Found" : "Not Found"}`,
    `final_package: ${workflow.final_package ? "Found" : "Not Found"}`,
    `package_index.json: ${workflow.package_index ? "Found" : "Not Found"}`,
  ];
  const stepStatuses = Array.isArray(workflow.step_statuses) ? workflow.step_statuses : [];
  if (stepStatuses.length) {
    lines.push("", "step_statuses:", ...stepStatuses.map((item) => `- ${item.step_name || item.step_id}: ${item.status || ""}`));
  }
  workflowSummary.textContent = lines.join("\n");
  detailResult.textContent = lines.join("\n");
}

async function renderFailurePanel(workflowId) {
  failedWorkflowPanel.textContent = "Loading failure panel...";
  try {
    const data = await requestJson(`${API_BASE}/api/workflows/${encodeURIComponent(workflowId)}/failures`);
    const panel = data.failure_panel || {};
    const failures = Array.isArray(panel.failures) ? panel.failures : [];
    if (!failures.length && normalized(panel.status) !== "failed") {
      failedWorkflowPanel.textContent = "No failures detected.";
      return;
    }
    const lines = [
      `workflow_id: ${panel.workflow_id || workflowId}`,
      `status: ${panel.status || ""}`,
      `failed_stage: ${panel.failed_stage || "-"}`,
      `error_type: ${panel.error_type || "-"}`,
      `error_message: ${panel.error_message || "-"}`,
      "",
      "Failures:",
    ];
    for (const failure of failures) {
      lines.push(
        `#${failure.stage_index || "-"} ${failure.stage_id || ""} / ${failure.stage_type || ""}`,
        `  status: ${failure.status || ""}`,
        `  error_type: ${failure.error_type || "-"}`,
        `  error_message: ${failure.error_message || "-"}`,
        `  stage_result: ${failure.stage_result_path || "-"}`,
      );
    }
    failedWorkflowPanel.textContent = lines.join("\n");
  } catch (error) {
    renderError(failedWorkflowPanel, error);
  }
}

const STAGE_ARTIFACTS = {
  "02_analyze_reference_video": [
    ["reference_analysis.md", "stages/02_analyze_reference_video/reference_analysis.md"],
    ["reference_analysis.json", "stages/02_analyze_reference_video/reference_analysis.json"],
  ],
  "03_extract_keyframes": [["keyframes_index.json", "stages/03_extract_keyframes/keyframes_index.json"]],
  "04_generate_storyboards": [["storyboard_generation_task.json", "stages/04_generate_storyboards/storyboard_generation_task.json"]],
  "05_generate_video_prompt": [
    ["video_prompt.txt", "stages/05_generate_video_prompt/video_prompt.txt"],
    ["video_prompt.json", "stages/05_generate_video_prompt/video_prompt.json"],
  ],
  "06_prepare_video_generation_task": [["video_generation_task.json", "stages/06_prepare_video_generation_task/video_generation_task.json"]],
  "07_dry_run_video_generation": [
    ["execution_plan.json", "stages/07_dry_run_video_generation/execution_plan.json"],
    ["adapter_result.json", "stages/07_dry_run_video_generation/adapter_result.json"],
  ],
  "08_package_outputs": [["package_index.json", "stages/08_package_outputs/final_package/package_index.json"]],
};

function workflowPackageIndexPath(workflow) {
  return workflow.source === "workspace/tasks"
    ? "package_index.json"
    : "stages/08_package_outputs/final_package/package_index.json";
}

function renderWorkflowStages(workflow) {
  workflowStages.innerHTML = "";
  const stages = Array.isArray(workflow.stages) ? workflow.stages : [];
  if (!stages.length) {
    workflowStages.textContent = "No stages found.";
    return;
  }

  for (const stage of stages) {
    const row = document.createElement("div");
    row.className = "stage-row";

    const meta = document.createElement("div");
    meta.className = "stage-meta";
    const title = document.createElement("strong");
    title.textContent = `#${stage.stage_index || "-"} ${stage.stage_id || ""} ${stage.stage_type || ""}`;
    meta.appendChild(title);
    meta.appendChild(makeStatusLabel(stageDisplayStatus(stage.status)));
    const inputSummary = document.createElement("span");
    inputSummary.textContent = `inputs: ${stage.input_summary || "-"}`;
    meta.appendChild(inputSummary);
    const outputSummary = document.createElement("span");
    outputSummary.textContent = `outputs: ${stage.output_summary || "-"}`;
    meta.appendChild(outputSummary);
    const duration = document.createElement("span");
    duration.textContent = `duration_ms: ${stage.duration_ms ?? "-"}`;
    meta.appendChild(duration);
    const retryCount = document.createElement("span");
    retryCount.textContent = `retry_count: ${stage.retry_count ?? 0}`;
    meta.appendChild(retryCount);
    if (stage.error) {
      const error = document.createElement("span");
      error.className = "stage-error";
      error.textContent = `error: ${typeof stage.error === "string" ? stage.error : JSON.stringify(stage.error)}`;
      meta.appendChild(error);
    }

    const actions = document.createElement("div");
    actions.className = "stage-actions";
    actions.appendChild(makeButton("Stage Detail", () => renderStageDetail(workflow, stage), false, "secondary"));
    actions.appendChild(
      makeButton(
        "View Stage Result",
        () => viewWorkflowFile(workflow.workflow_id, `stages/${stage.stage_id}/stage_result.json`),
        !stage.stage_result,
        "secondary",
      ),
    );
    const artifacts = STAGE_ARTIFACTS[stage.stage_id] || [];
    for (const [label, path] of artifacts) {
      actions.appendChild(makeButton(label, () => viewWorkflowFile(workflow.workflow_id, path), false, "secondary"));
    }
    if (stage.stage_id === "08_package_outputs") {
      actions.appendChild(makeButton("Open Final Package", () => openWorkflowFinalPackage(workflow.workflow_id), false, "secondary"));
    }

    row.appendChild(meta);
    row.appendChild(actions);
    row.addEventListener("click", (event) => {
      if (event.target && event.target.tagName === "BUTTON") return;
      renderStageDetail(workflow, stage);
    });
    workflowStages.appendChild(row);
  }
}

function renderStageDetail(workflow, stage) {
  clearApplyPreviewRelevantGoldenMemory();
  const lines = [
    `workflow_id: ${workflow.workflow_id || ""}`,
    `stage_index: ${stage.stage_index || "-"}`,
    `stage_id: ${stage.stage_id || ""}`,
    `stage_name: ${stage.stage_name || stage.stage_type || ""}`,
    `status: ${stageDisplayStatus(stage.status)}`,
    `duration_ms: ${stage.duration_ms ?? "-"}`,
    `retry_count: ${stage.retry_count ?? 0}`,
    `input_summary: ${stage.input_summary || "-"}`,
    `output_summary: ${stage.output_summary || "-"}`,
    "",
    "inputs:",
    JSON.stringify(stage.inputs || {}, null, 2),
    "",
    "outputs:",
    JSON.stringify(stage.outputs || {}, null, 2),
  ];
  if (stage.error) {
    lines.push("", "error:", JSON.stringify(stage.error, null, 2));
  }
  detailResult.textContent = lines.join("\n");
  clearActions();
  fileActions.appendChild(
    makeButton(
      "View Stage Result",
      () => viewWorkflowFile(workflow.workflow_id, `stages/${stage.stage_id}/stage_result.json`),
      !stage.stage_result,
    ),
  );
  fileActions.appendChild(makeButton("View Logs", () => viewWorkflowFile(workflow.workflow_id, "logs.txt"), false, "secondary"));
  const outputs = stage.outputs || {};
  for (const [key, value] of Object.entries(outputs)) {
    if (typeof value === "string" && /\.(json|txt|md)$/i.test(value)) {
      fileActions.appendChild(makeButton(key, () => viewWorkflowFile(workflow.workflow_id, value), false, "secondary"));
    }
  }
  if (stage.error) {
    fileResult.textContent = JSON.stringify(stage.error, null, 2);
  }
}

function renderWorkflowActions(workflowId) {
  clearActions();
  const workflow = selectedWorkflowDetail || {};
  const packageWorkflow = workflow.source === "workspace/tasks";
  fileActions.appendChild(makeButton("View Workflow Task", () => viewWorkflowFile(workflowId, "workflow_task.json")));
  fileActions.appendChild(makeButton("View Workflow Result", () => viewWorkflowFile(workflowId, packageWorkflow ? "result.json" : "workflow_result.json")));
  fileActions.appendChild(makeButton("View Workflow State", () => viewWorkflowFile(workflowId, "workflow_state.json"), packageWorkflow));
  fileActions.appendChild(makeButton("View Logs", () => viewWorkflowFile(workflowId, "logs.txt")));
  fileActions.appendChild(makeButton("View Package Index", () => viewWorkflowFile(workflowId, workflowPackageIndexPath(workflow))));
  if (packageWorkflow) {
    fileActions.appendChild(makeButton("View Provider Request", () => viewWorkflowFile(workflowId, "provider_request.json"), false, "secondary"));
    fileActions.appendChild(makeButton("View Provider Payload", () => viewWorkflowFile(workflowId, "provider_payload.json"), false, "secondary"));
    fileActions.appendChild(makeButton("View Adapter Result", () => viewWorkflowFile(workflowId, "adapter_result.json"), false, "secondary"));
  }
  fileActions.appendChild(makeButton("Open Workflow Folder", () => openWorkflowFolder(workflowId), false, "secondary"));
  fileActions.appendChild(makeButton("Open Final Package", () => openWorkflowFinalPackage(workflowId), packageWorkflow, "secondary"));
}

async function loadWorkflowDetail(workflowId) {
  if (!workflowId) {
    detailResult.textContent = "Missing workflow_id.";
    return;
  }
  selectedWorkflowId = workflowId;
  fileResult.textContent = "No file selected.";
  clearApplyPreviewRelevantGoldenMemory();
  try {
    const data = await requestJson(`${API_BASE}/api/workflows/${encodeURIComponent(workflowId)}`);
    const workflow = data.workflow || data;
    selectedWorkflowDetail = workflow;
    renderWorkflowSummary(workflow);
    renderWorkflowStages(workflow);
    renderWorkflowActions(workflow.workflow_id);
    await renderFailurePanel(workflow.workflow_id);
    renderTasks();
  } catch (error) {
    renderError(detailResult, error);
  }
}

function formatFileContent(path, content) {
  if (path.endsWith(".json")) {
    try {
      return JSON.stringify(JSON.parse(content), null, 2);
    } catch {
      return content || "(empty file)";
    }
  }
  return content || "(empty file)";
}

async function viewTaskFile(taskId, name) {
  clearApplyPreviewRelevantGoldenMemory();
  try {
    const data = await requestJson(
      `${API_BASE}/api/tasks/${encodeURIComponent(taskId)}/file?name=${encodeURIComponent(name)}`,
    );
    fileResult.textContent = formatFileContent(name, data.content || "");
  } catch (error) {
    renderError(fileResult, error);
  }
}

async function viewWorkflowFile(workflowId, path) {
  clearApplyPreviewRelevantGoldenMemory();
  try {
    const data = await requestJson(
      `${API_BASE}/api/workflows/${encodeURIComponent(workflowId)}/file?path=${encodeURIComponent(path)}`,
    );
    fileResult.textContent = formatFileContent(path, data.content || "");
  } catch (error) {
    renderError(fileResult, error);
  }
}

async function openTaskFolder(taskId) {
  clearApplyPreviewRelevantGoldenMemory();
  try {
    const data = await requestJson(`${API_BASE}/api/tasks/${encodeURIComponent(taskId)}/open-folder`, {
      method: "POST",
    });
    renderJson(fileResult, data);
  } catch (error) {
    renderError(fileResult, error);
  }
}

async function openWorkflowFolder(workflowId) {
  clearApplyPreviewRelevantGoldenMemory();
  try {
    const data = await requestJson(`${API_BASE}/api/workflows/${encodeURIComponent(workflowId)}/open-folder`, {
      method: "POST",
    });
    renderJson(fileResult, data);
  } catch (error) {
    renderError(fileResult, error);
  }
}

async function openWorkflowFinalPackage(workflowId) {
  try {
    const data = await requestJson(`${API_BASE}/api/workflows/${encodeURIComponent(workflowId)}/open-final-package`, {
      method: "POST",
    });
    renderJson(fileResult, data);
  } catch (error) {
    renderError(fileResult, error);
  }
}

document.getElementById("checkHealthBtn").addEventListener("click", checkHealth);
document.getElementById("createTaskBtn").addEventListener("click", createTask);
document.getElementById("previewWorkflowTaskBtn").addEventListener("click", previewWorkflowTask);
document.getElementById("createWorkflowTaskBtn").addEventListener("click", createWorkflowTaskPackage);
document.getElementById("previewReviewBtn").addEventListener("click", previewReview);
document.getElementById("createReviewPackageBtn").addEventListener("click", createReviewPackage);
document.getElementById("videoProviderSelect").addEventListener("change", () => {
  const model = providerDefaultModel(selectedProviderCapabilities());
  if (model) document.getElementById("videoModelInput").value = model;
  renderProviderCapabilities();
});
document.getElementById("durationInput").addEventListener("input", renderProviderCapabilities);
document.getElementById("aspectRatioInput").addEventListener("input", renderProviderCapabilities);
document.getElementById("resolutionInput").addEventListener("input", renderProviderCapabilities);
document.getElementById("fpsInput").addEventListener("input", renderProviderCapabilities);
document.getElementById("refreshTasksBtn").addEventListener("click", refreshAll);
document.getElementById("refreshAllBtn").addEventListener("click", refreshAll);
document.getElementById("refreshWorkflowsBtn").addEventListener("click", refreshWorkflows);
document.getElementById("focusGoldenMemoryBtn").addEventListener("click", () => {
  document.getElementById("goldenMemorySection").scrollIntoView({ behavior: "smooth", block: "start" });
});
document.getElementById("focusCreateTaskBtn").addEventListener("click", () => {
  document.getElementById("createTaskPanel").scrollIntoView({ behavior: "smooth", block: "start" });
  document.getElementById("taskPrompt").focus();
});
document.getElementById("createWorkflowBtn").addEventListener("click", () => {
  document.getElementById("createWorkflowPanel").scrollIntoView({ behavior: "smooth", block: "start" });
  document.getElementById("workflowPromptInput").focus();
});
statusFilter.addEventListener("change", renderTasks);
categoryFilter.addEventListener("change", renderTasks);
searchInput.addEventListener("input", renderTasks);
failureReviewSortSelect.addEventListener("change", renderFailureReviews);
failureReviewStatusFilter.addEventListener("change", renderFailureReviews);
failureReviewDecisionFilter.addEventListener("change", renderFailureReviews);
failureReviewSearchInput.addEventListener("input", renderFailureReviews);
replanCandidateSortSelect.addEventListener("change", renderReplanCandidates);
replanCandidateStatusFilter.addEventListener("change", renderReplanCandidates);
replanCandidateTypeFilter.addEventListener("change", renderReplanCandidates);
replanCandidateRiskFilter.addEventListener("change", renderReplanCandidates);
replanCandidateSearchInput.addEventListener("input", renderReplanCandidates);
goldenMemoryStatusFilter.addEventListener("change", loadGoldenMemoryList);

checkHealth().catch((error) => renderError(healthResult, error));
loadVideoProviders().catch((error) => renderError(providerCapabilities, error));
refreshAll().catch((error) => renderError(runResult, error));
