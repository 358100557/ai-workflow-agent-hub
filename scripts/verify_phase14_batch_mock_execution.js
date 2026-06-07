const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const rootDir = path.resolve(__dirname, "..");
const checkedFiles = [
  "docs/phase14_batch_image_mock_execution.md",
  "scripts/mockBatchImageExecutor.js",
  "docs/examples/batch_mock_execution.success.json",
  "docs/examples/batch_mock_execution.partial_success.json",
  "docs/examples/batch_mock_execution.failed.json",
  "docs/examples/batch_mock_item.success.json",
  "docs/examples/batch_mock_item.failed.json",
  "docs/examples/batch_mock_safe_result.partial_success.json",
  "docs/examples/batch_mock_failure_review.json",
];

const exampleFiles = checkedFiles.filter((file) => file.endsWith(".json"));
const brandTerms = ["\u5c0f\u7c73", "S" + "U7", "xia" + "omi", "Xia" + "omi"];
const blockedJsonKeys = [
  "access_key",
  "token",
  "api_key",
  "secret",
  "cli",
  "command",
  "stdout",
  "stderr",
  "internal_path",
  "raw_payload",
  "request_body",
  "headers",
];
const concreteProviderNames = [
  "\u5c0f\u4e91\u96c0",
  "Pip" + "pit",
  "Open" + "AI",
  "Running" + "Hub",
  "Run" + "way",
  "K" + "ling",
  "V" + "eo",
  "Ban" + "ana",
  "Ji" + "meng",
];

const expectedExports = [
  "createMockBatchExecutionPlan",
  "runMockBatchImageExecution",
  "buildMockBatchItemResult",
  "buildMockBatchSafeResult",
  "buildMockBatchFailureReview",
];

const report = {
  checked_files: checkedFiles,
  json_parse_result: [],
  mock_executor_export_result: [],
  all_success_result: [],
  partial_success_result: [],
  all_failed_result: [],
  failure_review_result: [],
  safe_link_result: [],
  initial_limit_wording_check: [],
  raw_file_absence_check: [],
  env_local_git_safety_check: [],
  brand_scan_result: [],
  sensitive_field_scan_result: [],
};

function filePath(relativePath) {
  return path.join(rootDir, relativePath);
}

function readText(relativePath) {
  return fs.readFileSync(filePath(relativePath), "utf8");
}

function push(group, file, ok, detail) {
  report[group].push({ file, ok, detail });
}

function assertCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function parseJson(relativePath) {
  const parsed = JSON.parse(readText(relativePath));
  push("json_parse_result", relativePath, true, "valid JSON");
  return parsed;
}

function collectPairs(value, prefix = "") {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => collectPairs(item, `${prefix}[${index}]`));
  }
  const pairs = [];
  for (const [key, child] of Object.entries(value)) {
    const next = prefix ? `${prefix}.${key}` : key;
    pairs.push({ key, path: next, value: child });
    pairs.push(...collectPairs(child, next));
  }
  return pairs;
}

function verifyBrandScan(relativePath) {
  const text = readText(relativePath);
  const hits = brandTerms.filter((term) => text.includes(term));
  assertCondition(hits.length === 0, `blocked brand terms found: ${hits.join(", ")}`);
  push("brand_scan_result", relativePath, true, "no blocked brand terms");
}

function verifySensitiveObject(label, value) {
  const text = JSON.stringify(value);
  const providerHits = concreteProviderNames.filter((term) => text.includes(term));
  const keyHits = collectPairs(value)
    .filter((pair) => blockedJsonKeys.includes(String(pair.key).toLowerCase()))
    .map((pair) => pair.path);
  assertCondition(providerHits.length === 0, `concrete external provider names found: ${providerHits.join(", ")}`);
  assertCondition(keyHits.length === 0, `blocked sensitive JSON keys found: ${keyHits.join(", ")}`);
  push("sensitive_field_scan_result", label, true, "no real sensitive values");
}

function verifyNoBatchVideoAllowed(relativePath) {
  const text = readText(relativePath).toLowerCase();
  assertCondition(!text.includes("batch_video_allowed"), `${relativePath} must not contain batch_video_allowed`);
  assertCondition(!text.includes("batch video allowed"), `${relativePath} must not contain batch video allowed`);
}

function verifySafeUrls(label, value) {
  const urlPairs = collectPairs(value).filter((pair) => String(pair.key).toLowerCase() === "url");
  for (const pair of urlPairs) {
    assertCondition(typeof pair.value === "string", `${label} ${pair.path} must be a string`);
    assertCondition(
      pair.value.startsWith("safe://") || pair.value.startsWith("placeholder://"),
      `${label} ${pair.path} must use safe:// or placeholder://`
    );
  }
  push("safe_link_result", label, true, `${urlPairs.length} safe links checked`);
}

