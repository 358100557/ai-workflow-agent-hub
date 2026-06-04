"use strict";

const fs = require("fs");
const http = require("http");
const path = require("path");
const vm = require("vm");
const { spawn } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const ADAPTER_PATH = path.join(ROOT, "hermes_console", "workflowDataAdapter.js");
const APP_PATH = path.join(ROOT, "hermes_console", "app.js");
const SERVER_PATH = path.join(ROOT, "hermes_console", "readOnlyApiServer.js");
const TASK_PATH = path.join(ROOT, "hermes_console", "data", "mock_task_001.json");
const RECENT_PATH = path.join(ROOT, "hermes_console", "data", "recent_tasks.json");
const VERIFY_PORT = 8899;

const sensitiveKeys = [
  "provider",
  "api_key",
  "token",
  "Authorization",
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
  "credential",
  "env",
];

const checks = [];

function pass(name, detail = "") {
  checks.push({ name, ok: true, detail });
}

function fail(name, detail = "") {
  checks.push({ name, ok: false, detail });
}

function assertCheck(condition, name, detail = "") {
  if (condition) pass(name, detail);
  else fail(name, detail);
}

function readText(filePath) {
  return fs.readFileSync(filePath, "utf8");
}

function readJson(filePath) {
  return JSON.parse(readText(filePath));
}

function responseJson(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  };
}

function parseFailResponse() {
  return {
    ok: true,
    status: 200,
    json: async () => {
      throw new SyntaxError("bad json");
    },
  };
}

function makeAbortError() {
  const error = new Error("aborted");
  error.name = "AbortError";
  return error;
}

function createAdapter(fetchImpl) {
  const logs = [];
  const context = {
    window: {},
    console: {
      info: (...args) => logs.push(["info", args.join(" ")]),
      warn: (...args) => logs.push(["warn", args.join(" ")]),
      debug: (...args) => logs.push(["debug", args.join(" ")]),
      error: (...args) => logs.push(["error", args.join(" ")]),
    },
    setTimeout,
    clearTimeout,
    AbortController,
    Date,
    JSON,
    Array,
    Object,
    String,
    Boolean,
    Number,
    RegExp,
    encodeURIComponent,
    decodeURIComponent,
    fetch: fetchImpl,
  };

  vm.createContext(context);
  vm.runInContext(readText(ADAPTER_PATH), context, { filename: "workflowDataAdapter.js" });
  return { adapter: context.window.HermesWorkflowDataAdapter, logs };
}

function taskWithSensitiveOutputs(overrides = {}) {
  const task = readJson(TASK_PATH);
  return {
    ...task,
    ...overrides,
    result: {
      status: "ready",
      message: "safe result",
      summary: "safe summary",
      outputs: {
        images: ["./assets/safe-preview.png"],
        files: ["./outputs/safe-result.webp"],
        provider: "blocked",
        api_key: "blocked",
        token: "blocked",
        Authorization: "blocked",
        stdout: "blocked",
        stderr: "blocked",
        cli: "blocked",
        command: "blocked",
        raw_payload: "blocked",
        payload: "blocked",
        request: "blocked",
        response: "blocked",
        internal_path: "C:\\blocked\\internal.json",
        absolute_path: "E:\\blocked\\absolute.json",
        credential: "blocked",
        env: "blocked",
      },
      logsAvailable: true,
      executionPlanAvailable: true,
      debugArtifactAvailable: true,
    },
  };
}

function containsAnySensitive(value) {
  const text = JSON.stringify(value);
  return sensitiveKeys.some((key) => text.includes(`"${key}"`) || text.includes("blocked"));
}

