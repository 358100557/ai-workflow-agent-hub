# Phase 13V-2A Single Video Dry-run Preflight

## 1. Design Goal

Phase 13V-2A defines the controlled dry-run, preview, and preflight flow for a single `video_generation` Skill task.

Hermes can plan and validate a video task without configuring credentials, calling Xiaoyunque, or submitting real generation work.

## 2. Current Phase Scope

- Support single-video task design only.
- Support dry-run, preview, and preflight only.
- Do not configure Access Key values.
- Do not generate real videos.
- Do not enable video real-run.
- Do not enable batch video.
- Cover only `text_to_video` and `image_to_video`.

## 3. Single Video Task Types

- `text_to_video`: create a planned single video from a safe prompt.
- `image_to_video`: create a planned single video from a safe prompt plus safe reference image descriptors.
- `status_query`: reserved for later controlled polling design.

`status_query` is not accepted as a generation task in this phase.

## 4. Video SkillRequest Requirements

A `video_generation` SkillRequest must contain:

- `contract_version`
- `task_id`
- `skill_type = video_generation`
- `video_task_type`
- `mode = dry_run` or `preview`
- `manual_gate.required = true`
- `manual_gate.confirmed = false`
- `input.prompt`
- `input.reference_images`
- `input.reference_videos`
- `input.duration_seconds`
- `input.aspect_ratio`
- `input.motion_prompt`
- `input.camera_move`
- `constraints.allow_batch = false`
- `constraints.allow_video_batch = false`
- `provider_policy.selection_mode = executor_controlled`
- `provider_policy.ui_direct_provider = false`
- `safety.requires_safe_outputs = true`
- `safety.expose_raw_result = false`

## 5. Video Dry-run Plan Requirements

A video dry-run plan should contain:

- `plan_version`
- `task_id`
- `skill_type`
- `video_task_type`
- `mode`
- `status`
- `planned_steps`
- `manual_gate_required`
- `real_run_blocked`
- `estimated_outputs`
- `safe_placeholders`
- `blocked_reasons`
- `warnings`

Recommended `planned_steps`:

- `validate video request`
- `build safe video task`
- `require manual gate`
- `run video preflight`
- `prepare single video task placeholder`
- `wait for future controlled real-run`

Dry-run plans must not contain real provider payloads, credentials, local command details, or real generated media.

## 6. Video Preflight Input

Video preflight input should contain:

- `skill_request`
- `provider_capability`
- `execution_context`
- `safety_policy`

Recommended `execution_context` fields:

- `requested_skill_type = video_generation`
- `video_task_type`
- `requested_mode`
- `requested_duration_seconds`
- `requested_aspect_ratio`
- `is_video_request = true`
- `is_batch_request = false`
- `has_multiple_prompts = false`
- `has_multiple_models = false`
- `has_multiple_providers = false`

## 7. Video Preflight Accepted Conditions

Current video preflight accepts only dry-run or preview. It never marks video safe for real execution.

`text_to_video` and `image_to_video` dry-run or preview pass when:

- `skill_type = video_generation`
- `mode = dry_run` or `preview`
- `video_task_type = text_to_video` or `image_to_video`
- `duration_seconds <= 7`
- `aspect_ratio` exists
- `manual_gate.required = true`
- `constraints.allow_batch = false`
- `constraints.allow_video_batch = false`
- `provider_policy.ui_direct_provider = false`
- `safety.requires_safe_outputs = true`
- `safety.expose_raw_result = false`
- request is not batch video
- request has no sensitive fields

Accepted video dry-run returns `safe_to_execute = false`.

## 8. Video Preflight Rejected Conditions

- `manual_gate.required` is not true: `VIDEO_MANUAL_GATE_REQUIRED`
- `duration_seconds > 7`: `VIDEO_DURATION_EXCEEDED`
- batch video request: `BATCH_VIDEO_BLOCKED`
- UI direct provider request: `UI_DIRECT_PROVIDER_BLOCKED`
- sensitive fields: `SENSITIVE_FIELD_BLOCKED`
- video real-run request: `VIDEO_REAL_RUN_BLOCKED`
- unsupported video task type: `VIDEO_TASK_TYPE_UNSUPPORTED`

## 9. Reason Codes

Phase 13V-2A reserves these video preflight reason codes:

- `VIDEO_DRY_RUN_ACCEPTED`
- `VIDEO_MANUAL_GATE_REQUIRED`
- `VIDEO_DURATION_EXCEEDED`
- `BATCH_VIDEO_BLOCKED`
- `VIDEO_REAL_RUN_BLOCKED`
- `VIDEO_TASK_TYPE_UNSUPPORTED`
- `VIDEO_PROVIDER_NOT_CAPABLE`
- `VIDEO_SAFE_OUTPUT_REQUIRED`

## 10. Safe Message Rules

Rejected safe messages must not expose:

- Access Key values
- `token`
- `api_key`
- `secret`
- `cli command`
- `stdout`
- `stderr`
- `internal_path`
- `raw_payload`
- `request_body`
- `headers`
- concrete external provider service names

Messages may mention blocked field names as policy labels, but never field values.

## 11. Relationship With Phase 13V-1A

Phase 13V-1A mapped Xiaoyunque video capabilities into Hermes candidate protocol fields.

Phase 13V-2A defines how a single video task is represented, planned, and rejected or accepted by dry-run preflight without real execution.

## 12. Relationship With Phase 17 StoryboardAgent

Future StoryboardAgent work may call VideoSkill as one component in a composed storyboard pipeline.

Phase 13V-2A does not build StoryboardAgent. It only creates the controlled single-video base that later composition work can depend on.

## 13. Preview Result and Safe Adapter Relation

Phase 13V-3A defines how a video dry-run or preview can be represented as a safe preview result, safe status placeholder, or safe adapter result.

The preflight decision remains separate from execution. Video real-run and batch video remain blocked.

## 14. Wrapper Command Mapping Relation

Phase 13V-4A maps discovered wrapper entries into Hermes dry-run command candidates after preflight.

The mapping is descriptive only. It does not call wrapper scripts or change the preflight result.

## 15. Phase 13V-5A Mock Execution Relation

Phase 13V-5A runs mock adapter smoke checks after video preflight is accepted for dry-run or preview.

Mock success still reports `safe_to_execute=false` for real execution and does not change the video real-run block.

## 16. Phase 13V-6A Controlled Real-run Note

Phase 13V-6A adds a narrow controlled real-run exception for a single `text_to_video` task only.

The exception requires Manual Gate confirmation, `duration_seconds <= 5`, `aspect_ratio = 9:16`, `output_count = 1`, `allow_video_real_run = true`, no batch flags, no UI direct provider, and no raw result exposure. `image_to_video` real-run remains blocked.
