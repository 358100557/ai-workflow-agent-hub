# Phase 14 Batch Image Schema

## Design Goal

Phase 14 connects Hermes to a real business batch image generation workflow.

Phase 14-1A only defines the minimum stable batch image task schema, batch item schema, and safe preview structure. It does not trigger real execution, call a provider, or open batch video.

## Current Scope

- Define batch schema.
- Define batch item schema.
- Define safe batch preview.
- Require Manual Gate before controlled execution.
- Keep all provider execution out of this phase.
- Keep batch video and StoryboardAgent out of this phase.

## BatchTask Core Object

The minimum `BatchTask` object should include:

- `schema_version`
- `batch_id`
- `task_type`
- `title`
- `short_task_summary`
- `mode`
- `manual_gate`
- `batch_status`
- `batch_constraints`
- `items`
- `estimated_outputs`
- `safe_preview`
- `warnings`
- `blocked_reasons`

`task_type` is `batch_image_generation` for Phase 14 image work.

## BatchItem Core Object

Each batch item should include:

- `item_id`
- `item_index`
- `item_skill_type`
- `item_status`
- `prompt`
- `aspect_ratio`
- `output_count`
- `reference_images`
- `constraints`
- `safe_outputs`
- `failure_review`

The first Phase 14 batch image path should use one output per item. Failed items should preserve `failure_review` later, without exposing raw provider data.

## item_skill_type Design Principle

Phase 14-1A only allows:

- `image_generation`

The schema still reserves future item types:

- `video_generation`
- `ffmpeg_merge`
- `storyboard_shot`

If a future preview contains `item_skill_type=video_generation`, the preview layer can recognize the type name, but later preflight must block it until a separate batch video phase is explicitly opened.

## Batch Preview Fields

The preview result should include:

- `preview_status`
- `manual_gate_required`
- `total_items`
- `estimated_success_outputs`
- `estimated_image_count`
- `aspect_ratios`
- `planned_steps`
- `blocked_reasons`
- `warnings`

Preview shows the planned batch only. It does not submit work.

## Manual Gate

Batch tasks must set:

- `manual_gate.required=true`
- `manual_gate.confirmed=false` in preview

Before any future real execution, `manual_gate.confirmed=true` must be present and validated by controlled preflight.

## Batch Constraints

Phase 14-1A uses an initial MVP safety limit for preview, mock, and first controlled real-run planning:

- `initial_max_batch_items=4`
- each item `output_count=1`
- `allow_batch_video=false`
- `allow_auto_retry=false`
- `allow_multi_provider=false`
- `ui_direct_provider=false`
- `expose_raw_result=false`

`initial_max_batch_items=4` is not a permanent Hermes business limit. It is only the Phase 14 initial MVP, preview, mock, and first controlled real-run safety test limit.

After Phase 15 adds cost guard, concurrency limit, failure handling, and history tracking, the batch limit can be adjusted to 8, 12, 20+, or another configured value depending on business scenario and operating risk.

These constraints keep Phase 14-1A focused on controlled batch image planning without claiming that Hermes can only generate four images.

## Safe Preview

Safe preview only contains:

- task plan
- item list
- estimated output count
- Manual Gate requirement
- warnings
- blocked reasons

Safe preview must not include raw result, provider execution details, credentials, request payload, response payload, stdout, stderr, headers, or internal paths.

## Relation To Phase 13 And 13V

Phase 14 inherits:

- Skill Contract
- Adapter Result Schema
- Preflight
- Safe Outputs
- Regression checks
- Console UI lightweight display

Phase 14 does not inherit or open batch video from Phase 13V. Video work remains single-video only until a later explicitly scoped phase.

## Relation To Phase 17 StoryboardAgent

Batch schema reserves `item_skill_type`, `item_status`, `safe_outputs`, and `failure_review` so future StoryboardAgent work can reuse the shape for `shot_id` and partial rerun planning.

Phase 14-1A does not implement StoryboardAgent.

## Change Impact Checklist

- task schema: Documented example schema only; production task schema is not modified.
- workflow engine: Not touched.
- provider registry: Not touched.
- provider adapter: Not touched.
- dry-run path: Not changed.
- real-run path: Not changed; no real execution is triggered.
- apply preview: Not changed in code; this phase defines batch preview examples.
- manual gate: Documented as required for future batch execution.
- result artifacts: No existing result artifacts are modified.
- adapter_result: Not touched.
- execution_plan: Not touched.
- frontend API contract: Not changed.
- frontend state / UI flow: Not touched.
- Feishu notification: Not touched.
- file output structure: Adds docs/examples and a verifier script only.
- logs / error reporting: Not changed.
- data compatibility / migration: No migration required.
- existing sample tasks: Not modified.
- tests / smoke checks: `verify_phase14_batch_image_schema.js` validates the new examples and safety constraints.

## Phase 14-3B Reference Asset Semantics Note

Phase 14-3B extends BatchItem examples with optional `reference_intent`, `reference_assets`, `layout_constraints`, `reference_policy`, `postprocess_policy`, `asset_metadata`, `naming_policy`, `archive_policy`, and `delivery_format`.

These fields stabilize multi-reference business semantics for later adapter mapping. They do not trigger provider calls or real post-processing in Phase 14-3B.
