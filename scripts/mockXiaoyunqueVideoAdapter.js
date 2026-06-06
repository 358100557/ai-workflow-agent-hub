const SCHEMA_VERSION = "13V-5A";

function normalizeTaskType(request) {
  return request?.video_task_type || request?.input?.video_task_type || "text_to_video";
}

function normalizeTaskId(request) {
  return request?.task_id || "mock-video-task-001";
}

function createSafeVideo(taskType) {
  const slug = taskType === "image_to_video" ? "image-to-video" : "text-to-video";
  return {
    type: "video_link",
    url: `safe://mock-video-result/${slug}.mp4`,
    duration_seconds: 5,
    aspect_ratio: "9:16",
    mime_type: "video/mp4",
    width: 1080,
    height: 1920,
    thumbnail_url: `safe://mock-video-result/${slug}-thumbnail.jpg`,
    web_task_url: "safe://mock-web-task/video-task-001",
    status: "succeeded",
  };
}

function buildMockVideoFailureReview(request, reason = "MOCK_VIDEO_FAILURE") {
  return {
    summary: "The mock video task ended with a safe simulated failure.",
    safe_reason: "The adapter smoke test requested a failed outcome.",
    next_action: "Review the mock request and retry the smoke test after adjusting safe inputs.",
    retryable: true,
    error_codes: [reason],
  };
}

function createMockVideoExecutionPlan(request = {}) {
  const taskType = normalizeTaskType(request);
  return {
    plan_version: SCHEMA_VERSION,
    task_id: normalizeTaskId(request),
    skill_type: "video_generation",
    video_task_type: taskType,
    mode: "mock",
    status: "planned",
    planned_steps: [
      "validate request",
      "run video preflight",
      "map Hermes input to mock adapter",
      "block real execution",
      "return safe preview/status placeholder",
    ],
    real_run_blocked: true,
    batch_video_blocked: true,
    estimated_outputs: {
      video_count: 1,
    },
    safe_placeholders: {
      videos: [
        {
          type: "placeholder_link",
          url: `safe://mock-video-placeholder/${taskType}`,
          status: "planned",
        },
      ],
    },
    warnings: [],
    blocked_reasons: ["VIDEO_REAL_RUN_BLOCKED", "BATCH_VIDEO_BLOCKED"],
  };
}

function buildStatusItem(request, status) {
  const taskType = normalizeTaskType(request);
  const base = {
    schema_version: SCHEMA_VERSION,
    task_id: normalizeTaskId(request),
    skill_type: "video_generation",
    video_task_type: taskType,
    status,
    progress_label: status,
    safe_message: `Mock video task is ${status}.`,
    safe_to_display: true,
    updated_at_placeholder: "placeholder://mock-updated-at",
    raw_blocked: true,
  };

  if (status === "succeeded") {
    base.safe_outputs = { videos: [createSafeVideo(taskType)] };
  }

  if (status === "failed") {
    base.failure_review = buildMockVideoFailureReview(request);
  }

  return base;
}

function buildMockVideoStatusFlow(request = {}, outcome = "success") {
  if (outcome === "failed") {
    return [
      buildStatusItem(request, "queued"),
      buildStatusItem(request, "running"),
      buildStatusItem(request, "failed"),
    ];
  }

  if (outcome === "queued") {
    return [buildStatusItem(request, "queued")];
  }

  if (outcome === "running") {
    return [buildStatusItem(request, "queued"), buildStatusItem(request, "running")];
  }

  return [
    buildStatusItem(request, "queued"),
    buildStatusItem(request, "running"),
    buildStatusItem(request, "succeeded"),
  ];
}

function buildMockVideoSafeAdapterResult(request = {}, outcome = "success") {
  const taskType = normalizeTaskType(request);
  const taskId = normalizeTaskId(request);

  if (outcome === "failed") {
    return {
      schema_version: SCHEMA_VERSION,
      task_id: taskId,
      skill_type: "video_generation",
      video_task_type: taskType,
      ok: false,
      status: "failed",
      items: [],
      safe_outputs: { videos: [] },
      status_info: {
        status: "failed",
        safe_message: "The mock video task failed with a safe simulated error.",
      },
      warnings: [],
      errors: [
        {
          code: "MOCK_VIDEO_FAILURE",
          message: "Mock video adapter returned a safe failed outcome.",
        },
      ],
      failure_review: buildMockVideoFailureReview(request),
      raw_blocked: true,
    };
  }

  if (outcome === "queued" || outcome === "running") {
    return {
      schema_version: SCHEMA_VERSION,
      task_id: taskId,
      skill_type: "video_generation",
      video_task_type: taskType,
      ok: true,
      status: outcome,
      items: [],
      safe_outputs: { videos: [] },
      status_info: {
        status: outcome,
        safe_message: `Mock video task is ${outcome}.`,
      },
      warnings: [],
      errors: [],
      raw_blocked: true,
    };
  }

  const video = createSafeVideo(taskType);
  return {
    schema_version: SCHEMA_VERSION,
    task_id: taskId,
    skill_type: "video_generation",
    video_task_type: taskType,
    ok: true,
    status: "succeeded",
    items: [video],
    safe_outputs: {
      videos: [video],
    },
    status_info: {
      status: "succeeded",
      safe_message: "A safe mock video result link is available.",
    },
    warnings: [],
    errors: [],
    raw_blocked: true,
  };
}

function runMockVideoAdapter(request = {}, options = {}) {
  const outcome = options.outcome || "success";
  const result = buildMockVideoSafeAdapterResult(request, outcome);
  return {
    ...result,
    mock_execution_plan: createMockVideoExecutionPlan(request),
    status_flow: buildMockVideoStatusFlow(request, outcome),
  };
}

module.exports = {
  createMockVideoExecutionPlan,
  runMockVideoAdapter,
  buildMockVideoStatusFlow,
  buildMockVideoSafeAdapterResult,
  buildMockVideoFailureReview,
};
