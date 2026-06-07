const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const rootDir = path.resolve(__dirname, "..");
const checkedFiles = [
  "docs/phase14_reference_asset_semantics.md",
  "docs/examples/batch_reference_semantics.style_product.json",
  "docs/examples/batch_reference_semantics.left_right_products.json",
  "docs/examples/batch_reference_semantics.scene_product.json",
  "docs/examples/batch_reference_semantics.game_ui_asset.json",
  "docs/examples/batch_reference_semantics.invalid_role.json",
  "docs/examples/batch_reference_semantics.too_many_references.json",
  "scripts/batchPreflightValidator.js",
  "scripts/mockBatchImageExecutor.js",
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

const acceptedExampleFiles = [
  "docs/examples/batch_reference_semantics.style_product.json",
  "docs/examples/batch_reference_semantics.left_right_products.json",
  "docs/examples/batch_reference_semantics.scene_product.json",
  "docs/examples/batch_reference_semantics.game_ui_asset.json",
];

const report = {
  checked_files: checkedFiles,
  json_parse_result: [],
  reference_schema_result: [],
  accepted_reference_result: [],
  rejected_reference_result: [],
  game_ui_asset_result: [],
  custom_role_result: [],
  mock_reference_summary_result: [],
  reference_limit_wording_check: [],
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

function verifyReferenceAsset(asset, file) {
  assertCondition(asset.asset_id, `${file} reference asset missing asset_id`);
  assertCondition(asset.type, `${file} reference asset missing type`);
  assertCondition(asset.standard_role, `${file} reference asset missing standard_role`);
  assertCondition(typeof asset.required === "boolean", `${file} reference asset required must be boolean`);
  assertCondition(Array.isArray(asset.preserve), `${file} preserve must be array`);
  assertCondition(Array.isArray(asset.allow_change), `${file} allow_change must be array`);
}

function verifyReferenceSchema(parsed, file) {
  assertCondition(parsed.schema_version === "14-3B", `${file} schema_version must be 14-3B`);
  const items = parsed.batch_task && parsed.batch_task.items;
  assertCondition(Array.isArray(items) && items.length >= 1, `${file} must include batch_task.items`);
  for (const item of items) {
    assertCondition(item.item_skill_type === "image_generation", `${file} item_skill_type must be image_generation`);
    assertCondition(item.output_count === 1, `${file} output_count must be 1`);
    assertCondition(Boolean(item.aspect_ratio), `${file} aspect_ratio missing`);
    assertCondition(typeof item.reference_intent === "string" && item.reference_intent.length > 0, `${file} reference_intent missing`);
    assertCondition(Array.isArray(item.reference_assets), `${file} reference_assets must be array`);
    item.reference_assets.forEach((asset) => verifyReferenceAsset(asset, file));
  }
  push("reference_schema_result", file, true, "reference schema valid");
}

function verifyPreflightAccepted(validator, parsed, file) {
  const result = validator.validateBatchPreflight(parsed);
  assertCondition(result.ok === true, `${file} must be accepted`);
  assertCondition(result.status === "accepted", `${file} status must be accepted`);
  assertCondition(result.reason_codes.includes("BATCH_PREFLIGHT_ACCEPTED"), `${file} missing accepted reason`);
  push("accepted_reference_result", file, true, "preflight accepted");
}

function verifyRejectedCase(validator, parsed, file, reasonCode) {
  const result = validator.validateBatchPreflight(parsed);
  assertCondition(result.ok === false, `${file} must be rejected`);
  assertCondition(result.status === "rejected", `${file} status must be rejected`);
  assertCondition(result.reason_codes.includes(reasonCode), `${file} missing ${reasonCode}`);
  push("rejected_reference_result", file, true, `rejected with ${reasonCode}`);
}

function verifyCustomRoleWarning(validator, parsed, file) {
  const result = validator.validateBatchPreflight(parsed);
  assertCondition(result.ok === true, `${file} custom_role must not reject`);
  assertCondition(Array.isArray(result.warnings), `${file} warnings must be array`);
  assertCondition(
    result.warnings.some((warning) => warning.code === "BATCH_CUSTOM_REFERENCE_ROLE_WARNING"),
    `${file} must include custom reference role warning`
  );
  push("custom_role_result", file, true, "unknown custom_role accepted with warning");
}

function verifyGameUiAsset(parsed) {
  const file = "docs/examples/batch_reference_semantics.game_ui_asset.json";
  const item = parsed.batch_task.items[0];
  const policy = item.postprocess_policy;
  assertCondition(item.generation_intent === "\u751f\u6210\u6e38\u620f/UI\u7d20\u6750", "game UI generation_intent mismatch");
  assertCondition(policy.transparent_background === true, "transparent_background must be true");
  assertCondition(policy.remove_background === true, "remove_background must be true");
  assertCondition(Boolean(policy.crop_mode), "crop_mode missing");
  assertCondition(policy.crop_rule === "fit_to_element_bounds_with_safe_padding", "crop_rule mismatch");
  assertCondition(policy.preserve_aspect_ratio === true, "preserve_aspect_ratio must be true");
  assertCondition(policy.no_stretch === true, "no_stretch must be true");
  assertCondition(policy.no_subject_cutoff === true, "no_subject_cutoff must be true");
  assertCondition(item.delivery_format === "png_transparent", "delivery_format must be png_transparent");
  assertCondition(item.asset_metadata && item.asset_metadata.asset_category, "asset_metadata.asset_category missing");
  assertCondition(item.naming_policy && item.naming_policy.naming_template, "naming_policy missing");
  assertCondition(item.archive_policy && item.archive_policy.folder, "archive_policy missing");
  push("game_ui_asset_result", file, true, "game UI postprocess and delivery fields valid");
}

function verifyMockReferenceSummary(executor, parsed) {
  const batchTask = parsed.batch_task;
  const result = executor.runMockBatchImageExecution(batchTask, { outcome: "all_success" });
  const summary = result.item_results[0].reference_summary;
  assertCondition(summary, "mock item result missing reference_summary");
  assertCondition(summary.reference_count === batchTask.items[0].reference_assets.length, "reference_count mismatch");
  assertCondition(Array.isArray(summary.standard_roles) && summary.standard_roles.length >= 1, "standard_roles missing");
  assertCondition(summary.custom_roles_count >= 1, "custom_roles_count missing");
  assertCondition(summary.layout_constraints_present === true, "layout_constraints_present must be true");
  assertCondition(summary.postprocess_policy_present === true, "postprocess_policy_present must be true");
  push("mock_reference_summary_result", "scripts/mockBatchImageExecutor.js", true, "reference_summary generated");
}

function verifyReferenceLimitWording() {
  const doc = readText("docs/phase14_reference_asset_semantics.md");
  assertCondition(doc.includes("not a permanent Hermes reference image limit"), "document must state reference limit is not permanent");
  assertCondition(doc.includes("initial_max_reference_assets_per_item=4"), "document must mention initial reference limit");
  assertCondition(!doc.includes("Hermes can only use four reference images"), "document must not state a permanent four reference limit");
  push("reference_limit_wording_check", "docs/phase14_reference_asset_semantics.md", true, "reference limit wording is temporary");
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
  let validator = null;
  let executor = null;

  try {
    validator = require("./batchPreflightValidator");
    executor = require("./mockBatchImageExecutor");
    assertCondition(typeof validator.validateBatchPreflight === "function", "validateBatchPreflight missing");
    assertCondition(typeof executor.runMockBatchImageExecution === "function", "runMockBatchImageExecution missing");
  } catch (error) {
    failed = true;
    push("reference_schema_result", "module", false, error.message);
  }

  for (const file of checkedFiles) {
    try {
      assertCondition(fs.existsSync(filePath(file)), `${file} missing`);
      verifyBrandScan(file);
      if (file.endsWith(".json")) {
        parsed[file] = parseJson(file);
        verifySensitiveObject(file, parsed[file]);
        verifyReferenceSchema(parsed[file], file);
      } else {
        push("sensitive_field_scan_result", file, true, "documentation/script mentions are allowed for rules");
      }
    } catch (error) {
      failed = true;
      push("json_parse_result", file, false, error.message);
    }
  }

  try {
    for (const file of acceptedExampleFiles) {
      verifyPreflightAccepted(validator, parsed[file], file);
    }
    verifyRejectedCase(
      validator,
      parsed["docs/examples/batch_reference_semantics.invalid_role.json"],
      "docs/examples/batch_reference_semantics.invalid_role.json",
      "BATCH_REFERENCE_ROLE_INVALID"
    );
    verifyRejectedCase(
      validator,
      parsed["docs/examples/batch_reference_semantics.too_many_references.json"],
      "docs/examples/batch_reference_semantics.too_many_references.json",
      "BATCH_REFERENCE_COUNT_EXCEEDED"
    );
    verifyCustomRoleWarning(
      validator,
      parsed["docs/examples/batch_reference_semantics.style_product.json"],
      "docs/examples/batch_reference_semantics.style_product.json"
    );
    verifyGameUiAsset(parsed["docs/examples/batch_reference_semantics.game_ui_asset.json"]);
    verifyMockReferenceSummary(executor, parsed["docs/examples/batch_reference_semantics.game_ui_asset.json"]);
    verifyReferenceLimitWording();
    verifyEnvLocalGitSafety();
  } catch (error) {
    failed = true;
    push("accepted_reference_result", "verify_phase14_reference_asset_semantics", false, error.message);
  }

  console.log(JSON.stringify(report, null, 2));
  if (failed) {
    console.error("final FAIL");
    process.exit(1);
  }
  console.log("final PASS");
}

run();
