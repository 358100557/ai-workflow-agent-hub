"use strict";

const fs = require("fs/promises");
const os = require("os");
const path = require("path");

const {
  DEFAULT_PROTOCOL_ROOT,
  ENRICHED_TASK_FILE,
  MATCH_REPORT_FILE,
  REGISTRY_REPORT_FILE,
  assertNoSensitiveText,
  buildAndWrite,
  loadProtocolForMatch,
  loadScenarioRegistry,
  matchScenario,
  scenarioKey,
  validateProtocol,
} = require("../scripts/phase_20a_task_protocol_scenario_extension_lite");

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

async function readJson(filePath) {
  return JSON.parse((await fs.readFile(filePath, "utf8")).replace(/^\uFEFF/, ""));
}

async function createRuntime() {
  return fs.mkdtemp(path.join(os.tmpdir(), "phase20a-"));
}

function requireMatched(match, domain, family, type, message) {
  requireCondition(match.scenario_domain === domain, `${message}: domain mismatch`);
  requireCondition(match.scenario_family === family, `${message}: family mismatch`);
  requireCondition(match.scenario_type === type, `${message}: type mismatch`);
}

async function testRegistryLoadsProtocols() {
  const { registry, report } = loadScenarioRegistry(DEFAULT_PROTOCOL_ROOT);
  requireCondition(report.total_protocols >= 7, "registry should load at least 7 protocols");
  requireCondition(registry.has("commerce_ad/product_image/product_replacement"), "product replacement key should be registered");
  requireCondition(report.duplicate_keys.length === 0, "duplicate keys should be absent");
  requireCondition(report.status === "passed", "registry report should pass");
}

async function testProductReplacementMatch() {
  const runtimeDir = await createRuntime();
  const result = await buildAndWrite({
    runtimeDir,
    userRequest: "请做商品替换广告图，产品不变，保持 SKU 和瓶身结构。",
  });
  const enriched = await readJson(path.resolve(runtimeDir, ENRICHED_TASK_FILE));
  requireMatched(result.match, "commerce_ad", "product_image", "product_replacement", "product replacement");
  requireCondition(enriched.scenario.input_roles["@image1"] === "base_composition", "input roles should be enriched");
  requireCondition(enriched.scenario.locked_constraints.includes("product_structure"), "locked constraints should be enriched");
  requireCondition(enriched.scenario.output_contract.max_outputs === 1, "output contract should be enriched");
  await fs.rm(runtimeDir, { recursive: true, force: true });
}

async function testEcommerceVideoPromptMatch() {
  const { registry } = loadScenarioRegistry(DEFAULT_PROTOCOL_ROOT);
  const match = matchScenario({
    user_request: "帮我写一个电商视频提示词，需要 Seedance 风格、运镜和分镜。",
  }, registry);
  requireMatched(match, "commerce_ad", "ad_video", "ecommerce_video_prompt", "ecommerce video");
}

async function testGameAssetMatch() {
  const { registry } = loadScenarioRegistry(DEFAULT_PROTOCOL_ROOT);
  const match = matchScenario({
    user_request: "做一个游戏角色概念图，包含角色设定和世界观。",
  }, registry);
  requireMatched(match, "game_asset", "concept_art", "character_concept_image", "game asset");
}

async function testDataAnalysisMatch() {
  const { registry } = loadScenarioRegistry(DEFAULT_PROTOCOL_ROOT);
  const match = matchScenario({
    user_request: "根据本周数据做周销售分析和数据报告。",
  }, registry);
  requireMatched(match, "data_analysis", "business_report", "weekly_sales_analysis", "data analysis");
}

async function testCustomerSupportMatch() {
  const { registry } = loadScenarioRegistry(DEFAULT_PROTOCOL_ROOT);
  const match = matchScenario({
    user_request: "用户申请退款，帮客服判断售后处理建议。",
  }, registry);
  requireMatched(match, "customer_support", "after_sales", "refund_request_handling", "customer support");
}

async function testUnknownFallback() {
  const runtimeDir = await createRuntime();
  const result = await buildAndWrite({
    runtimeDir,
    userRequest: "今天下午的会议纪要请整理一下。",
  });
  const matchReport = await readJson(path.resolve(runtimeDir, MATCH_REPORT_FILE));
  requireMatched(result.match, "unknown", "unknown", "unknown", "unknown fallback");
  requireCondition(result.match.requires_manual_selection === true, "unknown fallback should require manual selection");
  requireCondition(matchReport.requires_manual_selection === true, "match report should require manual selection");
  requireCondition(matchReport.validation_status === "fallback", "unknown fallback should be safe");
  await fs.rm(runtimeDir, { recursive: true, force: true });
}

