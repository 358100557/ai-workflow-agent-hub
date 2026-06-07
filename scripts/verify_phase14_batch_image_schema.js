const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const rootDir = path.resolve(__dirname, "..");
const checkedFiles = [
  "docs/phase14_batch_image_schema.md",
  "docs/examples/batch_image_task.preview.json",
  "docs/examples/batch_image_items.preview.json",
  "docs/examples/batch_image_preview_result.json",
];

const jsonFiles = checkedFiles.filter((file) => file.endsWith(".json"));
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

const report = {
  checked_files: checkedFiles,
  json_parse_result: [],
  batch_task_schema_result: [],
  batch_items_result: [],
  preview_result_check: [],
  brand_scan_result: [],
  sensitive_field_scan_result: [],
  batch_video_block_result: [],
  env_local_git_safety_check: [],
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
  const value = JSON.parse(readText(relativePath));
  push("json_parse_result", relativePath, true, "valid JSON");
  return value;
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

function verifySensitiveObject(relativePath, value) {
  const text = JSON.stringify(value);
  const providerHits = concreteProviderNames.filter((term) => text.includes(term));
  const keyHits = collectPairs(value)
    .filter((pair) => blockedJsonKeys.includes(String(pair.key).toLowerCase()))
    .map((pair) => pair.path);
  assertCondition(providerHits.length === 0, `concrete external provider names found: ${providerHits.join(", ")}`);
  assertCondition(keyHits.length === 0, `blocked sensitive JSON keys found: ${keyHits.join(", ")}`);
  push("sensitive_field_scan_result", relativePath, true, "no real sensitive values");
}

function verifySchemaVersion(relativePath, value) {
  assertCondition(value.schema_version === "14-1A", `${relativePath} schema_version must be 14-1A`);
}

function verifyItem(item, index, relativePath) {
  assertCondition(item.item_id, `${relativePath} item ${index} item_id missing`);
  assertCondition(item.item_index === index, `${relativePath} item ${index} index mismatch`);
  assertCondition(item.item_skill_type === "image_generation", `${relativePath} item ${index} item_skill_type must be image_generation`);
  assertCondition(item.item_status === "preview", `${relativePath} item ${index} item_status must be preview`);
  assertCondition(typeof item.prompt === "string" && item.prompt.length > 0, `${relativePath} item ${index} prompt missing`);
  assertCondition(Boolean(item.aspect_ratio), `${relativePath} item ${index} aspect_ratio missing`);
  assertCondition(item.output_count === 1, `${relativePath} item ${index} output_count must be 1`);
}

function verifyTask(task) {
  const file = "docs/examples/batch_image_task.preview.json";
  verifySchemaVersion(file, task);
  assertCondition(task.task_type === "batch_image_generation", "task_type must be batch_image_generation");
  assertCondition(task.mode === "preview", "mode must be preview");
  assertCondition(task.manual_gate && task.manual_gate.required === true, "manual_gate.required must be true");
  assertCondition(task.manual_gate && task.manual_gate.confirmed === false, "manual_gate.confirmed must be false");
  assertCondition(task.batch_status === "waiting_manual_gate", "batch_status must be waiting_manual_gate");
  assertCondition(Array.isArray(task.items) && task.items.length === 4, "items length must be 4");
  assertCondition(!Object.prototype.hasOwnProperty.call(task.batch_constraints, "max_batch_items"), "max_batch_items is ambiguous; use initial_max_batch_items");
  assertCondition(task.batch_constraints.initial_max_batch_items === 4, "initial_max_batch_items must be 4");
  assertCondition(task.batch_constraints.limit_scope === "phase14_mvp_preview_mock_first_controlled_real_run", "limit_scope must mark the MVP scope");
  for (const key of ["allow_batch_video", "allow_auto_retry", "allow_multi_provider", "ui_direct_provider", "expose_raw_result"]) {
    assertCondition(task.batch_constraints[key] === false, `${key} must be false`);
  }
  task.items.forEach((item, index) => verifyItem(item, index, file));
  push("batch_task_schema_result", file, true, "batch task schema valid");
}

function verifyItems(itemsDoc) {
  const file = "docs/examples/batch_image_items.preview.json";
  verifySchemaVersion(file, itemsDoc);
  assertCondition(itemsDoc.batch_id === "batch_image_demo_001", "batch_id mismatch");
  assertCondition(Array.isArray(itemsDoc.items) && itemsDoc.items.length === 4, "items length must be 4");
  itemsDoc.items.forEach((item, index) => verifyItem(item, index, file));
  push("batch_items_result", file, true, "batch item schema valid");
}

function verifyPreview(preview) {
  const file = "docs/examples/batch_image_preview_result.json";
  verifySchemaVersion(file, preview);
  assertCondition(preview.ok === true, "preview ok must be true");
  assertCondition(preview.status === "waiting_manual_gate", "preview status must be waiting_manual_gate");
  assertCondition(preview.preview_status === "ready", "preview_status must be ready");
  assertCondition(preview.manual_gate_required === true, "manual_gate_required must be true");
  assertCondition(preview.manual_gate_confirmed === false, "manual_gate_confirmed must be false");
  assertCondition(preview.total_items === 4, "total_items must be 4");
  assertCondition(preview.initial_max_batch_items === 4, "initial_max_batch_items must be 4");
  assertCondition(preview.limit_scope === "phase14_mvp_preview_mock_first_controlled_real_run", "limit_scope must mark the MVP scope");
  assertCondition(preview.estimated_outputs && preview.estimated_outputs.image_count === 4, "estimated image_count must be 4");
  assertCondition(preview.raw_blocked === true, "raw_blocked must be true");
  const requiredSteps = [
    "validate batch request",
    "build batch items",
    "require manual gate",
    "prepare batch preflight",
    "wait for controlled batch execution",
  ];
  for (const step of requiredSteps) {
    assertCondition(preview.planned_steps.includes(step), `planned step missing: ${step}`);
  }
  push("preview_result_check", file, true, "batch preview result valid");
}

function verifyBatchVideoBlocked(task, preview) {
  assertCondition(task.batch_constraints.allow_batch_video === false, "batch video must remain blocked");
  assertCondition(!JSON.stringify(preview).includes("batch_video_real_run_allowed"), "batch video real-run allowed marker is forbidden");
  push("batch_video_block_result", "docs/examples/batch_image_task.preview.json", true, "batch video real-run remains blocked");
}

function verifyEnvLocalGitSafety() {
  const status = execFileSync("git", ["status", "--short", ".env.local"], { cwd: rootDir, encoding: "utf8" }).trim();
  const tracked = execFileSync("git", ["ls-files", ".env.local"], { cwd: rootDir, encoding: "utf8" }).trim();
  assertCondition(status === "", ".env.local must not appear in git status");
  assertCondition(tracked === "", ".env.local must not be tracked");
  push("env_local_git_safety_check", ".env.local", true, "not staged or tracked");
}

function run() {
  let failed = false;
  const parsed = {};

  for (const file of checkedFiles) {
    try {
      assertCondition(fs.existsSync(filePath(file)), `${file} missing`);
      verifyBrandScan(file);
      if (file.endsWith(".json")) {
        parsed[file] = parseJson(file);
        verifySensitiveObject(file, parsed[file]);
      } else {
        push("sensitive_field_scan_result", file, true, "documentation/script mentions are allowed for rules");
      }
    } catch (error) {
      failed = true;
      push("json_parse_result", file, false, error.message);
    }
  }

  try {
    verifyTask(parsed["docs/examples/batch_image_task.preview.json"]);
    verifyItems(parsed["docs/examples/batch_image_items.preview.json"]);
    verifyPreview(parsed["docs/examples/batch_image_preview_result.json"]);
    verifyBatchVideoBlocked(
      parsed["docs/examples/batch_image_task.preview.json"],
      parsed["docs/examples/batch_image_preview_result.json"]
    );
    verifyEnvLocalGitSafety();
  } catch (error) {
    failed = true;
    push("batch_task_schema_result", "verify_phase14_batch_image_schema", false, error.message);
  }

  console.log(JSON.stringify(report, null, 2));
  if (failed) {
    console.error("final FAIL");
    process.exit(1);
  }
  console.log("final PASS");
}

run();
