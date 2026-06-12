"use strict";

const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DEFAULT_PROTOCOL_ROOT = path.resolve(ROOT, "scenario_protocols");
const DEFAULT_RUNTIME_DIR = path.resolve(ROOT, "runtime");
const SCHEMA_FILE = path.resolve(ROOT, "schemas", "scenario_extension.schema.json");
const PHASE = "20A";
const ENRICHED_TASK_FILE = "phase_20a_enriched_task.json";
const MATCH_REPORT_FILE = "phase_20a_scenario_match_report.json";
const REGISTRY_REPORT_FILE = "phase_20a_scenario_registry_report.json";

const SENSITIVE_MARKERS = [
  "api_key",
  "token",
  "secret",
  "authorization",
  "bearer",
  "provider_request",
  "provider_response",
  "raw_response",
  "raw_request",
  "headers",
  "env",
  "config",
  "traceback",
  "stack",
  "cli",
  "command",
  "c:\\",
  "/users/",
  "/home/",
  ".local",
  ".env",
];

const REQUIRED_PROTOCOL_FIELDS = [
  "scenario_domain",
  "scenario_family",
  "scenario_type",
  "version",
  "display_name_zh",
  "business_goal",
  "input_roles",
  "locked_constraints",
  "editable_space",
  "output_contract",
  "prompt_strategy",
  "validation_rules",
  "failure_modes",
  "risk_flags",
  "recommended_skills",
];

const REQUIRED_OUTPUT_CONTRACT_FIELDS = ["format", "max_outputs"];

const KEYWORD_RULES = [
  {
    scenario_domain: "commerce_ad",
    scenario_family: "product_image",
    scenario_type: "product_replacement",
    keywords: ["替换", "产品不变", "商品替换", "保持产品", "sku", "SKU"],
  },
  {
    scenario_domain: "commerce_ad",
    scenario_family: "product_image",
    scenario_type: "single_product_ad_image",
    keywords: ["单品广告", "产品广告图", "商业摄影", "材质细节"],
  },
  {
    scenario_domain: "commerce_ad",
    scenario_family: "ad_video",
    scenario_type: "ecommerce_video_prompt",
    keywords: ["视频提示词", "运镜", "分镜", "Seedance", "seedance", "电商视频"],
  },
  {
    scenario_domain: "game_asset",
    scenario_family: "concept_art",
    scenario_type: "character_concept_image",
    keywords: ["游戏角色", "角色设定", "概念图"],
  },
  {
    scenario_domain: "self_media",
    scenario_family: "cover_asset",
    scenario_type: "cover_image_generation",
    keywords: ["封面", "自媒体", "缩略图"],
  },
  {
    scenario_domain: "data_analysis",
    scenario_family: "business_report",
    scenario_type: "weekly_sales_analysis",
    keywords: ["周报", "销售分析", "数据报告", "周销售分析", "销售周报"],
  },
  {
    scenario_domain: "customer_support",
    scenario_family: "after_sales",
    scenario_type: "refund_request_handling",
    keywords: ["退款", "售后", "客服", "投诉"],
  },
];

function nowIso() {
  return new Date().toISOString();
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function parseArgs(argv) {
  const args = {
    protocolRoot: DEFAULT_PROTOCOL_ROOT,
    runtimeDir: DEFAULT_RUNTIME_DIR,
    userRequest: "请帮我做商品替换广告图，保持产品 SKU 不变，背景更高级。",
  };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === "--protocol-root") {
      args.protocolRoot = path.resolve(ROOT, argv[index + 1] || "scenario_protocols");
      index += 1;
    } else if (item.startsWith("--protocol-root=")) {
      args.protocolRoot = path.resolve(ROOT, item.slice("--protocol-root=".length) || "scenario_protocols");
    } else if (item === "--runtime-dir") {
      args.runtimeDir = path.resolve(ROOT, argv[index + 1] || "runtime");
      index += 1;
    } else if (item.startsWith("--runtime-dir=")) {
      args.runtimeDir = path.resolve(ROOT, item.slice("--runtime-dir=".length) || "runtime");
    } else if (item === "--request") {
      args.userRequest = argv[index + 1] || args.userRequest;
      index += 1;
    } else if (item.startsWith("--request=")) {
      args.userRequest = item.slice("--request=".length) || args.userRequest;
    }
  }
  return args;
}