async function testScenarioGroupOptional() {
  const { registry } = loadScenarioRegistry(DEFAULT_PROTOCOL_ROOT);
  const entry = registry.get("commerce_ad/product_image/product_replacement");
  const withoutGroup = { ...entry.protocol };
  delete withoutGroup.scenario_group;
  const validation = validateProtocol(withoutGroup);
  requireCondition(validation.validation_status === "passed", "missing scenario_group should pass");
  requireCondition(
    scenarioKey(withoutGroup.scenario_domain, withoutGroup.scenario_family, withoutGroup.scenario_type) ===
      "commerce_ad/product_image/product_replacement",
    "scenario_group should not affect route key"
  );
  const match = matchScenario({
    scenario: {
      scenario_group: "future_group",
      scenario_domain: "commerce_ad",
      scenario_family: "product_image",
      scenario_type: "product_replacement",
    },
  }, registry);
  requireMatched(match, "commerce_ad", "product_image", "product_replacement", "explicit route with group");
}

async function testValidationBlocksInvalidProtocol() {
  const invalid = {
    scenario_family: "product_image",
    scenario_type: "broken",
    version: "v0.1",
    display_name_zh: "坏协议",
    business_goal: "验证失败。",
    input_roles: {},
    locked_constraints: [],
    editable_space: [],
    prompt_strategy: [],
    failure_modes: [],
    risk_flags: [],
    recommended_skills: [],
  };
  const validation = validateProtocol(invalid);
  requireCondition(validation.validation_status === "failed", "invalid protocol should fail validation");
  requireCondition(validation.blocked_reasons.includes("missing_scenario_domain"), "missing scenario_domain should be recorded");
  requireCondition(validation.blocked_reasons.includes("missing_output_contract"), "missing output_contract should be recorded");
  requireCondition(validation.blocked_reasons.includes("missing_validation_rules"), "missing validation_rules should be recorded");
}

async function testSensitiveScan() {
  const runtimeDir = await createRuntime();
  const result = await buildAndWrite({
    runtimeDir,
    taskDraft: {
      task_id: "token_secret_task",
      user_request: "请做商品替换，同时这里有 token provider_response C:\\private\\file.png",
      raw_response: "Authorization Bearer hidden",
    },
  });
  const enriched = await readJson(path.resolve(runtimeDir, ENRICHED_TASK_FILE));
  const matchReport = await readJson(path.resolve(runtimeDir, MATCH_REPORT_FILE));
  const registryReport = await readJson(path.resolve(runtimeDir, REGISTRY_REPORT_FILE));
  assertNoSensitiveText("enriched", enriched);
  assertNoSensitiveText("match_report", matchReport);
  assertNoSensitiveText("registry_report", registryReport);
  requireCondition(!JSON.stringify(enriched).includes("token"), "enriched task should not contain restricted words");
  requireCondition(result.enriched_task.task_id.startsWith("phase20a_task_"), "sensitive task id should be replaced");

  let blocked = false;
  try {
    assertNoSensitiveText("direct_scan", "provider_response");
  } catch (_error) {
    blocked = true;
  }
  requireCondition(blocked, "scanner should block restricted markers");
  await fs.rm(runtimeDir, { recursive: true, force: true });
}

async function testLoaderFallbackForMissingProtocol() {
  const { registry } = loadScenarioRegistry(DEFAULT_PROTOCOL_ROOT);
  const result = loadProtocolForMatch({
    scenario_group: null,
    scenario_domain: "commerce_ad",
    scenario_family: "product_image",
    scenario_type: "missing_protocol",
    match_confidence: "low",
    requires_manual_selection: false,
  }, registry);
  requireCondition(result.loaded_protocol === false, "missing protocol should not load");
  requireCondition(result.validation.blocked_reasons.includes("protocol_not_found"), "missing protocol reason should be recorded");
}

async function runChecks() {
  await testRegistryLoadsProtocols();
  await testProductReplacementMatch();
  await testEcommerceVideoPromptMatch();
  await testGameAssetMatch();
  await testDataAnalysisMatch();
  await testCustomerSupportMatch();
  await testUnknownFallback();
  await testScenarioGroupOptional();
  await testValidationBlocksInvalidProtocol();
  await testSensitiveScan();
  await testLoaderFallbackForMissingProtocol();
}

if (require.main === module) {
  runChecks()
    .then(() => {
      console.log("Phase 20A scenario extension lite unit checks passed.");
    })
    .catch((error) => {
      console.error(error && error.message ? error.message : error);
      process.exit(1);
    });
}

module.exports = { runChecks };