function verifyModule() {
  const executor = require("./mockBatchImageExecutor");
  for (const name of expectedExports) {
    assertCondition(typeof executor[name] === "function", `${name} export missing`);
  }
  push("mock_executor_export_result", "scripts/mockBatchImageExecutor.js", true, "all expected exports exist");
  return executor;
}

function loadAcceptedBatchTask() {
  const input = JSON.parse(readText("docs/examples/batch_preflight.accepted.json"));
  return {
    ...input.batch_task,
    batch_id: "batch_mock_execution_001",
    items: input.batch_task.items.map((item, index) => ({
      ...item,
      item_id: `batch_mock_item_${String(index + 1).padStart(3, "0")}`,
      item_index: index,
    })),
  };
}

function verifyAllSuccess(executor, batchTask) {
  const result = executor.runMockBatchImageExecution(batchTask, { outcome: "all_success" });
  assertCondition(result.status === "success", "all_success status must be success");
  assertCondition(result.ok === true, "all_success ok must be true");
  assertCondition(result.success_count === 4, "all_success success_count must be 4");
  assertCondition(result.failed_count === 0, "all_success failed_count must be 0");
  assertCondition(result.safe_outputs.images.length === 4, "all_success must include 4 safe images");
  assertCondition(result.raw_blocked === true, "all_success raw_blocked must be true");
  verifySafeUrls("mock:all_success", result);
  verifySensitiveObject("mock:all_success", result);
  push("all_success_result", "runMockBatchImageExecution(all_success)", true, "success_count=4 failed_count=0");
}

function verifyPartialSuccess(executor, batchTask) {
  const result = executor.runMockBatchImageExecution(batchTask, { outcome: "partial_success" });
  assertCondition(result.status === "partial_success", "partial_success status must be partial_success");
  assertCondition(result.ok === true, "partial_success ok must be true");
  assertCondition(result.success_count === 3, "partial_success success_count must be 3");
  assertCondition(result.failed_count === 1, "partial_success failed_count must be 1");
  assertCondition(result.failed_items.length === 1, "partial_success must include 1 failed item");
  assertCondition(result.safe_outputs.images.length === 3, "partial_success must include 3 safe images");
  assertCondition(result.failed_items[0].failure_review, "partial_success failed item must include failure_review");
  assertCondition(result.raw_blocked === true, "partial_success raw_blocked must be true");
  verifySafeUrls("mock:partial_success", result);
  verifySensitiveObject("mock:partial_success", result);
  push("partial_success_result", "runMockBatchImageExecution(partial_success)", true, "success_count=3 failed_count=1");
}

function verifyAllFailed(executor, batchTask) {
  const result = executor.runMockBatchImageExecution(batchTask, { outcome: "all_failed" });
  assertCondition(result.status === "failed", "all_failed status must be failed");
  assertCondition(result.ok === false, "all_failed ok must be false");
  assertCondition(result.success_count === 0, "all_failed success_count must be 0");
  assertCondition(result.failed_count === 4, "all_failed failed_count must be 4");
  assertCondition(result.failed_items.length === 4, "all_failed must include 4 failed items");
  assertCondition(result.raw_blocked === true, "all_failed raw_blocked must be true");
  for (const failed of result.failed_items) {
    assertCondition(failed.failure_review, "all_failed item missing failure_review");
  }
  verifySafeUrls("mock:all_failed", result);
  verifySensitiveObject("mock:all_failed", result);
  push("all_failed_result", "runMockBatchImageExecution(all_failed)", true, "success_count=0 failed_count=4");
}

function verifyExampleShapes(parsed) {
  const success = parsed["docs/examples/batch_mock_execution.success.json"];
  const partial = parsed["docs/examples/batch_mock_execution.partial_success.json"];
  const failed = parsed["docs/examples/batch_mock_execution.failed.json"];
  const itemSuccess = parsed["docs/examples/batch_mock_item.success.json"];
  const itemFailed = parsed["docs/examples/batch_mock_item.failed.json"];
  const safePartial = parsed["docs/examples/batch_mock_safe_result.partial_success.json"];
  const failureReview = parsed["docs/examples/batch_mock_failure_review.json"];

  assertCondition(success.status === "success", "success example status mismatch");
  assertCondition(success.success_count === 4 && success.failed_count === 0, "success example counts mismatch");
  assertCondition(success.item_results.length === 4, "success item_results length mismatch");
  assertCondition(success.batch_safe_result.status === "success", "success batch safe status mismatch");
  assertCondition(success.execution_plan.real_run_blocked === true, "success real_run_blocked must be true");
  assertCondition(success.execution_plan.provider_called === false, "success provider_called must be false");

  assertCondition(partial.status === "partial_success", "partial example status mismatch");
  assertCondition(partial.success_count === 3 && partial.failed_count === 1, "partial example counts mismatch");
  assertCondition(partial.failed_items.length === 1, "partial failed_items length mismatch");
  assertCondition(Boolean(partial.failed_items[0].failure_review), "partial failed item missing failure_review");

  assertCondition(failed.status === "failed", "failed example status mismatch");
  assertCondition(failed.ok === false, "failed example ok mismatch");
  assertCondition(failed.success_count === 0 && failed.failed_count === 4, "failed example counts mismatch");
  assertCondition(failed.failed_items.length === 4, "failed failed_items length mismatch");
  for (const failedItem of failed.failed_items) {
    assertCondition(Boolean(failedItem.failure_review), "failed example item missing failure_review");
  }

  assertCondition(itemSuccess.status === "success", "success item status mismatch");
  assertCondition(itemSuccess.safe_outputs.images.length === 1, "success item image count mismatch");
  assertCondition(itemFailed.status === "failed", "failed item status mismatch");
  assertCondition(itemFailed.safe_outputs.images.length === 0, "failed item image count mismatch");
  assertCondition(Boolean(itemFailed.failure_review), "failed item missing failure_review");
  assertCondition(safePartial.status === "partial_success", "safe partial status mismatch");
  assertCondition(safePartial.safe_outputs.images.length === 3, "safe partial image count mismatch");
  assertCondition(safePartial.failed_items.length === 1, "safe partial failed item count mismatch");
  assertCondition(Boolean(failureReview.failure_review), "failure review example missing failure_review");
  push("failure_review_result", "docs/examples/batch_mock_failure_review.json", true, "failure review examples valid");
}

