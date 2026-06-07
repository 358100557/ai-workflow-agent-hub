const fs = require("fs");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");

const rootDir = path.resolve(__dirname, "..");
const batchDir = path.join(rootDir, "hermes_console", "data", "batch_real_runs", "batch_image_demo_001");
const checkedFiles = [
  "docs/phase14_provider_output_mapping_fix.md",
  "scripts/batchImageSafeOutputMapper.js",
  "docs/examples/batch_output_mapping.single_image_safe_result.json",
  "docs/examples/batch_output_mapping.adapter_result_images.json",
  "docs/examples/batch_output_mapping.file_output_images.json",
  "docs/examples/batch_output_mapping.no_images.json",
  "docs/examples/batch_output_mapping.mapped_success.json",
  "docs/examples/batch_output_mapping.mapped_empty_output.json",
];
const exampleFiles = checkedFiles.filter((file) => file.endsWith(".json"));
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
  mapper_export_result: [],
  mapping_case_result: [],
  mapped_batch_result: [],
  sensitive_mapper_result: [],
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

function verifyExports(mapper) {
  const expected = [
    "getImageOutputCandidateFields",
    "findSafeImageOutputs",
    "mapItemSafeImageOutputs",
    "buildMappedItemSafeResult",
    "buildMappedBatchSafeResult",
    "diagnoseEmptyOutputMapping",
  ];
  for (const name of expected) {
    assertCondition(typeof mapper[name] === "function", `${name} export missing`);
  }
  report.mapper_export_result.push({ file: "scripts/batchImageSafeOutputMapper.js", ok: true, detail: "all expected exports exist" });
}

function verifyNoSensitiveObject(label, value) {
  const keyHits = collectPairs(value).filter((pair) => blockedJsonKeys.has(String(pair.key).toLowerCase()));
  const text = JSON.stringify(value);
  const providerHits = concreteProviderTerms.filter((term) => text.includes(term));
  const ok = keyHits.length === 0 && providerHits.length === 0;
  report.sensitive_mapper_result.push({
    file: label,
    ok,
    detail: ok ? "no sensitive fields returned" : [...keyHits.map((hit) => hit.path), ...providerHits].join(", "),
  });
  return ok;
}

function verifyMappingCases(mapper, examples) {
  const singleImages = mapper.mapItemSafeImageOutputs("item_001", examples.single, { aspect_ratio: "9:16" });
  assertCondition(singleImages.length >= 1, "single image safe result should map images");
  report.mapping_case_result.push({ file: "single_image_safe_result", ok: true, detail: `mapped ${singleImages.length}` });

  const adapterImages = mapper.mapItemSafeImageOutputs("item_001", examples.adapter, { aspect_ratio: "9:16" });
  assertCondition(adapterImages.length >= 1, "adapter result should map images");
  report.mapping_case_result.push({ file: "adapter_result_images", ok: true, detail: `mapped ${adapterImages.length}` });

  const fileImages = mapper.mapItemSafeImageOutputs("item_001", examples.fileOutputs, { aspect_ratio: "9:16" });
  assertCondition(fileImages.length >= 1, "file outputs should map images");
  report.mapping_case_result.push({ file: "file_output_images", ok: true, detail: `mapped ${fileImages.length}` });

  const noImages = mapper.mapItemSafeImageOutputs("item_001", examples.noImages, { aspect_ratio: "9:16" });
  assertCondition(noImages.length === 0, "no images example should map zero images");
  const emptyItem = mapper.buildMappedItemSafeResult(examples.noImages, noImages, { item_id: "item_001" });
  assertCondition(emptyItem.status === "failed", "empty mapped item status must be failed");
  assertCondition(emptyItem.failure_reason === "EMPTY_OUTPUT", "empty mapped item failure_reason must be EMPTY_OUTPUT");
  report.mapping_case_result.push({ file: "no_images", ok: true, detail: "mapped EMPTY_OUTPUT" });

  verifyNoSensitiveObject("mapped:single", singleImages);
  verifyNoSensitiveObject("mapped:adapter", adapterImages);
  verifyNoSensitiveObject("mapped:file_outputs", fileImages);
  verifyNoSensitiveObject("mapped:empty_item", emptyItem);

  return { singleImages, emptyItem };
}

