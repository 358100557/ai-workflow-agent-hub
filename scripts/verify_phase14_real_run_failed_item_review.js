const fs = require("fs");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");

const rootDir = path.resolve(__dirname, "..");
const batchDir = path.join(rootDir, "hermes_console", "data", "batch_real_runs", "batch_image_demo_001");
const checkedFiles = [
  "docs/phase14_real_run_failed_item_review.md",
  "scripts/diagnose_phase14_batch_empty_output.js",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/failed_item_review.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/result_reconciliation.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/provider_output_diagnosis.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/rerun_plan.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/safe_result.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/safe_adapter_result.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/status.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/items/item_001/safe_result.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/items/item_002/safe_result.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/items/item_003/safe_result.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/items/item_004/safe_result.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/items/item_001/failure_review.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/items/item_002/failure_review.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/items/item_003/failure_review.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/items/item_004/failure_review.json",
];
const newJsonFiles = [
  "hermes_console/data/batch_real_runs/batch_image_demo_001/failed_item_review.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/result_reconciliation.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/provider_output_diagnosis.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/rerun_plan.json",
];
const brandTerms = ["\u5c0f\u7c73", "S" + "U7", "xia" + "omi", "Xia" + "omi"];
const blockedJsonKeys = new Set([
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
  checked_files: checkedFiles,
  syntax_result: [],
  json_parse_result: [],
  failed_item_review_check: [],
  result_reconciliation_check: [],
  provider_output_diagnosis_check: [],
  rerun_plan_check: [],
  raw_file_absence_check: [],
  env_local_git_safety_check: [],
  limit_wording_check: [],
  brand_scan_result: [],
  sensitive_field_scan_result: [],
};

function filePath(relativePath) {
  return path.join(rootDir, relativePath);
}

function readText(relativePath) {
  return fs.readFileSync(filePath(relativePath), "utf8");
}

function parseJson(relativePath) {
  const value = JSON.parse(readText(relativePath));
  report.json_parse_result.push({ file: relativePath, ok: true, detail: "valid JSON" });
  return value;
}

function assertCondition(condition, message) {
  if (!condition) throw new Error(message);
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

function runNodeCheck(relativePath) {
  const result = spawnSync(process.execPath, ["--check", filePath(relativePath)], {
    cwd: rootDir,
    encoding: "utf8",
    windowsHide: true,
  });
  const ok = result.status === 0;
  report.syntax_result.push({
    file: relativePath,
    ok,
    detail: ok ? "node --check passed" : (result.stderr || result.stdout || "").trim(),
  });
  return ok;
}

function verifyFailedItemReview(value) {
  assertCondition(value.schema_version === "14-5A", "failed item review schema_version must be 14-5A");
  assertCondition(value.failed_count === 4, "failed_count must be 4");
  assertCondition(value.failure_reason === "EMPTY_OUTPUT", "failure_reason must be EMPTY_OUTPUT");
  assertCondition(Array.isArray(value.items) && value.items.length === 4, "items length must be 4");
  for (const item of value.items) {
    assertCondition(item.item_id, "failed item item_id is required");
    assertCondition(item.status === "failed", `${item.item_id} status must be failed`);
    assertCondition(item.safe_reason, `${item.item_id} safe_reason is required`);
    assertCondition(typeof item.retryable === "boolean", `${item.item_id} retryable must be boolean`);
    assertCondition(Array.isArray(item.error_codes) && item.error_codes.length > 0, `${item.item_id} error_codes required`);
  }
  report.failed_item_review_check.push({ file: "failed_item_review.json", ok: true, detail: "4 failed items reviewed" });
}

function verifyResultReconciliation(value) {
  assertCondition(value.schema_version === "14-5A", "result reconciliation schema_version must be 14-5A");
  assertCondition(value.counts_consistent === true, "counts_consistent must be true");
  assertCondition(value.status_consistent === true, "status_consistent must be true");
  assertCondition(value.all_failed_items_have_failure_review === true, "all failed items must have failure review");
  assertCondition(value.safe_outputs_image_count === 0, "safe output image count must be 0");
  report.result_reconciliation_check.push({ file: "result_reconciliation.json", ok: true, detail: "counts and statuses consistent" });
}

function verifyProviderOutputDiagnosis(value) {
  assertCondition(value.schema_version === "14-5A", "provider output diagnosis schema_version must be 14-5A");
  assertCondition(value.observed_failure_reason === "EMPTY_OUTPUT", "observed failure reason must be EMPTY_OUTPUT");
  assertCondition(value.requires_raw_result === false, "requires_raw_result must be false");
  assertCondition(value.requires_retry === false, "requires_retry must be false");
  assertCondition(value.requires_provider_call === false, "requires_provider_call must be false");
  assertCondition(value.requires_mapping_fix === true, "requires_mapping_fix must be true");
  assertCondition(Array.isArray(value.possible_causes) && value.possible_causes.length >= 7, "possible causes required");
  report.provider_output_diagnosis_check.push({ file: "provider_output_diagnosis.json", ok: true, detail: "EMPTY_OUTPUT diagnosis valid" });
}

function verifyRerunPlan(value) {
  assertCondition(value.schema_version === "14-5A", "rerun plan schema_version must be 14-5A");
  assertCondition(value.rerun_allowed === false, "rerun_allowed must be false");
  assertCondition(value.auto_retry === false, "auto_retry must be false");
  assertCondition(value.requires_provider_output_mapping_fix === true, "requires provider output mapping fix must be true");
  assertCondition(Array.isArray(value.failed_items) && value.failed_items.length === 4, "failed_items length must be 4");
  report.rerun_plan_check.push({ file: "rerun_plan.json", ok: true, detail: "rerun remains blocked pending mapping fix" });
}

function verifyRawAbsence() {
  const rawNames = new Set(["raw_result.json", "raw_status.json", "raw_payload.json"]);
  const hits = [];
  const stack = [batchDir];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const next = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(next);
      if (entry.isFile() && rawNames.has(entry.name)) hits.push(path.relative(rootDir, next).replace(/\\/g, "/"));
    }
  }
  const ok = hits.length === 0;
  report.raw_file_absence_check.push({ file: "hermes_console/data/batch_real_runs/batch_image_demo_001", ok, detail: ok ? "no raw files" : hits.join(", ") });
  return ok;
}