function findRawFiles(dir) {
  const found = [];
  const skipDirs = new Set([".git", "node_modules", ".codex"]);
  function walk(current) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!skipDirs.has(entry.name)) walk(path.join(current, entry.name));
        continue;
      }
      if (entry.name === "raw_result.json" || entry.name === "raw_status.json") {
        found.push(path.relative(rootDir, path.join(current, entry.name)));
      }
    }
  }
  walk(dir);
  return found;
}

function verifyRawFileAbsence() {
  const rawFiles = findRawFiles(rootDir);
  assertCondition(rawFiles.length === 0, `raw files found: ${rawFiles.join(", ")}`);
  push("raw_file_absence_check", "workspace", true, "no raw_result.json or raw_status.json files");
}

function verifyEnvLocalGitSafety() {
  const status = execFileSync("git", ["status", "--short", ".env.local"], { cwd: rootDir, encoding: "utf8" }).trim();
  const tracked = execFileSync("git", ["ls-files", ".env.local"], { cwd: rootDir, encoding: "utf8" }).trim();
  assertCondition(status === "", ".env.local must not appear in git status");
  assertCondition(tracked === "", ".env.local must not be tracked");
  push("env_local_git_safety_check", ".env.local", true, "not staged or tracked");
}

function verifyInitialLimitWording() {
  const doc = readText("docs/phase14_batch_image_mock_execution.md");
  assertCondition(doc.includes("not a permanent Hermes batch limit"), "document must state initial limit is not permanent");
  assertCondition(doc.includes("8, 12, 20+"), "document must mention future configurable larger limits");
  assertCondition(!doc.includes("Hermes can only generate four images"), "document must not state a permanent four image limit");
  push("initial_limit_wording_check", "docs/phase14_batch_image_mock_execution.md", true, "initial limit wording is temporary");
}

function run() {
  let failed = false;
  const parsed = {};
  let executor = null;

  try {
    executor = verifyModule();
  } catch (error) {
    failed = true;
    push("mock_executor_export_result", "scripts/mockBatchImageExecutor.js", false, error.message);
  }

  for (const file of checkedFiles) {
    try {
      assertCondition(fs.existsSync(filePath(file)), `${file} missing`);
      verifyBrandScan(file);
      verifyNoBatchVideoAllowed(file);
      if (file.endsWith(".json")) {
        parsed[file] = parseJson(file);
        assertCondition(parsed[file].schema_version === "14-3A", `${file} schema_version must be 14-3A`);
        verifySensitiveObject(file, parsed[file]);
        verifySafeUrls(file, parsed[file]);
      } else {
        push("sensitive_field_scan_result", file, true, "documentation/script mentions are allowed for rules");
      }
    } catch (error) {
      failed = true;
      push("json_parse_result", file, false, error.message);
    }
  }

  try {
    verifyExampleShapes(parsed);
    const batchTask = loadAcceptedBatchTask();
    verifyAllSuccess(executor, batchTask);
    verifyPartialSuccess(executor, batchTask);
    verifyAllFailed(executor, batchTask);
    verifyInitialLimitWording();
    verifyRawFileAbsence();
    verifyEnvLocalGitSafety();
  } catch (error) {
    failed = true;
    push("all_success_result", "verify_phase14_batch_mock_execution", false, error.message);
  }

  console.log(JSON.stringify(report, null, 2));
  if (failed) {
    console.error("final FAIL");
    process.exit(1);
  }
  console.log("final PASS");
}

run();
