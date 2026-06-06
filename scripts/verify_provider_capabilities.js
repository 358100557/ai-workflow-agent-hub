const fs = require("fs");
const path = require("path");

const rootDir = path.resolve(__dirname, "..");
const registryPath = path.join(rootDir, "hermes_console", "data", "provider_capabilities.json");

const requiredProviderFields = [
  "provider_id",
  "display_name",
  "enabled",
  "capabilities",
  "limits",
  "safety",
];

const requiredCapabilities = [
  "image_generation",
  "video_generation",
  "reference_image",
  "multi_prompt",
  "batch",
  "aspect_ratio",
  "output_count",
  "real_run",
  "dry_run",
];

const brandTerms = ["\u5c0f\u7c73", "S" + "U7", "xia" + "omi", "Xia" + "omi"];
const blockedRegistryTerms = [
  "token",
  "api_key",
  "secret",
  "stdout",
  "stderr",
  "internal_path",
  "raw_payload",
  "request_body",
  "headers",
];

function assertCondition(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function readRegistryText() {
  return fs.readFileSync(registryPath, "utf8");
}

function parseRegistry(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`provider_capabilities.json is not valid JSON: ${error.message}`);
  }
}

function findTermHits(text, terms) {
  return terms.filter((term) => text.includes(term));
}

function verifyRegistry(registry, text) {
  assertCondition(registry && typeof registry === "object" && !Array.isArray(registry), "registry root must be an object");
  assertCondition(typeof registry.version === "string" && registry.version.trim(), "version is required");
  assertCondition(
    typeof registry.default_provider_id === "string" && registry.default_provider_id.trim(),
    "default_provider_id is required"
  );
  assertCondition(Array.isArray(registry.providers), "providers must be an array");
  assertCondition(registry.providers.length >= 1, "providers must include at least one provider");

  const ids = new Set();
  for (const provider of registry.providers) {
    assertCondition(provider && typeof provider === "object" && !Array.isArray(provider), "provider must be an object");
    for (const field of requiredProviderFields) {
      assertCondition(Object.prototype.hasOwnProperty.call(provider, field), `provider missing ${field}`);
    }
    assertCondition(typeof provider.provider_id === "string" && provider.provider_id.trim(), "provider_id must be non-empty");
    assertCondition(!ids.has(provider.provider_id), `duplicate provider_id: ${provider.provider_id}`);
    ids.add(provider.provider_id);
    assertCondition(typeof provider.display_name === "string" && provider.display_name.trim(), "display_name must be non-empty");
    assertCondition(typeof provider.enabled === "boolean", "enabled must be boolean");
    assertCondition(provider.capabilities && typeof provider.capabilities === "object", "capabilities must be an object");
    assertCondition(provider.limits && typeof provider.limits === "object", "limits must be an object");
    assertCondition(provider.safety && typeof provider.safety === "object", "safety must be an object");

    for (const capability of requiredCapabilities) {
      assertCondition(
        Object.prototype.hasOwnProperty.call(provider.capabilities, capability),
        `capabilities missing ${capability}`
      );
      assertCondition(typeof provider.capabilities[capability] === "boolean", `${capability} must be boolean`);
    }

    assertCondition(
      typeof provider.limits.max_output_count === "number" && Number.isFinite(provider.limits.max_output_count),
      "limits.max_output_count must be a finite number"
    );
    assertCondition(provider.limits.max_output_count <= 1, "limits.max_output_count must not exceed 1 in Phase 13-1A");
    assertCondition(provider.safety.requires_manual_gate === true, "safety.requires_manual_gate must be true");
    assertCondition(provider.safety.ui_direct_call_allowed === false, "safety.ui_direct_call_allowed must be false");
    assertCondition(provider.safety.expose_raw_result === false, "safety.expose_raw_result must be false");
    assertCondition(provider.safety.allow_batch_real_run === false, "safety.allow_batch_real_run must be false");
    assertCondition(provider.safety.allow_video_real_run === false, "safety.allow_video_real_run must be false");
  }

  assertCondition(ids.has(registry.default_provider_id), "default_provider_id must match one provider_id");

  const brandHits = findTermHits(text, brandTerms);
  assertCondition(brandHits.length === 0, `registry contains blocked brand terms: ${brandHits.join(", ")}`);

  const blockedHits = findTermHits(text, blockedRegistryTerms);
  assertCondition(blockedHits.length === 0, `registry contains blocked sensitive field names: ${blockedHits.join(", ")}`);
}

function main() {
  const text = readRegistryText();
  const registry = parseRegistry(text);
  verifyRegistry(registry, text);
  console.log("provider_capabilities.json OK");
}

main();
