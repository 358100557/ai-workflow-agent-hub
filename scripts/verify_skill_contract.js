const fs = require("fs");
const path = require("path");

const rootDir = path.resolve(__dirname, "..");

const contractDoc = "docs/skill_contract.md";
const exampleFiles = [
  "docs/examples/skill_request.image_generation.json",
  "docs/examples/skill_preview.image_generation.json",
  "docs/examples/skill_result.image_generation.success.json",
  "docs/examples/skill_result.image_generation.failed.json",
];
const checkedFiles = [contractDoc, ...exampleFiles];

const modeValues = new Set(["dry_run", "real_run"]);
const brandTerms = ["\u5c0f\u7c73", "S" + "U7", "xia" + "omi", "Xia" + "omi"];
const blockedPayloadTerms = [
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
const documentationOnlyTerms = [
  "token",
  "api_key",
  "secret",
  "cli command",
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
  contract_fields: [],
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
  if (!condition) {
    throw new Error(message);
  }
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

function getOutputCount(example) {
  return (
    example.input?.output_count ??
    example.estimated_outputs?.output_count ??
    example.result?.output_count ??
    example.constraints?.max_output_count ??
    null
  );
}

function verifyBaseExample(relativePath, example) {
  assertCondition(typeof example.contract_version === "string" && example.contract_version, "contract_version is required");
  assertCondition(example.skill_type === "image_generation", "skill_type must be image_generation");
  assertCondition(modeValues.has(example.mode), "mode must be dry_run or real_run");
  if (example.mode === "real_run") {
    assertCondition(example.manual_gate?.required === true, "real_run requires manual_gate.required=true");
    assertCondition(example.manual_gate?.confirmed === true, "real_run requires manual_gate.confirmed=true");
  }
  assertCondition(getOutputCount(example) === 1, "output_count must be 1");
  if (example.constraints) {
    assertCondition(example.constraints.allow_batch === false, "constraints.allow_batch must be false");
    assertCondition(example.constraints.allow_video === false, "constraints.allow_video must be false");
  }
  if (example.provider_policy) {
    assertCondition(example.provider_policy.ui_direct_provider === false, "provider_policy.ui_direct_provider must be false");
  }
  pushResult("contract_fields", relativePath, true, "base fields valid");
}

function verifySuccessResult(relativePath, example) {
  assertCondition(example.ok === true, "success result ok must be true");
  assertCondition(example.status === "success", "success result status must be success");
  assertCondition(Array.isArray(example.items) && example.items.length === 1, "success result items length must be 1");
  assertCondition(
    Array.isArray(example.safe_outputs?.images) && example.safe_outputs.images.length === 1,
    "success result safe_outputs.images length must be 1"
  );
  assertCondition(example.raw_blocked === true, "success result raw_blocked must be true");
  pushResult("contract_fields", relativePath, true, "success result valid");
}

function verifyFailedResult(relativePath, example) {
  assertCondition(example.ok === false, "failed result ok must be false");
  assertCondition(example.status === "failed", "failed result status must be failed");
  assertCondition(example.failure_review && typeof example.failure_review === "object", "failed result failure_review is required");
  assertCondition(Array.isArray(example.errors) && example.errors.length >= 1, "failed result needs at least one error");
  assertCondition(example.raw_blocked === true, "failed result raw_blocked must be true");
  pushResult("contract_fields", relativePath, true, "failed result valid");
}

function verifyExampleSafety(relativePath, text) {
  const hits = blockedPayloadTerms.filter((term) => text.includes(term));
  assertCondition(hits.length === 0, `example JSON contains blocked sensitive field names: ${hits.join(", ")}`);
  const concreteHits = concreteProviderNames.filter((term) => text.includes(term));
  assertCondition(concreteHits.length === 0, `example JSON contains concrete provider service names: ${concreteHits.join(", ")}`);
  pushResult("safety_scan", relativePath, true, "no payload leak terms");
}

function verifyBrandScan(relativePath, text) {
  const hits = brandTerms.filter((term) => text.includes(term));
  assertCondition(hits.length === 0, `blocked brand terms found: ${hits.join(", ")}`);
  pushResult("brand_scan", relativePath, true, "no blocked brand terms");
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

function run() {
  let failed = false;
  const examples = {};

  for (const relativePath of checkedFiles) {
    const text = readText(relativePath);
    try {
      verifyBrandScan(relativePath, text);
      if (relativePath.endsWith(".json")) {
        const parsed = parseJson(relativePath);
        examples[relativePath] = parsed.value;
        verifyExampleSafety(relativePath, parsed.text);
      } else {
        verifyDocumentationSafety(relativePath, text);
      }
    } catch (error) {
      failed = true;
      const group = relativePath.endsWith(".json") ? "safety_scan" : "brand_scan";
      pushResult(group, relativePath, false, error.message);
    }
  }

  for (const [relativePath, example] of Object.entries(examples)) {
    try {
      verifyBaseExample(relativePath, example);
      if (relativePath.includes(".success.")) verifySuccessResult(relativePath, example);
      if (relativePath.includes(".failed.")) verifyFailedResult(relativePath, example);
    } catch (error) {
      failed = true;
      pushResult("contract_fields", relativePath, false, error.message);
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