async function verifyAdapterFallbackAndSafety() {
  const task = taskWithSensitiveOutputs();
  const recent = readJson(RECENT_PATH);
  let apiTaskCalls = 0;
  let staticTaskCalls = 0;

  const apiSuccess = createAdapter(async (url) => {
    const text = String(url);
    if (text === "./api/tasks/recent") return responseJson(200, recent);
    if (text.startsWith("./api/tasks/")) {
      apiTaskCalls += 1;
      return responseJson(200, task);
    }
    return responseJson(404, {});
  });

  const workflow = await apiSuccess.adapter.loadTaskWorkflow("mock_task_001");
  assertCheck(workflow.dataSource === "api_readonly", "API task source is api_readonly");
  assertCheck(workflow.isFallback === false, "API task is not fallback");
  assertCheck(workflow.fallbackChain.includes("api_readonly_success"), "API fallback chain records success");
  assertCheck(!containsAnySensitive(workflow.result.outputs), "API normalized outputs filter sensitive fields");
  assertCheck(apiTaskCalls === 1, "API task called once on first load");

  const cachedWorkflow = await apiSuccess.adapter.loadTaskWorkflow("mock_task_001");
  assertCheck(cachedWorkflow.cacheHit === true, "Cache hit shown on repeated terminal task load");
  assertCheck(apiTaskCalls === 1, "Repeated cacheable task load skipped extra GET");

  const refreshedWorkflow = await apiSuccess.adapter.loadTaskWorkflow("mock_task_001", { forceRefresh: true });
  assertCheck(refreshedWorkflow.cacheHit === false && apiTaskCalls === 2, "forceRefresh bypasses cache and keeps fresh metadata");

  const recentTasks = await apiSuccess.adapter.loadRecentTasks();
  assertCheck(recentTasks.length === 1 && recentTasks[0].dataSource === "api_readonly", "Recent tasks load from API");
  const cachedRecent = await apiSuccess.adapter.loadRecentTasks();
  assertCheck(cachedRecent[0].cacheHit === true, "Recent tasks cache hit is visible");

  const staticFallback = createAdapter(async (url) => {
    const text = String(url);
    if (text.startsWith("./api/")) return responseJson(404, {});
    if (text === "./data/recent_tasks.json") return responseJson(200, recent);
    if (text.startsWith("./data/")) {
      staticTaskCalls += 1;
      return responseJson(200, task);
    }
    return responseJson(404, {});
  });
  const staticWorkflow = await staticFallback.adapter.loadTaskWorkflow("mock_task_001");
  assertCheck(staticWorkflow.dataSource === "static_json", "API failure falls back to static_json");
  assertCheck(staticWorkflow.isFallback === true, "Static fallback marks isFallback");
  assertCheck(staticWorkflow.fallbackChain.join(">").includes("api_readonly_failed>static_json_success"), "Static fallback chain is recorded");
  assertCheck(!containsAnySensitive(staticWorkflow.result.outputs), "Static fallback outputs filter sensitive fields");
  assertCheck(staticTaskCalls === 1, "Static task loaded after API failure");

  const mockFallback = createAdapter(async () => responseJson(404, {}));
  const mockWorkflow = await mockFallback.adapter.loadTaskWorkflow("mock_task_001");
  assertCheck(mockWorkflow.dataSource === "mock", "API and static failure falls back to mock");
  assertCheck(mockWorkflow.isFallback === true, "Mock fallback marks isFallback");
  assertCheck(mockWorkflow.fallbackChain.join(">").includes("static_json_failed>mock_success"), "Mock fallback chain is recorded");
  const mockRecent = await mockFallback.adapter.loadRecentTasks();
  assertCheck(mockRecent.length >= 1 && mockRecent[0].dataSource === "mock", "Recent tasks fall back to mock");

  let runningCalls = 0;
  const runningAdapter = createAdapter(async (url) => {
    const text = String(url);
    if (text.startsWith("./api/tasks/") && text !== "./api/tasks/recent") {
      runningCalls += 1;
      return responseJson(200, taskWithSensitiveOutputs({ status: "running" }));
    }
    if (text === "./api/tasks/recent") return responseJson(200, recent);
    return responseJson(404, {});
  });
  const runningOne = await runningAdapter.adapter.loadTaskWorkflow("mock_task_001");
  const runningTwo = await runningAdapter.adapter.loadTaskWorkflow("mock_task_001");
  assertCheck(runningOne.cacheHit === false && runningTwo.cacheHit === false && runningCalls === 2, "Running task is not long cached");

  const errorModes = [
    ["AbortError", async () => { throw makeAbortError(); }],
    ["TypeError", async () => { throw new TypeError("network failed"); }],
    ["HTTPError", async () => responseJson(503, {})],
    ["JSONParse", async () => parseFailResponse()],
  ];
  for (const [name, apiHandler] of errorModes) {
    const modeAdapter = createAdapter(async (url) => {
      const text = String(url);
      if (text.startsWith("./api/")) return apiHandler();
      if (text.startsWith("./data/")) return responseJson(200, task);
      return responseJson(404, {});
    });
    const result = await modeAdapter.adapter.loadTaskWorkflow("mock_task_001");
    assertCheck(result.dataSource === "static_json" && result.isFallback === true, `${name} enters static_json fallback`);
    assertCheck(result.errorSummary && !JSON.stringify(result.errorSummary).includes("stack"), `${name} exposes only safe error summary`);
  }
}

