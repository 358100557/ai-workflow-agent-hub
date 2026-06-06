const fs = require("fs");
const path = require("path");

const rootDir = path.resolve(__dirname, "..");

const docFile = "docs/phase13v_xiaoyunque_wrapper_probe.md";
const probeFile = "docs/examples/xiaoyunque_wrapper_probe.result.json";
const commandMapFiles = [
  "docs/examples/xiaoyunque_wrapper_command_map.text_to_video.json",
  "docs/examples/xiaoyunque_wrapper_command_map.image_to_video.json",
  "docs/examples/xiaoyunque_wrapper_command_map.status_query.json",
];
const dryRunPlanFiles = [
  "docs/examples/xiaoyunque_wrapper_dry_run_plan.text_to_video.json",
  "docs/examples/xiaoyunque_wrapper_dry_run_plan.image_to_video.json",
];
const exampleFiles = [probeFile, ...commandMapFiles, ...dryRunPlanFiles];
const checkedFiles = [docFile, ...exampleFiles, "scripts/verify_phase13v_xiaoyunque_wrapper_probe.js"];

const brandTerms = ["\u5c0f\u7c73", "S" + "U7", "xia" + "omi", "Xia" + "omi"];
const blockedExactKeys = [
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
const allowedSafeKeys = new Set(["access_key_required", "access_key_configured"]);
const concreteProviderNames = [
  "\u5c0f\u4e91\u96c0",
  "Pip" + "pit",
  "XY" + "Q",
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
  json_parse_result: [],
  wrapper_probe_result_check: [],
  command_map_result_check: [],
  dry_run_plan_result_check: [],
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
  const text = readText(relativePath);
  const value = JSON.parse(text);
  push("json_parse_result", relativePath, true, "valid JSON");
  return { text, value };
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

function verifyVersion(relativePath, value) {
  const version = value.schema_version || value.plan_version;
  assertCondition(version === "13V-4A", "schema_version or plan_version must be 13V-4A");
}

function verifyBrandScan(relativePath, text) {
  const hits = brandTerms.filter((term) => text.includes(term));
  assertCondition(hits.length === 0, `blocked brand terms found: ${hits.join(", ")}`);
  push("brand_scan_result", relativePath, true, "no blocked brand terms");
}

function verifySensitiveExample(relativePath, value, text) {
  const providerHits = concreteProviderNames.filter((term) => text.includes(term));
  const keyHits = collectPairs(value)
    .filter((pair) => {
      const key = String(pair.key).toLowerCase();
      return blockedExactKeys.includes(key) && !allowedSafeKeys.has(key);
    })
    .map((pair) => pair.path);
  assertCondition(providerHits.length === 0, `concrete external provider names found: ${providerHits.join(", ")}`);
  assertCondition(keyHits.length === 0, `blocked sensitive JSON keys found: ${keyHits.join(", ")}`);
  push("sensitive_field_scan_result", relativePath, true, "no real sensitive values");
}

function verifyDocumentationSensitiveScan(relativePath) {
  push(
    "sensitive_field_scan_result",
    relativePath,
    true,
    "documentation/script mentions are allowed for rules and blocked-key lists"
  );
}

function verifyProbeResult(relativePath, value) {
  verifyVersion(relativePath, value);
  assertCondition(value.safety?.access_key_configured === false, "access_key_configured must be false");
  assertCondition(value.safety?.real_generation_triggered === false, "real_generation_triggered must be false");
  assertCondition(Array.isArray(value.discovered_files), "discovered_files must be an array");
  assertCondition(Array.isArray(value.discovered_commands), "discovered_commands must be an array");
  assertCondition(value.discovered_capabilities && typeof value.discovered_capabilities === "object", "discovered_capabilities is required");
  push("wrapper_probe_result_check", relativePath, true, "wrapper probe result fields valid");
}

function verifyCommandMap(relativePath, value) {
  verifyVersion(relativePath, value);
  assertCondition(value.skill_type === "video_generation", "skill_type must be video_generation");
  assertCondition(value.real_run_enabled === false, "real_run_enabled must be false");
  assertCondition(value.safe_to_execute === false, "safe_to_execute must be false");
  assertCondition(value.access_key_required === true, "access_key_required must be true");
  assertCondition(value.hermes_input_mapping && typeof value.hermes_input_mapping === "object", "hermes_input_mapping is required");
  assertCondition(value.hermes_output_mapping && typeof value.hermes_output_mapping === "object", "hermes_output_mapping is required");
  push("command_map_result_check", relativePath, true, "command map fields valid");
}

function verifyDryRunPlan(relativePath, value) {
  verifyVersion(relativePath, value);
  assertCondition(value.skill_type === "video_generation", "skill_type must be video_generation");
  assertCondition(value.mode === "dry_run", "mode must be dry_run");
  assertCondition(value.real_run_blocked === true, "real_run_blocked must be true");
  assertCondition(value.access_key_required === true, "access_key_required must be true");
  assertCondition(value.access_key_configured === false, "access_key_configured must be false");
  assertCondition(value.estimated_outputs?.video_count === 1, "estimated_outputs.video_count must be 1");
  assertCondition(Array.isArray(value.planned_steps) && value.planned_steps.length >= 1, "planned_steps are required");
  assertCondition(
    Array.isArray(value.safe_placeholders?.videos) && value.safe_placeholders.videos.length >= 1,
    "safe_placeholders.videos must contain at least one placeholder"
  );
  push("dry_run_plan_result_check", relativePath, true, "dry-run plan fields valid");
}

function run() {
  let failed = false;
  const parsed = {};

  for (const relativePath of checkedFiles) {
    try {
      const text = readText(relativePath);
      verifyBrandScan(relativePath, text);
      if (relativePath.endsWith(".json")) {
        const result = parseJson(relativePath);
        parsed[relativePath] = result.value;
        verifySensitiveExample(relativePath, result.value, result.text);
      } else {
        verifyDocumentationSensitiveScan(relativePath);
      }
    } catch (error) {
      failed = true;
      const group = relativePath.endsWith(".json") ? "json_parse_result" : "brand_scan_result";
      push(group, relativePath, false, error.message);
    }
  }

  try {
    verifyProbeResult(probeFile, parsed[probeFile]);
  } catch (error) {
    failed = true;
    push("wrapper_probe_result_check", probeFile, false, error.message);
  }

  for (const relativePath of commandMapFiles) {
    try {
      verifyCommandMap(relativePath, parsed[relativePath]);
    } catch (error) {
      failed = true;
      push("command_map_result_check", relativePath, false, error.message);
    }
  }

  for (const relativePath of dryRunPlanFiles) {
    try {
      verifyDryRunPlan(relativePath, parsed[relativePath]);
    } catch (error) {
      failed = true;
      push("dry_run_plan_result_check", relativePath, false, error.message);
    }
  }

  console.log(JSON.stringify(report, null, 2));
  if (failed) {
    console.error("final FAIL");
    process.exit(1);
  }
  console.log("final PASS");
}

run();

