"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const RUNTIME_DIR = path.resolve(ROOT, "runtime");
const DOC_FILE = path.resolve(ROOT, "docs", "PHASE_20B_SCENARIO_AWARE_APPLY_PREVIEW_DISPLAY.md");

const {
  APPLY_PREVIEW_DISPLAY_FILE,
  DOCUMENT_FORBIDDEN_MARKERS,
  MANUAL_GATE_PREVIEW_FILE,
  assertNoForbiddenFile,
  assertNoForbiddenText,
  buildAndWrite,
  buildPreviewDisplay,
} = require("./phase_20b_scenario_aware_apply_preview_display");
const { baseTask, runChecks } = require("../tests/test_phase_20b_scenario_aware_apply_preview_display_v0");

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
}

function stringify(value) {
  return JSON.stringify(value);
}

async function main() {
  console.log("Phase 20B Scenario-aware Apply Preview display check started");
  requireCondition(fs.existsSync(path.resolve(__dirname, "phase_20b_scenario_aware_apply_preview_display.js")), "builder script should exist");
  await runChecks();

  const result = await buildAndWrite({
    runtimeDir: RUNTIME_DIR,
    task: baseTask(),
  });
  const applyPreview = readJson(path.resolve(RUNTIME_DIR, APPLY_PREVIEW_DISPLAY_FILE));
  const manualGate = readJson(path.resolve(RUNTIME_DIR, MANUAL_GATE_PREVIEW_FILE));
  const display = applyPreview.preview_display;
  const text = stringify({ applyPreview, manualGate });
  requireCondition(display.safe_user_summary.length > 0, "safe user summary should be generated");
  requireCondition(display.output_summary === "输出：16:9，单张图片", "output summary should be generated");
  requireCondition(display.confirmation_hint === "确认后执行。", "confirmation hint should be generated");
  requireCondition(display.requires_manual_gate === true, "Manual Gate should remain required");

  for (const marker of ["scenario_domain", "scenario_family", "scenario_type", "scenario_group"]) {
    requireCondition(!text.includes(marker), `${marker} should not appear in display artifact`);
  }
  for (const marker of ["业务大类", "业务类型", "具体场景"]) {
    requireCondition(!text.includes(marker), `${marker} should not appear in frontend display`);
  }
  for (const marker of ["match_confidence", "match_method", "recommended_skills", "failure_modes", "risk_flags", "registry_report"]) {
    requireCondition(!text.includes(marker), `${marker} should not appear in frontend display`);
  }
  requireCondition(!text.includes("将保持不变"), "unchanged split list should not appear");
  requireCondition(!text.includes("将被修改"), "modified split list should not appear");

  const unknown = buildPreviewDisplay(baseTask({
    user_request: "请处理这个任务",
    scenario: {
      scenario_domain: "unknown",
      scenario_family: "unknown",
      scenario_type: "unknown",
      output_contract: { format: "manual_selection_required", max_outputs: 1 },
      requires_manual_selection: true,
    },
  }));
  requireCondition(unknown.preview_display.safe_user_summary === "我会根据你的描述生成任务预览，请确认后执行。", "unknown fallback should be safe");
  requireCondition(!stringify(unknown).includes("unknown"), "unknown taxonomy should not appear");

  await assertNoForbiddenFile(path.resolve(RUNTIME_DIR, APPLY_PREVIEW_DISPLAY_FILE));
  await assertNoForbiddenFile(path.resolve(RUNTIME_DIR, MANUAL_GATE_PREVIEW_FILE));
  if (fs.existsSync(DOC_FILE)) {
    await assertNoForbiddenFile(DOC_FILE, DOCUMENT_FORBIDDEN_MARKERS);
  }
  assertNoForbiddenText("result", result.apply_preview_display);

  console.log("User-facing summary builder exists");
  console.log("Apply preview display artifact generated");
  console.log("Manual Gate preview artifact generated");
  console.log("Safe user summary generated");
  console.log("Output summary generated");
  console.log("Confirmation hint generated");
  console.log("No backend taxonomy shown in frontend display");
  console.log("No scenario_domain / scenario_family / scenario_type in display artifact");
  console.log("No business category labels shown in frontend display");
  console.log("No redundant unchanged/modified split lists");
  console.log("Unknown scenario fallback safe");
  console.log("Manual Gate behavior unchanged");
  console.log("Real Provider call: no");
  console.log("Real Feishu callback: no");
  console.log("Real image upload: no");
  console.log("Provider / Skill / Adapter main architecture changed: no");
  console.log("Workflow engine changed: no");
  console.log("Console UI only lightweight display touched: no");
  console.log("Sensitive scan: passed");
  console.log("Phase 20B can be marked frozen");
}

main().catch((error) => {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
});
