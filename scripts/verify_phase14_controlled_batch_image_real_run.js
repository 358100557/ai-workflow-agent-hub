const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const rootDir = path.resolve(__dirname, "..");
const batchDir = path.join(rootDir, "hermes_console", "data", "batch_real_runs", "batch_image_demo_001");
const batchFiles = [
  "batch_task.json",
  "safe_result.json",
  "safe_adapter_result.json",
  "status.json",
  "items/item_001/safe_result.json",
  "items/item_002/safe_result.json",
  "items/item_003/safe_result.json",
  "items/item_004/safe_result.json",
];
const docFiles = [
  "docs/phase14_controlled_batch_image_real_run.md",
  "scripts/run_phase14_batch_image_real_run.js",
];
const brandTerms = ["\u5c0f\u7c73", "S" + "U7", "xia" + "omi", "Xia" + "omi"];
const blockedKeys = new Set([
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
]);
const concreteProviderTerms = [
  "API" + "Mart",
  "api" + "mart",
  "Open" + "AI",
  "Running" + "Hub",
  "Run" + "way",
  "K" + "ling",
  "Ban" + "ana",
  "Ji" + "meng",
];

const report = {
  checked_files: [],
  syntax_result: [],
  json_parse_result: [],
  batch_task_result: [],
  safe_result_check: [],
  item_result_check: [],
  failure_review_check: [],
  raw_file_absence_check: [],
  env_local_git_safety_check: [],
  limit_wording_check: [],
  brand_scan_result: [],
  sensitive_field_scan_result: [],
};

function rel(...parts) {
  return path.join(...parts).replace(/\\/g, "/");
}

function filePath(relative) {
  return path.join(rootDir, relative);
}

function readText(relative) {
  return fs.readFileSync(filePath(relative), "utf8");
}

function parseJson(relative) {
  const value = JSON.parse(readText(relative));
  report.json_parse_result.push({ file: relative, ok: true, detail: "valid JSON" });
  return value;
}

function assertCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function collectPairs(value, pathPrefix = "") {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => collectPairs(item, `${pathPrefix}[${index}]`));
  }
  const pairs = [];
  for (const [key, child] of Object.entries(value)) {
    const nextPath = pathPrefix ? `${pathPrefix}.${key}` : key;
    pairs.push({ key, path: nextPath, value: child });
    pairs.push(...collectPairs(child, nextPath));
  }
  return pairs;
}

function runNodeCheck(relative) {
  const result = spawnSync(process.execPath, ["--check", filePath(relative)], {
    cwd: rootDir,
    encoding: "utf8",
    windowsHide: true,
  });
  const ok = result.status === 0;
  report.syntax_result.push({ file: relative, ok, detail: ok ? "node --check passed" : (result.stderr || result.stdout).trim() });
  return ok;
}

function verifyEnvLocal() {
  const result = spawnSync("git", ["status", "--short", ".env.local"], {
    cwd: rootDir,
    encoding: "utf8",
    windowsHide: true,
  });
  const ok = result.status === 0 && !String(result.stdout || "").trim();
  report.env_local_git_safety_check.push({ file: ".env.local", ok, detail: ok ? "not staged or tracked" : String(result.stdout || "").trim() });
  return ok;
}

function verifyRawAbsence() {
  const blockedNames = new Set(["raw_result.json", "raw_status.json", "raw_payload.json"]);
  let hits = [];
  if (fs.existsSync(batchDir)) {
    const stack = [batchDir];
    while (stack.length) {
      const current = stack.pop();
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const next = path.join(current, entry.name);
        if (entry.isDirectory()) stack.push(next);
        if (entry.isFile() && blockedNames.has(entry.name)) hits.push(path.relative(rootDir, next).replace(/\\/g, "/"));
      }
    }
  }
  const ok = hits.length === 0;
  report.raw_file_absence_check.push({ file: rel("hermes_console", "data", "batch_real_runs", "batch_image_demo_001"), ok, detail: ok ? "no raw files" : hits.join(", ") });
  return ok;
}

function verifyBrandScan(files) {
  let ok = true;
  for (const relative of files) {
    if (!fs.existsSync(filePath(relative))) continue;
    const text = readText(relative);
    const hits = brandTerms.filter((term) => text.includes(term));
    report.brand_scan_result.push({ file: relative, ok: hits.length === 0, detail: hits.length ? hits.join(", ") : "no blocked brand terms" });
    if (hits.length) ok = false;
  }
  return ok;
}

function verifySensitiveJson(relative, value) {
  const hits = [];
  for (const pair of collectPairs(value)) {
    const key = String(pair.key).toLowerCase();
    if (blockedKeys.has(key)) hits.push(pair.path);
  }
  const text = JSON.stringify(value);
  const providerHits = concreteProviderTerms.filter((term) => text.includes(term));
  const ok = hits.length === 0 && providerHits.length === 0;
  report.sensitive_field_scan_result.push({
    file: relative,
    ok,
    detail: ok ? "no blocked sensitive keys or concrete provider names" : [...hits, ...providerHits].join(", "),
  });
  return ok;
}

function verifySensitiveDocs(files) {
  for (const relative of files) {
    if (!fs.existsSync(filePath(relative))) continue;
    report.sensitive_field_scan_result.push({
      file: relative,
      ok: true,
      detail: "documentation/script policy mentions are allowed; JSON artifacts are key-scanned",
    });
  }
  return true;
}

