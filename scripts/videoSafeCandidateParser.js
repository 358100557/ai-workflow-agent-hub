const VIDEO_LINK_CANDIDATE_FIELDS = [
  "video_url",
  "result_url",
  "download_url",
  "asset_url",
  "file_url",
  "media_url",
  "play_url",
  "video_download_url",
  "output_url",
];

const WEB_TASK_LINK_CANDIDATE_FIELDS = [
  "web_task_url",
  "task_url",
  "thread_url",
  "workspace_url",
];

const STATUS_CANDIDATE_FIELDS = [
  "status",
  "state",
  "task_status",
  "generation_status",
  "progress_status",
];

const SENSITIVE_FIELDS = new Set([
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

function getVideoLinkCandidateFields() {
  return [...VIDEO_LINK_CANDIDATE_FIELDS];
}

function getWebTaskLinkCandidateFields() {
  return [...WEB_TASK_LINK_CANDIDATE_FIELDS];
}

function getStatusCandidateFields() {
  return [...STATUS_CANDIDATE_FIELDS];
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeFieldName(field) {
  return String(field || "").toLowerCase();
}

function isSensitiveField(field) {
  return SENSITIVE_FIELDS.has(normalizeFieldName(field));
}

function isSafeDirectLink(value) {
  return typeof value === "string" && (value.startsWith("safe://") || value.startsWith("placeholder://"));
}

function formatPath(segments) {
  return segments
    .map((segment, index) => {
      if (typeof segment === "number") return `[${segment}]`;
      return index === 0 ? segment : `.${segment}`;
    })
    .join("");
}

function isSafeOutputsVideoUrlPath(segments, field) {
  if (normalizeFieldName(field) !== "url") return false;
  return segments.length >= 4
    && segments[0] === "safe_outputs"
    && segments[1] === "videos"
    && typeof segments[2] === "number";
}

function createEmptyCandidateSet() {
  return {
    video_link_candidates: [],
    web_task_link_candidates: [],
    status_candidates: [],
  };
}

function pushCandidate(candidates, group, path, field) {
  if (!candidates[group].some((item) => item.path === path && item.field === field)) {
    candidates[group].push({ path, field });
  }
}

function walkSafeObject(value, visitor, segments = []) {
  if (!value || typeof value !== "object") return;

  if (Array.isArray(value)) {
    value.forEach((item, index) => walkSafeObject(item, visitor, [...segments, index]));
    return;
  }

  for (const [field, child] of Object.entries(value)) {
    if (isSensitiveField(field)) continue;
    const childSegments = [...segments, field];
    visitor({ field, value: child, path: formatPath(childSegments), segments: childSegments });
    walkSafeObject(child, visitor, childSegments);
  }
}

function findSafeCandidateFields(safeObject) {
  const candidates = createEmptyCandidateSet();

  walkSafeObject(safeObject, ({ field, path, segments }) => {
    const normalizedField = normalizeFieldName(field);
    if (VIDEO_LINK_CANDIDATE_FIELDS.includes(normalizedField) || isSafeOutputsVideoUrlPath(segments, field)) {
      pushCandidate(candidates, "video_link_candidates", path, field);
    }
    if (WEB_TASK_LINK_CANDIDATE_FIELDS.includes(normalizedField)) {
      pushCandidate(candidates, "web_task_link_candidates", path, field);
    }
    if (STATUS_CANDIDATE_FIELDS.includes(normalizedField)) {
      pushCandidate(candidates, "status_candidates", path, field);
    }
  });

  return candidates;
}

function collectSafeFieldPaths(safeObject) {
  const paths = [];
  walkSafeObject(safeObject, ({ path }) => {
    paths.push(path);
  });
  return Array.from(new Set(paths)).sort((a, b) => a.localeCompare(b));
}

function collectCandidateValues(safeObject) {
  const values = {
    video_links: [],
    web_task_links: [],
    statuses: [],
  };

  walkSafeObject(safeObject, ({ field, value, path, segments }) => {
    const normalizedField = normalizeFieldName(field);
    if ((VIDEO_LINK_CANDIDATE_FIELDS.includes(normalizedField) || isSafeOutputsVideoUrlPath(segments, field))
      && isSafeDirectLink(value)) {
      values.video_links.push({ path, field, value });
    }
    if (WEB_TASK_LINK_CANDIDATE_FIELDS.includes(normalizedField) && isSafeDirectLink(value)) {
      values.web_task_links.push({ path, field, value });
    }
    if (STATUS_CANDIDATE_FIELDS.includes(normalizedField) && typeof value === "string") {
      values.statuses.push({ path, field, value });
    }
  });

  return values;
}

function normalizeStatus(status) {
  if (!status || typeof status !== "string") return "unknown";
  const lowered = status.toLowerCase();
  if (lowered === "success") return "success";
  if (lowered === "succeeded") return "succeeded";
  if (lowered === "failed") return "failed";
  if (lowered === "running") return "running";
  if (lowered === "queued") return "queued";
  if (lowered === "created") return "created";
  return lowered;
}

function getPrimaryStatus(safeObject, candidateValues) {
  if (typeof safeObject?.status === "string") return normalizeStatus(safeObject.status);
  if (typeof safeObject?.status_info?.status === "string") return normalizeStatus(safeObject.status_info.status);
  if (candidateValues.statuses.length > 0) return normalizeStatus(candidateValues.statuses[0].value);
  return "unknown";
}

function buildVideoOutput(source, safeObject) {
  const existingVideos = Array.isArray(safeObject?.safe_outputs?.videos)
    ? safeObject.safe_outputs.videos
    : [];
  const existing = existingVideos.find((item) => item && item.url === source.value) || {};
  return {
    url: source.value,
    type: existing.type || "video_link",
    duration_seconds: existing.duration_seconds ?? safeObject?.input?.duration_seconds ?? safeObject?.duration_seconds ?? null,
    aspect_ratio: existing.aspect_ratio ?? safeObject?.input?.aspect_ratio ?? safeObject?.aspect_ratio ?? null,
    mime_type: existing.mime_type || "video/mp4",
    width: existing.width ?? null,
    height: existing.height ?? null,
    thumbnail_url: isSafeDirectLink(existing.thumbnail_url) ? existing.thumbnail_url : null,
    web_task_url: isSafeDirectLink(existing.web_task_url)
      ? existing.web_task_url
      : null,
    status: normalizeStatus(existing.status || safeObject?.status || safeObject?.status_info?.status),
  };
}

function normalizeSafeVideoCandidateResult(safeObject) {
  const candidateValues = collectCandidateValues(safeObject || {});
  const status = getPrimaryStatus(safeObject || {}, candidateValues);
  const webTaskUrl = candidateValues.web_task_links[0]?.value || null;
  const completedVideoLink = candidateValues.video_links[0]?.value || null;
  const hasCompletedVideoLink = Boolean(completedVideoLink);
  const isFailed = status === "failed" || safeObject?.ok === false;
  const videos = candidateValues.video_links
    .filter((item, index, all) => all.findIndex((candidate) => candidate.value === item.value) === index)
    .map((item) => buildVideoOutput(item, safeObject || {}));

  const result = {
    schema_version: "13V-8C",
    task_id: safeObject?.task_id || "mock_video_task_001",
    skill_type: "video_generation",
    video_task_type: safeObject?.video_task_type || "text_to_video",
    ok: isFailed ? false : (typeof safeObject?.ok === "boolean" ? safeObject.ok : true),
    status,
    completed_video_link_obtained_by_hermes: hasCompletedVideoLink,
    direct_video_url: completedVideoLink || null,
    web_task_url_preserved: Boolean(webTaskUrl),
    status_info: {
      status,
      web_task_url: webTaskUrl,
    },
    safe_outputs: {
      videos,
    },
    raw_blocked: true,
  };

  if ((status === "succeeded" || status === "success") && !hasCompletedVideoLink) {
    result.parser_needs_fix_or_external_link_only = true;
  }

  if (isFailed) {
    result.errors = Array.isArray(safeObject?.errors) ? safeObject.errors : [];
    result.failure_review = safeObject?.failure_review || {
      summary: "Safe video parser mapping found a failed status.",
      safe_reason: "Safe input reported a failed status.",
      next_action: "Review safe failure fields before any later extraction phase.",
      retryable: false,
      error_codes: ["SAFE_VIDEO_STATUS_FAILED"],
    };
  }

  return result;
}

function buildSafeVideoParserMappingReport(safeObject) {
  const normalized = normalizeSafeVideoCandidateResult(safeObject || {});
  return {
    schema_version: "13V-8C",
    mode: "safe_candidate_parser_mapping",
    candidate_fields_checked: {
      video_link_candidates: getVideoLinkCandidateFields(),
      web_task_link_candidates: getWebTaskLinkCandidateFields(),
      status_candidates: getStatusCandidateFields(),
    },
    field_paths_observed: collectSafeFieldPaths(safeObject || {}),
    matched_candidates: findSafeCandidateFields(safeObject || {}),
    normalized_status: normalized.status,
    completed_video_link_obtained_by_hermes: normalized.completed_video_link_obtained_by_hermes,
    direct_video_url: normalized.direct_video_url,
    web_task_url_preserved: normalized.web_task_url_preserved,
    raw_blocked: true,
  };
}

module.exports = {
  getVideoLinkCandidateFields,
  getWebTaskLinkCandidateFields,
  getStatusCandidateFields,
  findSafeCandidateFields,
  normalizeSafeVideoCandidateResult,
  buildSafeVideoParserMappingReport,
};
