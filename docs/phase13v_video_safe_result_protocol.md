# Phase 13V-3A Video Safe Result Protocol

## 1. Design Goal

Phase 13V-3A defines safe preview results, safe adapter results, status placeholders, and future real-run result mappings for single-video tasks.

Hermes can describe a video task plan, status, and safe result placeholder without configuring credentials, calling Xiaoyunque, or generating a real video.

## 2. Current Phase Scope

- Define protocol and examples only.
- Do not configure Access Key values.
- Do not generate real videos.
- Do not enable video real-run.
- Do not enable batch video.
- Cover only single-video `text_to_video` and `image_to_video`.

## 3. Core Objects

- `VideoPreviewResult`: safe planning result shown before execution.
- `VideoStatusPlaceholder`: safe status shape for future polling or callbacks.
- `VideoSafeAdapterResult`: safe adapter-facing result for preview, status, success, or failure.
- `VideoFutureSuccessResult`: future real-run success mapping, still safe only.
- `VideoFutureFailedResult`: future real-run failure mapping, still safe only.
- `VideoResultLink`: normalized safe video output link.
- `VideoWebTaskLink`: normalized safe web task link.
- `VideoFailureReview`: safe failure review object for UI and review.

## 4. VideoPreviewResult Fields

Recommended structure:

- `schema_version`
- `task_id`
- `skill_type = video_generation`
- `video_task_type`
- `mode = preview` or `dry_run`
- `status = waiting_manual_gate`
- `manual_gate_required = true`
- `real_run_blocked = true`
- `summary`
- `planned_steps`
- `estimated_outputs`
- `safe_placeholders`
- `warnings`
- `blocked_reasons`

Preview results can show only plans and safe placeholders. They must not contain real provider details, Access Key values, internal paths, or raw results.

## 5. VideoStatusPlaceholder Fields

Recommended status values:

- `queued`
- `running`
- `succeeded`
- `failed`
- `expired`
- `unknown`

Recommended structure:

- `schema_version`
- `task_id`
- `skill_type`
- `video_task_type`
- `status`
- `progress_label`
- `safe_message`
- `safe_to_display = true`
- `updated_at_placeholder`
- `web_task_url_placeholder`
- `raw_blocked = true`

Status placeholders are the safe shape for future polling or callback data before anything enters Console.

## 6. VideoSafeAdapterResult Fields

Recommended structure:

- `schema_version`
- `task_id`
- `skill_type = video_generation`
- `video_task_type`
- `ok`
- `status`
- `items`
- `safe_outputs`
- `status_info`
- `warnings`
- `errors`
- `failure_review`
- `raw_blocked`

Allowed `safe_outputs.videos[]` fields:

- `url`
- `type`: `video_link`, `video_file`, or `placeholder_link`
- `duration_seconds`
- `aspect_ratio`
- `mime_type`
- `width`
- `height`
- `thumbnail_url`
- `web_task_url`
- `status`

Forbidden fields:

- Access Key values
- `token`
- `api_key`
- `secret`
- `cli`
- `command`
- `stdout`
- `stderr`
- `internal_path`
- `raw_payload`
- `request_body`
- `headers`
- concrete external provider service names

## 7. VideoFutureSuccessResult

Future video real-run success should be mapped into a safe result:

- `ok = true`
- `status = success` or `succeeded`
- `items.length = 1`
- `safe_outputs.videos.length = 1`
- `raw_blocked = true`
- return only safe video link, web task link, and thumbnail link fields

Provider response details must stay behind the adapter boundary.

## 8. VideoFutureFailedResult

Future video real-run failure should be mapped into a safe result:

- `ok = false`
- `status = failed`
- `items = []`
- `safe_outputs.videos = []`
- `errors` contains at least one safe error
- `failure_review` exists
- `raw_blocked = true`

Failure results must not expose process output, internal paths, raw provider payloads, request bodies, headers, or Access Key values.

## 9. Result Link Safety Rules

- A video result link can be a safe output only after adapter normalization.
- A web task link can be a safe output only when it carries no Access Key value or internal token.
- If a result link cannot be confirmed safe, mark it as a placeholder or block it.
- Console and normalized view model should consume only safe link descriptors.

## 10. Relationship With Phase 13V-2A

Phase 13V-2A defines dry-run and preflight decisions.

Phase 13V-3A defines what safe preview results, status placeholders, and future result mappings look like after dry-run or status processing.

## 11. Relationship With Phase 17 StoryboardAgent

Future StoryboardAgent work can use this protocol to track each shot video segment by `shot_id` or equivalent task identifier.

Phase 13V-3A does not implement StoryboardAgent. It only defines the single-video safe result surface that future composition can reuse.

## 12. Safety Boundaries

- Access Key values do not enter repo, UI, or safe outputs.
- UI does not directly call Xiaoyunque.
- Raw result data does not enter Console.
- Video real-run remains blocked.
- Batch video remains blocked.
- Only `safe_outputs` can enter Console and normalized view model.

## 13. Wrapper Safe Result Boundary

Phase 13V-4A records wrapper command candidates that may later feed safe preview, status placeholder, or safe adapter result objects.

Any future wrapper raw output must still be normalized through this protocol before Console can display it.

## 14. Phase 13V-5A Mock Adapter Result Note

Phase 13V-5A validates this safe result protocol with a pure mock video adapter.

The mock adapter returns `VideoSafeAdapterResult`, status placeholders, and safe failure reviews without calling the external wrapper or enabling video real-run.

## 15. Phase 13V-6A Controlled Real-run Result Note

Phase 13V-6A writes only safe result files for the controlled single-video real-run smoke.

Raw provider responses, request details, headers, local paths, and Access Key values remain blocked from `safe_result`, `safe_adapter_result`, `status`, and `failure_review`.

## 16. Phase 13V-7A Status Follow-up Result Note

Phase 13V-7A writes only safe follow-up status files for the existing controlled single-video task.

Follow-up artifacts may update safe status, safe web task links, safe video links, and safe failure review only. Raw status payloads remain blocked.