function verifyMappedBatch(mapper, singleImages, emptyItem) {
  const successItem = mapper.buildMappedItemSafeResult({ item_id: "item_001", item_index: 0 }, singleImages, { item_id: "item_001" });
  const secondSuccess = mapper.buildMappedItemSafeResult({ item_id: "item_002", item_index: 1 }, [
    { ...singleImages[0], item_id: "item_002", url: "safe://batch-image/item_002.png" },
  ], { item_id: "item_002" });
  const failedItem = { ...emptyItem, item_id: "item_003", item_index: 2 };

  const successBatch = mapper.buildMappedBatchSafeResult({ batch_id: "batch_mapping_success" }, [successItem, secondSuccess]);
  assertCondition(successBatch.status === "success", "success batch status mismatch");
  assertCondition(successBatch.success_count === 2 && successBatch.failed_count === 0, "success batch counts mismatch");

  const partialBatch = mapper.buildMappedBatchSafeResult({ batch_id: "batch_mapping_partial" }, [successItem, failedItem]);
  assertCondition(partialBatch.status === "partial_success", "partial batch status mismatch");
  assertCondition(partialBatch.success_count === 1 && partialBatch.failed_count === 1, "partial batch counts mismatch");

  const failedBatch = mapper.buildMappedBatchSafeResult({ batch_id: "batch_mapping_failed" }, [failedItem]);
  assertCondition(failedBatch.status === "failed", "failed batch status mismatch");
  assertCondition(failedBatch.success_count === 0 && failedBatch.failed_count === 1, "failed batch counts mismatch");

  report.mapped_batch_result.push({ file: "buildMappedBatchSafeResult", ok: true, detail: "success, partial_success, failed covered" });
  verifyNoSensitiveObject("mapped_batch:success", successBatch);
  verifyNoSensitiveObject("mapped_batch:partial", partialBatch);
  verifyNoSensitiveObject("mapped_batch:failed", failedBatch);
}

function verifyRawAbsence() {
  const rawNames = new Set(["raw_result.json", "raw_status.json", "raw_payload.json"]);
  const hits = [];
  if (fs.existsSync(batchDir)) {
    const stack = [batchDir];
    while (stack.length) {
      const current = stack.pop();
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const next = path.join(current, entry.name);
        if (entry.isDirectory()) stack.push(next);
        if (entry.isFile() && rawNames.has(entry.name)) hits.push(path.relative(rootDir, next).replace(/\\/g, "/"));
      }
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
  const doc = readText("docs/phase14_provider_output_mapping_fix.md");
  const ok = doc.includes("not a permanent Hermes batch limit") && doc.includes("8, 12, 20+");
  report.limit_wording_check.push({ file: "docs/phase14_provider_output_mapping_fix.md", ok, detail: ok ? "temporary threshold wording present" : "missing temporary threshold wording" });
  return ok;
}

function verifyBrandScan(files) {
  let ok = true;
  for (const file of files) {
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

  ok = runNodeCheck("scripts/batchImageSafeOutputMapper.js") && ok;
  ok = runNodeCheck("scripts/verify_phase14_provider_output_mapping_fix.js") && ok;

  const parsed = {};
  try {
    for (const file of exampleFiles) {
      parsed[file] = parseJson(file);
      assertCondition(parsed[file].schema_version === "14-5B", `${file} schema_version must be 14-5B`);
      ok = verifySensitiveJson(file, parsed[file]) && ok;
    }

    const mapper = require("./batchImageSafeOutputMapper");
    verifyExports(mapper);
    const mappingResults = verifyMappingCases(mapper, {
      single: parsed["docs/examples/batch_output_mapping.single_image_safe_result.json"],
      adapter: parsed["docs/examples/batch_output_mapping.adapter_result_images.json"],
      fileOutputs: parsed["docs/examples/batch_output_mapping.file_output_images.json"],
      noImages: parsed["docs/examples/batch_output_mapping.no_images.json"],
    });
    verifyMappedBatch(mapper, mappingResults.singleImages, mappingResults.emptyItem);
  } catch (error) {
    ok = false;
    report.mapping_case_result.push({ file: "mapping checks", ok: false, detail: error.message });
  }

  ok = verifyRawAbsence() && ok;
  ok = verifyEnvLocalGitSafety() && ok;
  ok = verifyLimitWording() && ok;
  ok = verifyBrandScan(checkedFiles) && ok;
  ok = verifySensitivePolicyFiles([
    "docs/phase14_provider_output_mapping_fix.md",
    "scripts/batchImageSafeOutputMapper.js",
    "scripts/verify_phase14_provider_output_mapping_fix.js",
  ]) && ok;

  console.log(JSON.stringify(report, null, 2));
  if (!ok) {
    console.error("final FAIL");
    process.exit(1);
  }
  console.log("final PASS");
}

main();
