const fs = require("fs");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");

const rootDir = path.resolve(__dirname, "..");
const batchDir = path.join(rootDir, "hermes_console", "data", "batch_real_runs", "batch_image_demo_001");
const checkedFiles = [
  "docs/phase14_mapped_result_reconciliation.md",
  "scripts/reconcile_phase14_mapped_results.js",
  "scripts/batchImageSafeOutputMapper.js",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/mapped_result_reconciliation.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/controlled_rerun_readiness.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/rerun_requirements.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/safe_result.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/safe_adapter_result.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/status.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/failed_item_review.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/result_reconciliation.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/provider_output_diagnosis.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/rerun_plan.json",
];
const newJsonFiles = [
  "hermes_console/data/batch_real_runs/batch_image_demo_001/mapped_result_reconciliation.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/controlled_rerun_readiness.json",
  "hermes_console/data/batch_real_runs/batch_image_demo_001/rerun_requirements.json",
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
  mapped_reconciliation_result: [],
  controlled_rerun_readiness_result: [],
  rerun_requirements_result: [],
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

function verifyMappedReconciliation(value) {
  assertCondition(value.schema_version === "14-5C", "mapped reconciliation schema_version must be 14-5C");
  assertCondition(value.total_items === 4, "total_items must be 4");
  assertCondition(value.mapped_success_count + value.mapped_failed_count === value.total_items, "mapped counts must equal total_items");
  assertCondition(["success", "partial_success", "failed"].includes(value.mapped_status), "mapped_status invalid");
  assertCondition(value.counts_consistent === true, "counts_consistent must be true");
  assertCondition(value.raw_blocked === true, "raw_blocked must be true");

  if (value.mapped_status === "failed") {
    assertCondition(value.mapped_success_count === 0, "failed mapped status requires zero success");
    assertCondition(value.mapped_failed_count === 4, "failed mapped status requires four failed items");
    assertCondition(value.mapped_safe_outputs?.images?.length === 0, "failed mapped status must have zero images");
    assertCondition(value.mapped_failed_items?.length === 4, "failed mapped status requires four failed items");
  }

  report.mapped_reconciliation_result.push({
    file: "mapped_result_reconciliation.json",
    ok: true,
    detail: `mapped_status=${value.mapped_status}`,
  });
}

function verifyControlledRerunReadiness(value) {
  assertCondition(value.schema_version === "14-5C", "readiness schema_version must be 14-5C");
  assertCondition(value.auto_retry === false, "auto_retry must be false");
  assertCondition(value.requires_manual_confirmation === true, "manual confirmation must be required");
  assertCondition(value.rerun_allowed_now === false || value.rerun_allowed_now === "pending", "rerun_allowed_now must not be true");
  assertCondition(value.requires_provider_call === true, "rerun requires provider call");
  assertCondition(value.requires_new_real_run === true, "rerun requires new real-run");
  assertCondition(value.raw_blocked === true, "raw_blocked must be true");
  report.controlled_rerun_readiness_result.push({
    file: "controlled_rerun_readiness.json",
    ok: true,
    detail: "controlled rerun remains blocked until manual confirmation",
  });
}

function verifyRerunRequirements(value) {
  assertCondition(value.schema_version === "14-5C", "rerun requirements schema_version must be 14-5C");
  assertCondition(value.allowed_rerun_type === "controlled_item_only_rerun", "allowed rerun type mismatch");
  const disallowed = value.disallowed_rerun_types || [];
  for (const type of ["auto_retry", "batch_video_rerun", "ui_direct_provider_rerun", "unbounded_batch_rerun"]) {
    assertCondition(disallowed.includes(type), `${type} must be disallowed`);
  }
  assertCondition(value.raw_blocked === true, "raw_blocked must be true");
  report.rerun_requirements_result.push({
    file: "rerun_requirements.json",
    ok: true,
    detail: "controlled item-only rerun requirements valid",
  });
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
  const doc = readText("docs/phase14_mapped_result_reconciliation.md");
  const ok = doc.includes("not a permanent Hermes batch limit")
    && doc.includes("8, 12, 20+")
    && doc.includes("not a permanent reference asset limit");
  report.limit_wording_check.push({ file: "docs/phase14_mapped_result_reconciliation.md", ok, detail: ok ? "temporary threshold wording present" : "missing temporary threshold wording" });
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
  ok = runNodeCheck("scripts/reconcile_phase14_mapped_results.js") && ok;
  ok = runNodeCheck("scripts/verify_phase14_mapped_result_reconciliation.js") && ok;

  const parsed = {};
  try {
    for (const file of newJsonFiles) {
      parsed[file] = parseJson(file);
      ok = verifySensitiveJson(file, parsed[file]) && ok;
    }
    verifyMappedReconciliation(parsed["hermes_console/data/batch_real_runs/batch_image_demo_001/mapped_result_reconciliation.json"]);
    verifyControlledRerunReadiness(parsed["hermes_console/data/batch_real_runs/batch_image_demo_001/controlled_rerun_readiness.json"]);
    verifyRerunRequirements(parsed["hermes_console/data/batch_real_runs/batch_image_demo_001/rerun_requirements.json"]);
  } catch (error) {
    ok = false;
    report.mapped_reconciliation_result.push({ file: "14-5C checks", ok: false, detail: error.message });
  }

  ok = verifyRawAbsence() && ok;
  ok = verifyEnvLocalGitSafety() && ok;
  ok = verifyLimitWording() && ok;
  ok = verifyBrandScan(checkedFiles) && ok;
  ok = verifySensitivePolicyFiles([
    "docs/phase14_mapped_result_reconciliation.md",
    "scripts/reconcile_phase14_mapped_results.js",
    "scripts/verify_phase14_mapped_result_reconciliation.js",
    "scripts/batchImageSafeOutputMapper.js",
  ]) && ok;

  console.log(JSON.stringify(report, null, 2));
  if (!ok) {
    console.error("final FAIL");
    process.exit(1);
  }
  console.log("final PASS");
}

main();
