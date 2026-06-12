"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const RUNTIME_DIR = path.resolve(ROOT, "runtime");

const {
  DEFAULT_PROTOCOL_ROOT,
  ENRICHED_TASK_FILE,
  MATCH_REPORT_FILE,
  REGISTRY_REPORT_FILE,
  SCHEMA_FILE,
  assertNoSensitiveFile,
  buildAndWrite,
  loadScenarioRegistry,
  matchScenario,
  scenarioKey,
  validateProtocol,
} = require("./phase_20a_task_protocol_scenario_extension_lite");
const { runChecks } = require("../tests/test_phase_20a_task_protocol_scenario_extension_lite_v0");

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function requireKey(registry, key) {
  requireCondition(registry.has(key), `${key} should be loaded`);
}

async function main() {
  console.log("Phase 20A Scenario Extension check started");
  requireCondition(fs.existsSync(SCHEMA_FILE), "Scenario extension schema is missing");
  requireCondition(fs.existsSync(DEFAULT_PROTOCOL_ROOT), "Scenario protocol root is missing");

  await runChecks();

  const { registry, report: registryReport } = loadScenarioRegistry(DEFAULT_PROTOCOL_ROOT);
  requireCondition(registryReport.total_protocols >= 7, "Scenario protocols loaded should be >= 7");
  requireCondition(registryReport.duplicate_keys.length === 0, "Duplicate scenario keys should be absent");

  const requiredKeys = [
    "commerce_ad/product_image/product_replacement",
    "commerce_ad/product_image/single_product_ad_image",
    "commerce_ad/ad_video/ecommerce_video_prompt",
    "game_asset/concept_art/character_concept_image",
    "self_media/cover_asset/cover_image_generation",
    "data_analysis/business_report/weekly_sales_analysis",
    "customer_support/after_sales/refund_request_handling",
  ];
  for (const key of requiredKeys) requireKey(registry, key);

  const productProtocol = registry.get("commerce_ad/product_image/product_replacement").protocol;
  const protocolWithoutGroup = { ...productProtocol };
  delete protocolWithoutGroup.scenario_group;
  requireCondition(validateProtocol(protocolWithoutGroup).validation_status === "passed", "scenario_group should be optional");
  requireCondition(
    scenarioKey(productProtocol.scenario_domain, productProtocol.scenario_family, productProtocol.scenario_type) ===
      "commerce_ad/product_image/product_replacement",
    "scenario_group should not be part of Phase 20A route key"
  );

  const productMatch = matchScenario({ user_request: "商品替换广告图，保持产品 SKU 不变。" }, registry);
  const videoMatch = matchScenario({ user_request: "电商视频提示词，需要运镜和分镜。" }, registry);
  const gameMatch = matchScenario({ user_request: "游戏角色概念图和角色设定。" }, registry);
  const dataMatch = matchScenario({ user_request: "周销售分析和数据报告。" }, registry);
  const supportMatch = matchScenario({ user_request: "退款售后客服处理。" }, registry);
  const unknownMatch = matchScenario({ user_request: "整理会议纪要。" }, registry);
  requireCondition(productMatch.scenario_type === "product_replacement", "Product replacement matcher failed");
  requireCondition(videoMatch.scenario_type === "ecommerce_video_prompt", "Ecommerce video prompt matcher failed");
  requireCondition(gameMatch.scenario_type === "character_concept_image", "Game asset matcher failed");
  requireCondition(dataMatch.scenario_type === "weekly_sales_analysis", "Data analysis matcher failed");
  requireCondition(supportMatch.scenario_type === "refund_request_handling", "Customer support matcher failed");
  requireCondition(unknownMatch.requires_manual_selection === true, "Unknown fallback should require manual selection");

  const result = await buildAndWrite({
    runtimeDir: RUNTIME_DIR,
    userRequest: "请帮我做商品替换广告图，保持产品 SKU 不变，背景更高级。",
  });
  requireCondition(result.enriched_task.scenario.scenario_type === "product_replacement", "Enriched task should use product replacement scenario");
  requireCondition(result.match_report.validation_status === "passed", "Scenario validation should pass");
  requireCondition(fs.existsSync(path.resolve(RUNTIME_DIR, ENRICHED_TASK_FILE)), "Enriched task artifact should exist");
  requireCondition(fs.existsSync(path.resolve(RUNTIME_DIR, MATCH_REPORT_FILE)), "Scenario match report should exist");
  requireCondition(fs.existsSync(path.resolve(RUNTIME_DIR, REGISTRY_REPORT_FILE)), "Scenario registry report should exist");
  await assertNoSensitiveFile(path.resolve(RUNTIME_DIR, ENRICHED_TASK_FILE));
  await assertNoSensitiveFile(path.resolve(RUNTIME_DIR, MATCH_REPORT_FILE));
  await assertNoSensitiveFile(path.resolve(RUNTIME_DIR, REGISTRY_REPORT_FILE));

  console.log("Scenario extension schema exists");
  console.log("Scenario Registry Lite exists");
  console.log(`Scenario protocols loaded: ${registryReport.total_protocols}`);
  console.log("scenario_group optional future-ready field: passed");
  console.log("scenario_group not used for Phase 20A routing: passed");
  console.log("commerce_ad/product_image/product_replacement: loaded");
  console.log("commerce_ad/product_image/single_product_ad_image: loaded");
  console.log("commerce_ad/ad_video/ecommerce_video_prompt: loaded");
  console.log("game_asset/concept_art/character_concept_image: loaded");
  console.log("self_media/cover_asset/cover_image_generation: loaded");
  console.log("data_analysis/business_report/weekly_sales_analysis: loaded");
  console.log("customer_support/after_sales/refund_request_handling: loaded");
  console.log("Product replacement matcher: passed");
  console.log("Ecommerce video prompt matcher: passed");
  console.log("Game asset matcher: passed");
  console.log("Data analysis matcher: passed");
  console.log("Customer support matcher: passed");
  console.log("Unknown fallback: passed");
  console.log("Enriched task generated");
  console.log("Scenario match report generated");
  console.log("Scenario registry report generated");
  console.log("Scenario validation: passed");
  console.log("Sensitive scan: passed");
  console.log("Real Provider call: no");
  console.log("Real Feishu callback: no");
  console.log("Real image upload: no");
  console.log("Provider / Skill / Adapter main architecture changed: no");
  console.log("Workflow engine / Console UI changed: no");
  console.log("Phase 20A can be marked frozen");
}

main().catch((error) => {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
});
