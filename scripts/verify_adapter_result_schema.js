const fs = require("fs");
const path = require("path");

const rootDir = path.resolve(__dirname, "..");

const schemaDoc = "docs/adapter_result_schema.md";
const exampleFiles = [
  "docs/examples/adapter_result.image_generation.success.json",
  "docs/examples/adapter_result.image_generation.failed.json",
  "docs/examples/safe_adapter_result.image_generation.success.json",
  "docs/examples/safe_adapter_result.image_generation.failed.json",
];
const checkedFiles = [schemaDoc, ...exampleFiles];

const modeValues = new Set(["dry_run", "real_run"]);
const statusValues = new Set(["success", "failed", "rejected"]);
const brandTerms = ["\u5c0f\u7c73", "S" + "U7", "xia" + "omi", "Xia" + "omi"];
const blockedPayloadTerms = [
  "provider",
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
const blockedRawFieldsKey = "blocked_raw_fields";
const documentationOnlyTerms = [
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
  "Open" + "AI",
  "API" + "Mart",
  "Running" + "Hub",
  "Run" + "way",
  "V" + "eo",
  "K" + "ling",
  "Ban" + "ana",
  "Ji" + "meng",
  "\u5373\u68a6",
  "GPT" + " Image",
];

const report = {
  checked_files: checkedFiles,
  json_parse: [],
  adapter_result_fields: [],
  safe_adapter_result_fields: [],
  safety_scan: [],
  brand_scan: [],
};

function filePath(relativePath) {
  return path.join(rootDir, relativePath);
}

function pushResult(group, file, ok, detail) {
  report[group].push({ file, ok, detail });
}

function assertCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function readText(relativePath) {
  return fs.readFileSync(filePath(relativePath), "utf8");
}

function parseJson(relativePath) {
  const text = readText(relativePath);
  try {
    const value = JSON.parse(text);
    pushResult("json_parse", relativePath, true, "valid JSON");
    return { value, text };
  } catch (error) {
    pushResult("json_parse", relativePath, false, error.message);
    throw error;
  }
}

function verifyBrandScan(relativePath, text) {
  const hits = brandTerms.filter((term) => text.includes(term));
  assertCondition(hits.length === 0, `blocked brand terms found: ${hits.join(", ")}`);
  pushResult("brand_scan", relativePath, true, "no blocked brand terms");
}

function collectObjectKeyPaths(value, prefix = "") {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => collectObjectKeyPaths(item, `${prefix}[${index}]`));
  }
  const paths = [];
  for (const [key, child] of Object.entries(value)) {
    const next = prefix ? `${prefix}.${key}` : key;
    paths.push(next);
    paths.push(...collectObjectKeyPaths(child, next));
  }
  return paths;
}

function assertNoBlockedKeysOutsideRawFields(relativePath, value) {
  const paths = collectObjectKeyPaths(value);
  const illegal = [];
  for (const keyPath of paths) {
    const last = keyPath.split(".").pop().replace(/\[.*\]/g, "");
    if (!blockedPayloadTerms.includes(last)) continue;
    if (keyPath.startsWith(`${blockedRawFieldsKey}[`)) continue;
    illegal.push(keyPath);
  }
  assertCondition(illegal.length === 0, `blocked sensitive keys outside blocked_raw_fields: ${illegal.join(", ")}`);
  const serialized = JSON.stringify(value);
  const concreteHits = concreteProviderNames.filter((term) => serialized.includes(term));
  assertCondition(concreteHits.length === 0, `example JSON contains concrete provider service names: ${concreteHits.join(", ")}`);
  pushResult("safety_scan", relativePath, true, "no blocked payload keys outside blocked_raw_fields");
}

function verifyDocumentationSafety(relativePath, text) {
  const documentationHits = documentationOnlyTerms.filter((term) => text.includes(term));
  const concreteHits = concreteProviderNames.filter((term) => text.includes(term));
  assertCondition(concreteHits.length === 0, `documentation contains concrete provider service names: ${concreteHits.join(", ")}`);
  pushResult(
    "safety_scan",
    relativePath,
    true,
    documentationHits.length
      ? `blocked-key documentation mention: ${documentationHits.join(", ")}`
      : "no blocked-key documentation mentions"
  );
}

function verifyCommonResult(relativePath, value, expectMode) {
  assertCondition(typeof value.schema_version === "string" && value.schema_version, "schema_version is required");
  assertCondition(value.skill_type === "image_generation", "skill_type must be image_generation");
  if (expectMode) assertCondition(modeValues.has(value.mode), "mode must be dry_run or real_run");
  assertCondition(statusValues.has(value.status), "status must be success, failed, or rejected");
  assertCondition(Array.isArray(value.items), "items must be an array");
  assertCondition(value.safe_outputs && Array.isArray(value.safe_outputs.images), "safe_outputs.images must be an array");
  assertCondition(value.raw_blocked === true, "raw_blocked must be true");
}