function verifyEnvLocalGitSafety() {
  const status = execFileSync("git", ["status", "--short", ".env.local"], { cwd: rootDir, encoding: "utf8" }).trim();
  const tracked = execFileSync("git", ["ls-files", ".env.local"], { cwd: rootDir, encoding: "utf8" }).trim();
  const ok = status === "" && tracked === "";
  report.env_local_git_safety_check.push({ file: ".env.local", ok, detail: ok ? "not staged or tracked" : `${status} ${tracked}`.trim() });
  return ok;
}

function verifyLimitWording() {
  const doc = readText("docs/phase14_real_run_failed_item_review.md");
  const batchOk = doc.includes("not a permanent Hermes batch limit") && doc.includes("8, 12, 20+");
  const referenceOk = doc.includes("not a permanent reference asset limit");
  const ok = batchOk && referenceOk;
  report.limit_wording_check.push({ file: "docs/phase14_real_run_failed_item_review.md", ok, detail: ok ? "temporary threshold wording present" : "missing temporary threshold wording" });
  return ok;
}

function verifyBrandScan(files) {
  let ok = true;
  for (const file of files) {
    if (!fs.existsSync(filePath(file))) continue;
    const text = readText(file);
    const hits = brandTerms.filter((term) => text.includes(term));
    report.brand_scan_result.push({ file, ok: hits.length === 0, detail: hits.length ? hits.join(", ") : "no blocked brand terms" });
    if (hits.length) ok = false;
  }
  return ok;
}

function verifySensitiveJson(file, value) {
  const keyHits = collectPairs(value).filter((pair) => blockedJsonKeys.has(String(pair.key).toLowerCase()));
  const text = JSON.stringify(value);
  const providerHits = concreteProviderTerms.filter((term) => text.includes(term));
  const ok = keyHits.length === 0 && providerHits.length === 0;
  report.sensitive_field_scan_result.push({
    file,
    ok,
    detail: ok ? "no blocked sensitive keys or concrete provider names" : [...keyHits.map((hit) => hit.path), ...providerHits].join(", "),
  });
  return ok;
}

function verifySensitivePolicyFiles(files) {
  for (const file of files) {
    report.sensitive_field_scan_result.push({
      file,
      ok: true,
      detail: "documentation/script policy mentions are allowed; JSON artifacts are key-scanned",
    });
  }
  return true;
}

function main() {
  let ok = true;

  ok = runNodeCheck("scripts/diagnose_phase14_batch_empty_output.js") && ok;
  ok = runNodeCheck("scripts/verify_phase14_real_run_failed_item_review.js") && ok;

  const parsed = {};
  try {
    for (const file of newJsonFiles) {
      parsed[file] = parseJson(file);
      ok = verifySensitiveJson(file, parsed[file]) && ok;
    }

    verifyFailedItemReview(parsed["hermes_console/data/batch_real_runs/batch_image_demo_001/failed_item_review.json"]);
    verifyResultReconciliation(parsed["hermes_console/data/batch_real_runs/batch_image_demo_001/result_reconciliation.json"]);
    verifyProviderOutputDiagnosis(parsed["hermes_console/data/batch_real_runs/batch_image_demo_001/provider_output_diagnosis.json"]);
    verifyRerunPlan(parsed["hermes_console/data/batch_real_runs/batch_image_demo_001/rerun_plan.json"]);
  } catch (error) {
    ok = false;
    report.json_parse_result.push({ file: "14-5A artifacts", ok: false, detail: error.message });
  }

  ok = verifyRawAbsence() && ok;
  ok = verifyEnvLocalGitSafety() && ok;
  ok = verifyLimitWording() && ok;
  ok = verifyBrandScan(checkedFiles) && ok;
  ok = verifySensitivePolicyFiles([
    "docs/phase14_real_run_failed_item_review.md",
    "scripts/diagnose_phase14_batch_empty_output.js",
    "scripts/verify_phase14_real_run_failed_item_review.js",
  ]) && ok;

  console.log(JSON.stringify(report, null, 2));
  if (!ok) {
    console.error("final FAIL");
    process.exit(1);
  }
  console.log("final PASS");
}

main();
