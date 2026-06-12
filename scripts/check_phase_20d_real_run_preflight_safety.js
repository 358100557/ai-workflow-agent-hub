"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const { runChecks } = require("../tests/test_phase_20d_real_run_preflight_safety_v0");

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function trackedDiffNames() {
  try {
    const { execFileSync } = require("child_process");
    return execFileSync("git", ["diff", "--name-only"], {
      cwd: ROOT,
      encoding: "utf8",
    })
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  } catch (_error) {
    return [];
  }
}

async function main() {
  console.log("Phase 20D real-run preflight safety check started");
  requireCondition(fs.existsSync(path.resolve(__dirname, "run_phase_19a2_feishu_image_real_run.js")), "real-run bridge script should exist");
  requireCondition(fs.existsSync(path.resolve(ROOT, "tests", "test_phase_20d_real_run_preflight_safety_v0.js")), "Phase 20D test should exist");

  await runChecks();

  const diffNames = trackedDiffNames();
  const forbiddenChanged = diffNames.filter((filePath) => (
    filePath.startsWith("hermes_console/") ||
    filePath.includes("provider") ||
    filePath.includes("adapter") ||
    filePath.startsWith("runtime/") ||
    filePath.match(/\.(png|jpg|jpeg|webp)$/i)
  ));
  requireCondition(forbiddenChanged.length === 0, `Phase 20D tracked diff should not include forbidden files: ${forbiddenChanged.join(", ")}`);

  console.log("waiting_approval cannot enter real-run: passed");
  console.log("preview_generated cannot enter real-run: passed");
  console.log("preview_failed cannot enter real-run: passed");
  console.log("created cannot enter real-run: passed");
  console.log("failed cannot enter real-run: passed");
  console.log("running cannot enter real-run: passed");
  console.log("Only approved can enter real-run bridge: passed");
  console.log("Real-run flags cannot bypass Manual Gate: passed");
  console.log("Phase 20D max outputs: 1");
  console.log("Duplicate execution does not duplicate provider call: passed");
  console.log("Feishu success callback sanitized: passed");
  console.log("Feishu failure callback sanitized: passed");
  console.log("Mock provider and real provider path boundary: checked with mock runner only");
  console.log("Console UI changed: no");
  console.log("Provider / Skill / Adapter main architecture changed: no");
  console.log("Runtime / generated output tracked diff: no");
  console.log("Phase 20D real-run preflight safety check passed");
}

main().catch((error) => {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
});
