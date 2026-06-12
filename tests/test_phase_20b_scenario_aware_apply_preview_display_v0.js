"use strict";

const fs = require("fs/promises");
const os = require("os");
const path = require("path");

const {
  APPLY_PREVIEW_DISPLAY_FILE,
  DISPLAY_FORBIDDEN_MARKERS,
  MANUAL_GATE_PREVIEW_FILE,
  assertNoForbiddenText,
  buildAndWrite,
  buildOutputSummary,
  buildPreviewDisplay,
} = require("../scripts/phase_20b_scenario_aware_apply_preview_display");

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

async function createRuntime() {
  return fs.mkdtemp(path.join(os.tmpdir(), "phase20b-"));
}

async function readJson(filePath) {
  return JSON.parse((await fs.readFile(filePath, "utf8")).replace(/^\uFEFF/, ""));
}

function baseTask(overrides = {}) {
  return {
    task_id: "phase20b_task",
    task_type: "image_generation",
    source: "local",
    user_request: "参考图去掉球包，其他保持不变，球包阴影保留。16:9",
    approval_status: "waiting_approval",
    scenario: {
      scenario_group: null,
      scenario_domain: "commerce_ad",
      scenario_family: "product_image",
      scenario_type: "product_replacement",
      display_name_zh: "广告电商 / 商品图片生产 / 商品替换图",
      output_contract: {
        format: "single_image",
        max_outputs: 1,
        aspect_ratio: "16:9",
      },
      match_confidence: "medium",
      match_method: "keyword",
      recommended_skills: ["image_prompt_builder"],
      failure_modes: ["reference_role_confusion"],
      risk_flags: ["product_identity_drift"],
      requires_manual_selection: false,
    },
    ...(overrides || {}),
  };
}

function displayText(value) {
  return JSON.stringify(value);
}

async function testCleanUserFacingSummary() {
  const runtimeDir = await createRuntime();
  await buildAndWrite({ runtimeDir, task: baseTask() });
  const display = await readJson(path.resolve(runtimeDir, APPLY_PREVIEW_DISPLAY_FILE));
  requireCondition(
    display.preview_display.safe_user_summary === "移除参考图中的球包，同时保留球包在地面上的阴影，并保持其他元素不变。",
    "safe user summary should match expected natural language"
  );
  requireCondition(display.preview_display.output_summary === "输出：16:9，单张图片", "output summary should match expected format");
  requireCondition(display.preview_display.confirmation_hint === "确认后执行。", "confirmation hint should match expected text");
  await fs.rm(runtimeDir, { recursive: true, force: true });
}

async function testNoBackendTaxonomyInFrontendDisplay() {
  const runtimeDir = await createRuntime();
  await buildAndWrite({ runtimeDir, task: baseTask() });
  const display = await readJson(path.resolve(runtimeDir, APPLY_PREVIEW_DISPLAY_FILE));
  const text = displayText(display);
  for (const marker of ["scenario_domain", "scenario_family", "scenario_type", "scenario_group", "commerce_ad", "product_image", "product_replacement"]) {
    requireCondition(!text.includes(marker), `${marker} should not appear in frontend display artifact`);
  }
  requireCondition(!text.includes("业务大类"), "business domain label should not appear");
  requireCondition(!text.includes("业务类型"), "business family label should not appear");
  requireCondition(!text.includes("具体场景"), "scenario type label should not appear");
  assertNoForbiddenText("display", display);
  await fs.rm(runtimeDir, { recursive: true, force: true });
}

async function testNoRedundantSplitLists() {
  const display = buildPreviewDisplay(baseTask());
  const text = displayText(display);
  requireCondition(!text.includes("将保持不变"), "display should not include unchanged split list");
  requireCondition(!text.includes("将被修改"), "display should not include modified split list");
}

async function testUnknownScenarioSafeFallback() {
  const runtimeDir = await createRuntime();
  await buildAndWrite({
    runtimeDir,
    task: baseTask({
      user_request: "请处理这个任务",
      scenario: {
        scenario_domain: "unknown",
        scenario_family: "unknown",
        scenario_type: "unknown",
        output_contract: { format: "manual_selection_required", max_outputs: 1 },
        requires_manual_selection: true,
      },
    }),
  });
  const display = await readJson(path.resolve(runtimeDir, APPLY_PREVIEW_DISPLAY_FILE));
  const text = displayText(display);
  requireCondition(display.preview_display.safe_user_summary === "我会根据你的描述生成任务预览，请确认后执行。", "unknown fallback should use safe summary");
  requireCondition(!text.includes("unknown"), "unknown taxonomy should not appear");
  await fs.rm(runtimeDir, { recursive: true, force: true });
}

async function testManualGateHintPreserved() {
  const display = buildPreviewDisplay(baseTask());
  requireCondition(display.preview_display.requires_manual_gate === true, "manual gate should be required");
  requireCondition(display.preview_display.confirmation_hint === "确认后执行。", "manual gate hint should be preserved");
}

async function testOutputContractSummary() {
  const summary = buildOutputSummary(baseTask());
  requireCondition(summary === "输出：16:9，单张图片", "output contract should become user-facing summary");
  requireCondition(!summary.includes("output_contract"), "raw output contract should not appear");
}

async function testSensitiveScan() {
  const runtimeDir = await createRuntime();
  await buildAndWrite({
    runtimeDir,
    task: baseTask({
      task_id: "safe_task",
      user_request: "参考图去掉球包，其他保持不变，球包阴影保留。16:9 token provider_response C:\\private\\file.png",
      scenario: {
        scenario_domain: "commerce_ad",
        scenario_family: "product_image",
        scenario_type: "product_replacement",
        match_confidence: "high",
        output_contract: {
          format: "single_image",
          max_outputs: 1,
          aspect_ratio: "16:9",
        },
      },
    }),
  });
  const display = await readJson(path.resolve(runtimeDir, APPLY_PREVIEW_DISPLAY_FILE));
  const manualGate = await readJson(path.resolve(runtimeDir, MANUAL_GATE_PREVIEW_FILE));
  assertNoForbiddenText("display", display);
  assertNoForbiddenText("manual_gate", manualGate);
  const text = displayText({ display, manualGate });
  for (const marker of DISPLAY_FORBIDDEN_MARKERS) {
    requireCondition(!text.toLowerCase().includes(marker.toLowerCase()), `${marker} should be blocked`);
  }
  await fs.rm(runtimeDir, { recursive: true, force: true });
}

async function runChecks() {
  await testCleanUserFacingSummary();
  await testNoBackendTaxonomyInFrontendDisplay();
  await testNoRedundantSplitLists();
  await testUnknownScenarioSafeFallback();
  await testManualGateHintPreserved();
  await testOutputContractSummary();
  await testSensitiveScan();
}

if (require.main === module) {
  runChecks()
    .then(() => {
      console.log("Phase 20B scenario-aware apply preview display unit checks passed.");
    })
    .catch((error) => {
      console.error(error && error.message ? error.message : error);
      process.exit(1);
    });
}

module.exports = { baseTask, runChecks };