class FakeClassList {
  constructor() {
    this.values = new Set();
  }
  add(value) {
    this.values.add(value);
  }
  remove(value) {
    this.values.delete(value);
  }
  toggle(value, force) {
    if (force) this.values.add(value);
    else this.values.delete(value);
  }
}

class FakeElement {
  constructor(id) {
    this.id = id;
    this.innerHTML = "";
    this.textContent = "";
    this.value = "";
    this.disabled = false;
    this.hidden = false;
    this.dataset = {};
    this.className = "";
    this.classList = new FakeClassList();
    this.handlers = {};
  }
  addEventListener(type, handler) {
    if (!this.handlers[type]) this.handlers[type] = [];
    this.handlers[type].push(handler);
  }
  setAttribute(name, value) {
    this[name] = value;
  }
  focus() {}
  click() {
    for (const handler of this.handlers.click || []) {
      handler({ target: this, preventDefault() {} });
    }
  }
  closest() {
    return null;
  }
}

function createDomContext(fetchImpl) {
  const ids = [
    "recentTaskList",
    "taskTitle",
    "taskPromptSummary",
    "statusBadge",
    "dataSourceBadge",
    "dataSourceMeta",
    "workflowTimeline",
    "composerForm",
    "composerPrompt",
    "composerModeHint",
    "uploadReferenceBtn",
    "referenceFileInput",
    "referencePreviewList",
    "dropZone",
    "modelSelector",
    "aspectRatioSelector",
    "styleSelector",
    "mockAnalysisFailedBtn",
    "mockPreviewFailedBtn",
    "refreshDataBtn",
    "resetMockBtn",
    "newTaskNav",
    "previewLightbox",
    "lightboxImage",
    "lightboxTitle",
    "lightboxCounter",
    "lightboxPrevBtn",
    "lightboxNextBtn",
  ];
  const elements = Object.fromEntries(ids.map((id) => [id, new FakeElement(id)]));
  const logs = [];
  const context = {
    window: { addEventListener() {} },
    document: {
      getElementById: (id) => elements[id] || new FakeElement(id),
      querySelectorAll: () => [],
      addEventListener() {},
    },
    console: {
      info: (...args) => logs.push(["info", args.join(" ")]),
      warn: (...args) => logs.push(["warn", args.join(" ")]),
      debug: (...args) => logs.push(["debug", args.join(" ")]),
      error: (...args) => logs.push(["error", args.join(" ")]),
    },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    AbortController,
    Date,
    JSON,
    Array,
    Object,
    String,
    Boolean,
    Number,
    RegExp,
    encodeURIComponent,
    decodeURIComponent,
    URL: {
      createObjectURL: () => "blob:mock",
      revokeObjectURL() {},
    },
    fetch: fetchImpl,
  };
  vm.createContext(context);
  vm.runInContext(readText(ADAPTER_PATH), context, { filename: "workflowDataAdapter.js" });
  vm.runInContext(readText(APP_PATH), context, { filename: "app.js" });
  return { context, elements, logs };
}

