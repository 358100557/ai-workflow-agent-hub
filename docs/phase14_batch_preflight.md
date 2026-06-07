# Phase 14 Batch Preflight

## Design Goal

Batch Preflight validates a batch image task before it can move into mock execution or controlled real-run planning.

It checks the batch task, batch items, constraints, Manual Gate state, item skill types, output counts, sensitive fields, and blocked brand terms. The goal is to prevent unsafe or unsupported batch requests from entering the execution path.

## Current Scope

- Only preflight.
- No real execution.
- No provider call.
- No batch video.
- No automatic retry.
- No StoryboardAgent.

Phase 14-2A accepted means the request can enter the next controlled stage, such as batch mock execution or a later controlled real-run phase. It does not mean this phase executes the batch.

## BatchPreflightInput

The input object contains:

- `schema_version`
- `batch_task`
- `provider_capability`
- `execution_context`
- `safety_policy`

`provider_capability` is a static or mock capability object in this phase. It is not fetched from a provider.

## BatchPreflightResult

The result object contains:

- `schema_version`
- `ok`
- `status`: `accepted` or `rejected`
- `safe_to_execute`
- `reason_codes`
- `safe_message`
- `warnings`
- `sanitized_summary`

`safe_to_execute=true` only means the request passed the preflight rules for the next controlled stage. It does not trigger execution.

## Current Accepted Conditions

Phase 14-2A accepts a batch only when:

- `task_type=batch_image_generation`
- `manual_gate.required=true`
- `manual_gate.confirmed=true`
- `items.length <= initial_max_batch_items`
- `initial_max_batch_items=4`
- `limit_scope=phase14_mvp_preview_mock_first_controlled_real_run`
- all `item_skill_type=image_generation`
- all item `output_count=1`
- all item `aspect_ratio` values exist
- `allow_batch_video=false`
- `allow_auto_retry=false`
- `allow_multi_provider=false`
- `ui_direct_provider=false`
- `expose_raw_result=false`
- no sensitive fields are present
- no blocked brand terms are present
- no `video_generation` item is present

## Current Rejected Conditions

Batch Preflight rejects at least these cases:

- Manual Gate is not confirmed.
- Batch items exceed `initial_max_batch_items`.
- A `video_generation` item appears.
- Any item has `output_count > 1`.
- `allow_batch_video=true`.
- `allow_auto_retry=true`.
- `ui_direct_provider=true`.
- `expose_raw_result=true`.
- Sensitive fields appear.
- `task_type` is invalid.
- `items` is empty or missing.

## Reason Codes

- `BATCH_PREFLIGHT_ACCEPTED`
- `BATCH_MANUAL_GATE_NOT_CONFIRMED`
- `BATCH_ITEM_COUNT_EXCEEDED`
- `BATCH_VIDEO_ITEM_BLOCKED`
- `BATCH_OUTPUT_COUNT_EXCEEDED`
- `BATCH_VIDEO_REAL_RUN_BLOCKED`
- `BATCH_AUTO_RETRY_BLOCKED`
- `BATCH_UI_DIRECT_PROVIDER_BLOCKED`
- `BATCH_RAW_RESULT_EXPOSURE_BLOCKED`
- `BATCH_SENSITIVE_FIELD_BLOCKED`
- `BATCH_INVALID_TASK_SCHEMA`
- `BATCH_EMPTY_ITEMS`
- `BATCH_UNSUPPORTED_ITEM_SKILL_TYPE`

## initial_max_batch_items

`initial_max_batch_items=4` is a temporary Phase 14 MVP, preview, mock, and first controlled real-run safety threshold.

It is not a permanent Hermes batch limit. It must not be described as the maximum number of images Hermes can generate.

After Phase 15 adds cost guard, concurrency limit, failure handling, and history tracking, the configured batch limit can become 8, 12, 20+, or another value based on provider capability, user need, business scenario, and cost strategy.

Long-term batch size should be decided by user requirement, provider capability, preflight, concurrency guard, cost guard, and failure handling.

## Provider Capability Relation

Future provider capability records should be able to declare:

- max output count
- batch limits
- supported aspect ratios
- reference image support
- cost and rate-limit related capability

Phase 14-2A uses only static or mock capability input. It does not call a provider.

## Relation To Phase 14-3A

Phase 14-2A only validates. Phase 14-3A can use accepted preflight results to build batch image mock execution.

## Relation To Phase 17 StoryboardAgent

Batch Preflight keeps `item_skill_type` as a first-class field so future StoryboardAgent work can reuse the shape for `shot_id`, `image_generation`, `video_generation`, and `ffmpeg_merge`.

Current Phase 14 batch video remains blocked.

## Safety Boundary

Batch Preflight does not read environment variables, does not read `.env.local`, does not print credentials, does not write files, does not call providers, and does not trigger execution.

## Phase 14-3B Reference Asset Semantics Note

Phase 14-3B adds structural validation for optional `reference_assets` on each BatchItem.

Preflight validates standard reference roles, placement values, per-item reference count, and sensitive fields. Unknown `custom_role` values remain accepted with a warning because they are free semantic text, not a fixed business enum.

`initial_max_reference_assets_per_item=4` is a temporary Phase 14-3B schema, preflight, and mock safety threshold. It is not a permanent Hermes reference asset limit.