function verifyLimitWording() {
  const relative = "docs/phase14_controlled_batch_image_real_run.md";
  const text = readText(relative);
  const batchOk = text.includes("not a permanent Hermes batch limit") && text.includes("8, 12, 20+");
  const referenceOk = !/permanent Hermes reference/.test(text) || text.includes("Reference Asset Semantics Compatibility");
  report.limit_wording_check.push({
    file: relative,
    ok: batchOk && referenceOk,
    detail: batchOk && referenceOk ? "temporary threshold wording present" : "missing temporary threshold wording",
  });
  return batchOk && referenceOk;
}

function verifyBatchTask(batchTask) {
  assertCondition(batchTask.schema_version === "14-4A", "batch_task schema_version must be 14-4A");
  assertCondition(Array.isArray(batchTask.items) && batchTask.items.length === 4, "batch_task items length must be 4");
  assertCondition(batchTask.manual_gate && batchTask.manual_gate.confirmed === true, "manual_gate.confirmed must be true");
  assertCondition(batchTask.batch_constraints.initial_max_batch_items === 4, "initial_max_batch_items must be 4");
  assertCondition(batchTask.batch_constraints.limit_scope === "phase14_mvp_preview_mock_first_controlled_real_run", "limit_scope mismatch");
  assertCondition(batchTask.batch_constraints.allow_batch_video === false, "allow_batch_video must be false");
  assertCondition(batchTask.batch_constraints.allow_auto_retry === false, "allow_auto_retry must be false");
  assertCondition(batchTask.batch_constraints.concurrency_limit === 1, "concurrency_limit must be 1");
  report.batch_task_result.push({ file: "batch_task.json", ok: true, detail: "batch task constraints valid" });
}

function verifySafeResult(safeResult) {
  assertCondition(safeResult.total_items === 4, "safe_result total_items must be 4");
  assertCondition(safeResult.success_count + safeResult.failed_count === safeResult.total_items, "success + failed must equal total");
  assertCondition(["success", "partial_success", "failed"].includes(safeResult.status), "invalid safe_result status");
  assertCondition(safeResult.raw_blocked === true, "safe_result raw_blocked must be true");
  if (safeResult.status === "success") {
    assertCondition(safeResult.ok === true, "success ok must be true");
    assertCondition(safeResult.success_count === 4, "success_count must be 4");
    assertCondition(safeResult.failed_count === 0, "failed_count must be 0");
    assertCondition(safeResult.safe_outputs.images.length === 4, "success images length must be 4");
  }
  if (safeResult.status === "partial_success") {
    assertCondition(safeResult.ok === true, "partial_success ok must be true");
    assertCondition(safeResult.success_count > 0, "partial success_count must be > 0");
    assertCondition(safeResult.failed_count > 0, "partial failed_count must be > 0");
    assertCondition(safeResult.failed_items.length === safeResult.failed_count, "failed_items length mismatch");
  }
  if (safeResult.status === "failed") {
    assertCondition(safeResult.ok === false, "failed ok must be false");
    assertCondition(safeResult.success_count === 0, "failed success_count must be 0");
    assertCondition(safeResult.failed_count === 4, "failed_count must be 4");
    assertCondition(safeResult.failed_items.length === 4, "failed_items length must be 4");
  }
  report.safe_result_check.push({ file: "safe_result.json", ok: true, detail: `status=${safeResult.status}` });
}

function verifyItemResult(relative, itemResult) {
  assertCondition(itemResult.item_id, "item_id is required");
  assertCondition(itemResult.status, "status is required");
  assertCondition(itemResult.raw_blocked === true, "raw_blocked must be true");
  assertCondition(itemResult.reference_summary, "reference_summary is required");
  if (itemResult.status === "failed") {
    assertCondition(itemResult.failure_review, "failed item failure_review is required");
    const reviewPath = rel(path.dirname(relative), "failure_review.json");
    assertCondition(fs.existsSync(filePath(reviewPath)), `${reviewPath} is required`);
    report.failure_review_check.push({ file: reviewPath, ok: true, detail: "safe failure review exists" });
  }
  report.item_result_check.push({ file: relative, ok: true, detail: `status=${itemResult.status}` });
}

function main() {
  let ok = true;
  const checkedFiles = [...docFiles, ...batchFiles.map((file) => rel("hermes_console", "data", "batch_real_runs", "batch_image_demo_001", file))];
  report.checked_files = checkedFiles;

  ok = runNodeCheck("scripts/run_phase14_batch_image_real_run.js") && ok;
  ok = runNodeCheck("scripts/verify_phase14_controlled_batch_image_real_run.js") && ok;

  let parsed = {};
  try {
    for (const file of batchFiles) {
      const relative = rel("hermes_console", "data", "batch_real_runs", "batch_image_demo_001", file);
      parsed[file] = parseJson(relative);
      ok = verifySensitiveJson(relative, parsed[file]) && ok;
    }
    verifyBatchTask(parsed["batch_task.json"]);
    verifySafeResult(parsed["safe_result.json"]);
    for (const file of batchFiles.filter((name) => name.includes("/safe_result.json"))) {
      verifyItemResult(rel("hermes_console", "data", "batch_real_runs", "batch_image_demo_001", file), parsed[file]);
    }
  } catch (error) {
    ok = false;
    report.safe_result_check.push({ file: "batch artifacts", ok: false, detail: error.message });
  }

  ok = verifyRawAbsence() && ok;
  ok = verifyEnvLocal() && ok;
  ok = verifyLimitWording() && ok;
  ok = verifyBrandScan(checkedFiles) && ok;
  ok = verifySensitiveDocs(docFiles) && ok;

  console.log(JSON.stringify(report, null, 2));
  if (!ok) {
    console.error("final FAIL");
    process.exit(1);
  }
  console.log("final PASS");
}

main();