async function verifyUiAndRace() {
  const recent = readJson(RECENT_PATH);
  const ui = createDomContext(async (url) => {
    const text = String(url);
    await new Promise((resolve) => setTimeout(resolve, 10));
    if (text === "./api/tasks/recent") return responseJson(200, recent);
    if (text.startsWith("./api/tasks/")) return responseJson(200, taskWithSensitiveOutputs());
    return responseJson(404, {});
  });
  await new Promise((resolve) => setTimeout(resolve, 80));
  assertCheck(ui.elements.dataSourceBadge.textContent.includes("API"), "UI shows API data source");
  assertCheck(ui.elements.dataSourceMeta.innerHTML.includes("Data Source"), "UI shows source metadata");
  assertCheck(ui.elements.workflowTimeline.innerHTML.includes("Read-only data"), "UI shows read-only data step");
  assertCheck(ui.elements.workflowTimeline.innerHTML.includes("output-list"), "UI shows safe outputs list");
  assertCheck(!ui.elements.workflowTimeline.innerHTML.includes("blocked"), "UI does not render sensitive output values");

  const refreshPromise = ui.context.refreshReadOnlyData();
  assertCheck(ui.elements.refreshDataBtn.disabled === true && ui.elements.refreshDataBtn.textContent === "Refreshing...", "Refresh shows loading state");
  await refreshPromise;
  assertCheck(ui.elements.refreshDataBtn.disabled === false && ui.elements.refreshDataBtn.textContent === "Refresh Data", "Refresh restores button state");

  const emptyRecentUi = createDomContext(async (url) => {
    const text = String(url);
    if (text === "./api/tasks/recent") return responseJson(200, []);
    if (text.startsWith("./api/tasks/")) return responseJson(200, readJson(TASK_PATH));
    return responseJson(404, {});
  });
  await new Promise((resolve) => setTimeout(resolve, 60));
  assertCheck(emptyRecentUi.elements.recentTaskList.innerHTML.includes("No recent tasks"), "UI shows empty recent tasks state");
  assertCheck(emptyRecentUi.elements.workflowTimeline.innerHTML.includes("No outputs yet"), "UI shows empty outputs state");

  const fallbackUi = createDomContext(async (url) => {
    const text = String(url);
    if (text.startsWith("./api/")) return responseJson(404, {});
    if (text.startsWith("./data/")) return responseJson(200, text.endsWith("recent_tasks.json") ? recent : readJson(TASK_PATH));
    return responseJson(404, {});
  });
  await new Promise((resolve) => setTimeout(resolve, 60));
  assertCheck(fallbackUi.elements.dataSourceBadge.textContent.includes("fallback"), "UI shows fallback source state");
  assertCheck(fallbackUi.elements.workflowTimeline.innerHTML.includes("Safe summary"), "UI shows safe fallback summary");

  const raceRecent = [
    { id: "slow_task", title: "Slow Task", status: "preview_created" },
    { id: "fast_task", title: "Fast Task", status: "preview_created" },
  ];
  const raceUi = createDomContext(async (url) => {
    const text = String(url);
    if (text === "./api/tasks/recent") return responseJson(200, raceRecent);
    if (text.includes("slow_task")) {
      await new Promise((resolve) => setTimeout(resolve, 80));
      return responseJson(200, { ...readJson(TASK_PATH), id: "slow_task", title: "Slow Task" });
    }
    if (text.includes("fast_task")) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return responseJson(200, { ...readJson(TASK_PATH), id: "fast_task", title: "Fast Task" });
    }
    return responseJson(200, readJson(TASK_PATH));
  });
  await new Promise((resolve) => setTimeout(resolve, 50));
  await Promise.all([
    raceUi.context.loadTaskWorkflowForUi("slow_task"),
    raceUi.context.loadTaskWorkflowForUi("fast_task"),
  ]);
  assertCheck(raceUi.elements.taskTitle.textContent === "Fast Task", "Stale task response does not overwrite latest UI");
  assertCheck(raceUi.logs.some((entry) => entry[0] === "debug" && entry[1].includes("ignore stale task response")), "Stale task response logs console.debug only");
  assertCheck(!raceUi.logs.some((entry) => entry[0] === "error"), "Race handling does not log console.error");
}