function hasSensitiveText(value) {
  const text = String(value || "");
  const lowered = text.toLowerCase();
  return SENSITIVE_MARKERS.some((marker) => lowered.includes(marker)) || /[a-zA-Z]:[\\/]/.test(text);
}

function sanitizeText(value) {
  let text = String(value || "");
  text = text.replace(/[a-zA-Z]:[\\/][^\s"'<>]+/g, "[local_path]");
  text = text.replace(/\/Users\/[^\s"'<>]+/gi, "[local_path]");
  text = text.replace(/\/home\/[^\s"'<>]+/gi, "[local_path]");
  for (const marker of SENSITIVE_MARKERS) {
    const escaped = marker.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp(escaped, "gi"), "[redacted]");
  }
  return text.slice(0, 500);
}

function assertNoSensitiveText(label, value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const lowered = String(text || "").toLowerCase();
  for (const marker of SENSITIVE_MARKERS) {
    if (lowered.includes(marker)) {
      throw new Error(`${label} leaked restricted marker: ${marker}`);
    }
  }
  if (/[a-zA-Z]:[\\/]/.test(String(text || ""))) {
    throw new Error(`${label} leaked a local absolute path`);
  }
}

async function assertNoSensitiveFile(filePath) {
  const text = await fsp.readFile(filePath, "utf8");
  assertNoSensitiveText(path.basename(filePath), text);
}

function safeSegment(value) {
  const text = String(value || "").trim();
  return /^[a-z0-9_]+$/.test(text) ? text : "";
}

function scenarioKey(domain, family, type) {
  const safeDomain = safeSegment(domain);
  const safeFamily = safeSegment(family);
  const safeType = safeSegment(type);
  if (!safeDomain || !safeFamily || !safeType) return "";
  return `${safeDomain}/${safeFamily}/${safeType}`;
}

function unknownMatch() {
  return {
    scenario_group: null,
    scenario_domain: "unknown",
    scenario_family: "unknown",
    scenario_type: "unknown",
    match_method: "unknown_fallback",
    match_confidence: "low",
    requires_manual_selection: true,
  };
}

function readJsonFile(filePath) {
  const text = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
  return JSON.parse(text);
}

function isObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function listJsonFiles(rootDir) {
  if (!fs.existsSync(rootDir)) return [];
  const files = [];
  const root = path.resolve(rootDir);
  const visit = (dir) => {
    const resolvedDir = path.resolve(dir);
    const relative = path.relative(root, resolvedDir);
    if (relative.startsWith("..") || path.isAbsolute(relative)) return;
    for (const entry of fs.readdirSync(resolvedDir, { withFileTypes: true })) {
      const entryPath = path.resolve(resolvedDir, entry.name);
      if (entry.isDirectory()) {
        visit(entryPath);
      } else if (entry.isFile() && entry.name.endsWith(".json")) {
        const fileRelative = path.relative(root, entryPath);
        if (!fileRelative.startsWith("..") && !path.isAbsolute(fileRelative)) files.push(entryPath);
      }
    }
  };
  visit(root);
  return files.sort();
}

function validateProtocol(protocol) {
  const blockedReasons = [];
  for (const field of REQUIRED_PROTOCOL_FIELDS) {
    if (!(field in protocol)) blockedReasons.push(`missing_${field}`);
  }
  if ("scenario_group" in protocol && protocol.scenario_group !== null && typeof protocol.scenario_group !== "string") {
    blockedReasons.push("invalid_scenario_group");
  }
  for (const field of ["scenario_domain", "scenario_family", "scenario_type"]) {
    if (field in protocol && !safeSegment(protocol[field])) blockedReasons.push(`invalid_${field}`);
  }
  if ("input_roles" in protocol && !isObject(protocol.input_roles)) blockedReasons.push("invalid_input_roles");
  for (const field of [
    "locked_constraints",
    "editable_space",
    "prompt_strategy",
    "validation_rules",
    "failure_modes",
    "risk_flags",
    "recommended_skills",
  ]) {
    if (field in protocol && !Array.isArray(protocol[field])) blockedReasons.push(`invalid_${field}`);
  }
  if (!isObject(protocol.output_contract)) {
    blockedReasons.push("invalid_output_contract");
  } else {
    for (const field of REQUIRED_OUTPUT_CONTRACT_FIELDS) {
      if (!(field in protocol.output_contract)) blockedReasons.push(`missing_output_contract_${field}`);
    }
    if (!Number.isInteger(protocol.output_contract.max_outputs) || protocol.output_contract.max_outputs < 1) {
      blockedReasons.push("invalid_output_contract_max_outputs");
    }
  }
  return {
    validation_status: blockedReasons.length ? "failed" : "passed",
    blocked_reasons: Array.from(new Set(blockedReasons)),
  };
}

function buildRegistryReport(registry, missingRequiredFields, duplicateKeys) {
  const registeredKeys = Array.from(registry.keys()).sort();
  return {
    phase: PHASE,
    total_protocols: registeredKeys.length,
    registered_keys: registeredKeys,
    missing_required_fields: missingRequiredFields,
    duplicate_keys: duplicateKeys,
    created_at: nowIso(),
    status: missingRequiredFields.length || duplicateKeys.length ? "failed" : "passed",
  };
}

function loadScenarioRegistry(protocolRoot = DEFAULT_PROTOCOL_ROOT) {
  const resolvedRoot = path.resolve(protocolRoot);
  const registry = new Map();
  const missingRequiredFields = [];
  const duplicateKeys = [];
  for (const filePath of listJsonFiles(resolvedRoot)) {
    let protocol;
    const relativeFile = path.relative(resolvedRoot, filePath).replace(/\\/g, "/");
    try {
      protocol = readJsonFile(filePath);
    } catch (_error) {
      missingRequiredFields.push({ file: relativeFile, fields: ["invalid_json"] });
      continue;
    }
    const validation = validateProtocol(protocol);
    const key = scenarioKey(protocol.scenario_domain, protocol.scenario_family, protocol.scenario_type);
    if (validation.blocked_reasons.length) {
      missingRequiredFields.push({ file: relativeFile, fields: validation.blocked_reasons });
    }
    if (!key) continue;
    if (registry.has(key)) {
      duplicateKeys.push(key);
      continue;
    }
    registry.set(key, { protocol, key, file: relativeFile, validation });
  }
  return {
    registry,
    report: buildRegistryReport(registry, missingRequiredFields, Array.from(new Set(duplicateKeys)).sort()),
  };
}

function explicitScenarioFromTask(taskDraft) {
  const source = isObject(taskDraft.scenario) ? taskDraft.scenario : taskDraft;
  const key = scenarioKey(source.scenario_domain, source.scenario_family, source.scenario_type);
  if (!key) return null;
  return {
    scenario_group: source.scenario_group || null,
    scenario_domain: safeSegment(source.scenario_domain),
    scenario_family: safeSegment(source.scenario_family),
    scenario_type: safeSegment(source.scenario_type),
    match_method: "explicit_fields",
    match_confidence: "high",
    requires_manual_selection: false,
  };
}

function matchScenario(taskDraft, registry) {
  const explicit = explicitScenarioFromTask(taskDraft || {});
  if (explicit && registry.has(scenarioKey(explicit.scenario_domain, explicit.scenario_family, explicit.scenario_type))) {
    return explicit;
  }
  const request = String(taskDraft.user_request || taskDraft.prompt || taskDraft.input_prompt || "");
  const lowered = request.toLowerCase();
  for (const rule of KEYWORD_RULES) {
    if (rule.keywords.some((keyword) => lowered.includes(String(keyword).toLowerCase()))) {
      return {
        scenario_group: null,
        scenario_domain: rule.scenario_domain,
        scenario_family: rule.scenario_family,
        scenario_type: rule.scenario_type,
        match_method: "keyword",
        match_confidence: "medium",
        requires_manual_selection: false,
      };
    }
  }
  return unknownMatch();
}

function fallbackProtocol(match) {
  return {
    scenario_group: null,
    scenario_domain: match.scenario_domain || "unknown",
    scenario_family: match.scenario_family || "unknown",
    scenario_type: match.scenario_type || "unknown",
    version: "v0.1",
    display_name_zh: "未知场景",
    business_goal: "需要人工选择业务场景后再继续。",
    input_roles: {},
    locked_constraints: [],
    editable_space: [],
    output_contract: {
      format: "manual_selection_required",
      max_outputs: 1,
    },
    prompt_strategy: [],
    validation_rules: [],
    failure_modes: [],
    risk_flags: ["manual_selection_required"],
    recommended_skills: ["human_review"],
  };
}

function loadProtocolForMatch(match, registry) {
  const key = scenarioKey(match.scenario_domain, match.scenario_family, match.scenario_type);
  if (!key || match.requires_manual_selection || !registry.has(key)) {
    return {
      loaded_protocol: false,
      protocol: fallbackProtocol(match),
      validation: {
        validation_status: "fallback",
        blocked_reasons: match.requires_manual_selection ? ["manual_selection_required"] : ["protocol_not_found"],
      },
    };
  }
  const entry = registry.get(key);
  return {
    loaded_protocol: true,
    protocol: cloneJson(entry.protocol),
    validation: entry.validation,
  };
}

function buildScenarioExtension(protocol, match) {
  return {
    scenario_group: protocol.scenario_group === undefined ? null : protocol.scenario_group,
    scenario_domain: protocol.scenario_domain,
    scenario_family: protocol.scenario_family,
    scenario_type: protocol.scenario_type,
    display_name_zh: protocol.display_name_zh,
    business_goal: protocol.business_goal,
    input_roles: protocol.input_roles,
    locked_constraints: protocol.locked_constraints,
    editable_space: protocol.editable_space,
    output_contract: protocol.output_contract,
    prompt_strategy: protocol.prompt_strategy,
    validation_rules: protocol.validation_rules,
    failure_modes: protocol.failure_modes,
    risk_flags: protocol.risk_flags,
    recommended_skills: protocol.recommended_skills,
    match_confidence: match.match_confidence,
    requires_manual_selection: match.requires_manual_selection,
  };
}

function enrichTask(taskDraft, match, protocol) {
  const taskId = safeTaskId(taskDraft.task_id);
  return {
    task_id: taskId,
    task_type: sanitizeText(taskDraft.task_type || "scenario_enriched_task"),
    source: sanitizeText(taskDraft.source || "local"),
    user_request: sanitizeText(taskDraft.user_request || taskDraft.prompt || taskDraft.input_prompt || ""),
    approval_status: "waiting_approval",
    scenario: buildScenarioExtension(protocol, match),
    execution_mode: {
      dry_run: true,
      real_run: false,
      provider_call: false,
    },
  };
}

function safeTaskId(value) {
  const text = String(value || "").trim();
  if (/^[a-zA-Z0-9_-]+$/.test(text) && !hasSensitiveText(text)) return text;
  return `phase20a_task_${Date.now()}`;
}

function buildMatchReport(taskDraft, match, protocolResult) {
  const validation = protocolResult.validation;
  return {
    phase: PHASE,
    task_id: safeTaskId(taskDraft.task_id),
    user_request: sanitizeText(taskDraft.user_request || taskDraft.prompt || taskDraft.input_prompt || ""),
    matched_scenario: {
      scenario_group: match.scenario_group || null,
      scenario_domain: match.scenario_domain,
      scenario_family: match.scenario_family,
      scenario_type: match.scenario_type,
    },
    match_method: match.match_method,
    match_confidence: match.match_confidence,
    requires_manual_selection: match.requires_manual_selection,
    loaded_protocol: protocolResult.loaded_protocol,
    validation_status: validation.validation_status,
    blocked_reasons: validation.blocked_reasons,
    created_at: nowIso(),
    finished_at: nowIso(),
  };
}

async function writeJson(filePath, payload) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.writeFile(filePath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

async function buildAndWrite(options = {}) {
  const protocolRoot = path.resolve(options.protocolRoot || DEFAULT_PROTOCOL_ROOT);
  const runtimeDir = path.resolve(options.runtimeDir || DEFAULT_RUNTIME_DIR);
  const taskDraft = {
    task_id: options.taskId || "phase20a_demo_task",
    task_type: options.taskType || "scenario_demo",
    source: options.source || "local",
    user_request: options.userRequest || "请帮我做商品替换广告图，保持产品 SKU 不变，背景更高级。",
    ...(options.taskDraft || {}),
  };

  const { registry, report: registryReport } = loadScenarioRegistry(protocolRoot);
  const match = matchScenario(taskDraft, registry);
  const protocolResult = loadProtocolForMatch(match, registry);
  const enrichedTask = enrichTask(taskDraft, match, protocolResult.protocol);
  const matchReport = buildMatchReport(taskDraft, match, protocolResult);

  assertNoSensitiveText("phase20a_enriched_task", enrichedTask);
  assertNoSensitiveText("phase20a_match_report", matchReport);
  assertNoSensitiveText("phase20a_registry_report", registryReport);

  const enrichedTaskPath = path.resolve(runtimeDir, ENRICHED_TASK_FILE);
  const matchReportPath = path.resolve(runtimeDir, MATCH_REPORT_FILE);
  const registryReportPath = path.resolve(runtimeDir, REGISTRY_REPORT_FILE);
  await writeJson(enrichedTaskPath, enrichedTask);
  await writeJson(matchReportPath, matchReport);
  await writeJson(registryReportPath, registryReport);

  await assertNoSensitiveFile(enrichedTaskPath);
  await assertNoSensitiveFile(matchReportPath);
  await assertNoSensitiveFile(registryReportPath);

  return {
    ok: true,
    protocol_root: protocolRoot,
    runtime_dir: runtimeDir,
    registry,
    registry_report: registryReport,
    match,
    protocol_result: protocolResult,
    enriched_task: enrichedTask,
    match_report: matchReport,
    paths: {
      enriched_task: enrichedTaskPath,
      match_report: matchReportPath,
      registry_report: registryReportPath,
    },
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const result = await buildAndWrite(args);
  process.stdout.write(`${JSON.stringify({
    ok: true,
    total_protocols: result.registry_report.total_protocols,
    matched_scenario: result.match_report.matched_scenario,
    match_confidence: result.match_report.match_confidence,
    requires_manual_selection: result.match_report.requires_manual_selection,
    validation_status: result.match_report.validation_status,
    enriched_task: path.relative(ROOT, result.paths.enriched_task).replace(/\\/g, "/"),
    match_report: path.relative(ROOT, result.paths.match_report).replace(/\\/g, "/"),
    registry_report: path.relative(ROOT, result.paths.registry_report).replace(/\\/g, "/"),
    provider_call: false,
    real_feishu_callback: false,
    real_image_upload: false,
  }, null, 2)}\n`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error && error.message ? error.message : error);
    process.exit(1);
  });
}

module.exports = {
  DEFAULT_PROTOCOL_ROOT,
  DEFAULT_RUNTIME_DIR,
  ENRICHED_TASK_FILE,
  KEYWORD_RULES,
  MATCH_REPORT_FILE,
  PHASE,
  REGISTRY_REPORT_FILE,
  REQUIRED_PROTOCOL_FIELDS,
  SCHEMA_FILE,
  SENSITIVE_MARKERS,
  assertNoSensitiveFile,
  assertNoSensitiveText,
  buildAndWrite,
  buildMatchReport,
  enrichTask,
  loadProtocolForMatch,
  loadScenarioRegistry,
  matchScenario,
  parseArgs,
  sanitizeText,
  scenarioKey,
  unknownMatch,
  validateProtocol,
};
