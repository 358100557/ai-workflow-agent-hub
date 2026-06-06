const fs = require("fs");
const path = require("path");
const {
  buildControlledVideoRealRunRequest,
  buildSafeVideoFailureReview,
  loadXiaoyunqueAccessKey,
  runControlledSingleVideoRealRun,
} = require("./xiaoyunqueVideoRealRunAdapter");

const rootDir = path.resolve(__dirname, "..");
const outputDir = path.join(rootDir, "hermes_console", "data", "video_real_runs", "mock_video_task_001");

function writeJson(fileName, value) {
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, fileName), `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function safeKeyPreview() {
  try {
    const key = loadXiaoyunqueAccessKey();
    return { detected: true, preview: `${key.slice(0, 3)}***` };
  } catch (_error) {
    return { detected: false, preview: "" };
  }
}

function buildStatusFromAdapterResult(adapterResult) {
  return {
    schema_version: "13V-6A",
    task_id: "mock_video_task_001",
    skill_type: "video_generation",
    video_task_type: "text_to_video",
    status: adapterResult.status,
    safe_to_display: true,
    safe_message: adapterResult.status_info?.safe_message || "Controlled video task status is available.",
    web_task_url: adapterResult.status_info?.web_task_url || adapterResult.safe_outputs?.videos?.[0]?.web_task_url || "",
    raw_blocked: true,
  };
}

function buildSafeResult(adapterResult) {
  return {
    schema_version: "13V-6A",
    task_id: "mock_video_task_001",
    skill_type: "video_generation",
    video_task_type: "text_to_video",
    ok: adapterResult.ok,
    status: adapterResult.status,
    safe_outputs: adapterResult.safe_outputs,
    status_info: adapterResult.status_info,
    failure_review: adapterResult.failure_review || null,
    raw_blocked: true,
  };
}

async function main() {
  const input = {
    task_id: "mock_video_task_001",
    skill_type: "video_generation",
    video_task_type: "text_to_video",
    mode: "real_run",
    manual_gate: { required: true, confirmed: true },
    input: {
      prompt: "生成一个 5 秒的高端原创新能源轿跑户外广告短视频，夕阳自然景观，镜头缓慢推进，商业质感，9:16 竖版。",
      duration_seconds: 5,
      aspect_ratio: "9:16",
      output_count: 1,
      motion_prompt: "slow push-in",
      camera_move: "gentle forward camera movement",
    },
    constraints: { allow_batch: false, allow_video_batch: false },
    provider_policy: { selection_mode: "executor_controlled", ui_direct_provider: false },
    safety: { requires_safe_outputs: true, expose_raw_result: false },
  };
  const request = buildControlledVideoRealRunRequest(input);
  const keyPreview = safeKeyPreview();

  console.log(
    JSON.stringify(
      {
        task_id: request.task_id,
        skill_type: request.skill_type,
        video_task_type: request.video_task_type,
        duration_seconds: request.input.duration_seconds,
        aspect_ratio: request.input.aspect_ratio,
        manual_gate_confirmed: request.manual_gate.confirmed,
        batch_video: false,
        access_key_detected: keyPreview.detected,
        access_key_preview: keyPreview.preview,
      },
      null,
      2
    )
  );

  try {
    const result = await runControlledSingleVideoRealRun(input);
    writeJson("safe_adapter_result.json", result.safe_adapter_result);
    writeJson("safe_result.json", buildSafeResult(result.safe_adapter_result));
    writeJson("status.json", buildStatusFromAdapterResult(result.safe_adapter_result));
    const failurePath = path.join(outputDir, "failure_review.json");
    if (fs.existsSync(failurePath)) fs.unlinkSync(failurePath);
    console.log(
      JSON.stringify(
        {
          ok: true,
          status: result.safe_adapter_result.status,
          video_count: result.safe_adapter_result.safe_outputs.videos.length,
          web_task_url_present: Boolean(result.safe_adapter_result.status_info.web_task_url),
          raw_blocked: true,
        },
        null,
        2
      )
    );
  } catch (error) {
    const safeFailure = buildSafeVideoFailureReview(error);
    writeJson("safe_adapter_result.json", safeFailure);
    writeJson("safe_result.json", buildSafeResult(safeFailure));
    writeJson("status.json", buildStatusFromAdapterResult(safeFailure));
    writeJson("failure_review.json", {
      schema_version: "13V-6A",
      task_id: "mock_video_task_001",
      skill_type: "video_generation",
      video_task_type: "text_to_video",
      failure_review: safeFailure.failure_review,
      raw_blocked: true,
    });
    console.log(
      JSON.stringify(
        {
          ok: false,
          status: "failed",
          failure_review_written: true,
          raw_blocked: true,
        },
        null,
        2
      )
    );
  }
}

main();