function httpGet(pathname) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: "127.0.0.1",
      port: VERIFY_PORT,
      method: "GET",
      path: pathname,
    }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => resolve({ status: res.statusCode, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

async function waitForServer() {
  const started = Date.now();
  while (Date.now() - started < 5000) {
    try {
      const result = await httpGet("/");
      if (result.status === 200) return;
    } catch (_error) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error("read-only server did not start");
}

async function verifyReadOnlyServer() {
  const child = spawn(process.execPath, [SERVER_PATH, String(VERIFY_PORT)], {
    cwd: ROOT,
    windowsHide: true,
    stdio: "ignore",
  });
  try {
    await waitForServer();
    const task = await httpGet("/api/tasks/mock_task_001");
    assertCheck(task.status === 200 && task.body.includes("mock_task_001"), "GET /api/tasks/mock_task_001 returns JSON");

    const recent = await httpGet("/api/tasks/recent");
    assertCheck(recent.status === 200 && recent.body.trim().startsWith("["), "GET /api/tasks/recent returns JSON array");

    const recentAsFixedRoute = JSON.parse(recent.body);
    assertCheck(Array.isArray(recentAsFixedRoute), "recent route is fixed list route");

    const unsafePaths = [
      "/api/tasks/../golden_memory",
      "/api/tasks/..%2Fgolden_memory",
      "/api/tasks/C:%5CUsers%5Ctest",
      "/api/tasks/../../provider",
    ];
    for (const unsafePath of unsafePaths) {
      const result = await httpGet(unsafePath);
      const safeStatus = result.status === 400 || result.status === 404;
      const safeBody = !result.body.includes("golden_memory") &&
        !result.body.includes("provider") &&
        !result.body.includes("E:\\") &&
        !result.body.includes("C:\\") &&
        !result.body.includes("stack");
      assertCheck(safeStatus && safeBody, `Unsafe path rejected: ${unsafePath}`);
    }
  } finally {
    child.kill();
  }
}

function verifyStaticGuardrails() {
  const adapterText = readText(ADAPTER_PATH);
  const appText = readText(APP_PATH);
  const serverText = readText(SERVER_PATH);
  const joined = [adapterText, appText, serverText].join("\n");

  assertCheck(adapterText.includes('const DATA_SOURCE_MODE = "api_readonly";'), "DATA_SOURCE_MODE remains api_readonly");
  assertCheck(adapterText.includes('const API_BASE_URL = "./api";'), "API_BASE_URL remains ./api");
  assertCheck(adapterText.includes('method: "GET"'), "fetchJsonReadOnly uses GET");
  assertCheck(adapterText.includes("api_readonly_failed") && adapterText.includes("static_json_success") && adapterText.includes("mock_success"), "Fallback chain markers remain present");
  assertCheck(adapterText.includes("memoryCache") && !joined.includes("localStorage") && !joined.includes("sessionStorage") && !joined.includes("IndexedDB"), "Cache is in-memory only");
  assertCheck(serverText.includes("SAFE_TASK_ID_RE") && serverText.includes("path.resolve"), "Read-only server has taskId and path boundary checks");

  for (const key of sensitiveKeys) {
    assertCheck(adapterText.toLowerCase().includes(key.toLowerCase()), `Blocked key is covered: ${key}`);
  }

  const forbiddenPatterns = [
    'method: "POST"',
    "method:'POST'",
    'method: "PUT"',
    "method:'PUT'",
    'method: "DELETE"',
    "method:'DELETE'",
    "realRun",
    "process.env",
  ];
  for (const pattern of forbiddenPatterns) {
    assertCheck(!joined.includes(pattern), `Forbidden pattern absent: ${pattern}`);
  }
}

async function main() {
  verifyStaticGuardrails();
  await verifyAdapterFallbackAndSafety();
  await verifyUiAndRace();
  await verifyReadOnlyServer();

  const failed = checks.filter((check) => !check.ok);
  for (const check of checks) {
    const mark = check.ok ? "PASS" : "FAIL";
    console.log(`${mark} ${check.name}${check.detail ? ` - ${check.detail}` : ""}`);
  }
  console.log(`SUMMARY ${checks.length - failed.length}/${checks.length} checks passed`);

  if (failed.length) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`FAIL verification crashed: ${error && error.message ? error.message : "unknown error"}`);
  process.exitCode = 1;
});