function verifyAdapterResult(relativePath, value) {
  verifyCommonResult(relativePath, value, true);
  assertCondition(typeof value.adapter_id === "string" && value.adapter_id.trim(), "adapter_id is required");
  assertCondition(Array.isArray(value.blocked_raw_fields), "blocked_raw_fields must be an array");
  for (const fieldName of value.blocked_raw_fields) {
    assertCondition(blockedPayloadTerms.includes(fieldName), `blocked_raw_fields contains unsupported field name: ${fieldName}`);
  }
  if (relativePath.includes(".success.")) {
    assertCondition(value.ok === true, "success adapter result ok must be true");
    assertCondition(value.status === "success", "success adapter result status must be success");
    assertCondition(value.items.length === 1, "success adapter result items length must be 1");
    assertCondition(value.safe_outputs.images.length === 1, "success adapter result safe_outputs.images length must be 1");
  } else {
    assertCondition(value.ok === false, "failed adapter result ok must be false");
    assertCondition(value.status === "failed", "failed adapter result status must be failed");
    assertCondition(value.items.length === 0, "failed adapter result items length must be 0");
    assertCondition(value.safe_outputs.images.length === 0, "failed adapter result safe_outputs.images length must be 0");
    assertCondition(Array.isArray(value.errors) && value.errors.length >= 1, "failed adapter result needs errors");
    assertCondition(value.failure_review && typeof value.failure_review === "object", "failed adapter result needs failure_review");
  }
  pushResult("adapter_result_fields", relativePath, true, "adapter result fields valid");
}

function verifySafeAdapterResult(relativePath, value) {
  verifyCommonResult(relativePath, value, false);
  assertCondition(value.adapter_id === undefined || value.adapter_id === "local_image_adapter", "safe adapter result adapter_id must be absent or neutral");
  assertCondition(value.blocked_raw_fields === undefined, "safe adapter result must not include blocked_raw_fields");
  assertCondition(value.metadata === undefined, "safe adapter result must not include metadata");
  if (relativePath.includes(".success.")) {
    assertCondition(value.ok === true, "success safe adapter result ok must be true");
    assertCondition(value.status === "success", "success safe adapter result status must be success");
    assertCondition(value.items.length === 1, "success safe adapter result items length must be 1");
    assertCondition(value.safe_outputs.images.length === 1, "success safe adapter result safe_outputs.images length must be 1");
  } else {
    assertCondition(value.ok === false, "failed safe adapter result ok must be false");
    assertCondition(value.status === "failed", "failed safe adapter result status must be failed");
    assertCondition(value.items.length === 0, "failed safe adapter result items length must be 0");
    assertCondition(value.safe_outputs.images.length === 0, "failed safe adapter result safe_outputs.images length must be 0");
    assertCondition(Array.isArray(value.errors) && value.errors.length >= 1, "failed safe adapter result needs errors");
    assertCondition(value.failure_review && typeof value.failure_review === "object", "failed safe adapter result needs failure_review");
  }
  pushResult("safe_adapter_result_fields", relativePath, true, "safe adapter result fields valid");
}

function run() {
  let failed = false;
  const examples = {};

  for (const relativePath of checkedFiles) {
    try {
      const text = readText(relativePath);
      verifyBrandScan(relativePath, text);
      if (relativePath.endsWith(".json")) {
        const parsed = parseJson(relativePath);
        examples[relativePath] = parsed.value;
        assertNoBlockedKeysOutsideRawFields(relativePath, parsed.value);
      } else {
        verifyDocumentationSafety(relativePath, text);
      }
    } catch (error) {
      failed = true;
      pushResult(relativePath.endsWith(".json") ? "safety_scan" : "brand_scan", relativePath, false, error.message);
    }
  }

  for (const [relativePath, value] of Object.entries(examples)) {
    try {
      if (relativePath.includes("safe_adapter_result")) {
        verifySafeAdapterResult(relativePath, value);
      } else {
        verifyAdapterResult(relativePath, value);
      }
    } catch (error) {
      failed = true;
      pushResult(
        relativePath.includes("safe_adapter_result") ? "safe_adapter_result_fields" : "adapter_result_fields",
        relativePath,
        false,
        error.message
      );
    }
  }

  console.log(JSON.stringify(report, null, 2));
  if (failed) {
    console.error("FAIL");
    process.exit(1);
  }
  console.log("PASS");
}

run();
