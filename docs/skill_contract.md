# Skill Contract

## 1. Design Goal

Skill Contract defines a stable shape for Hermes skill requests, previews, execution results, safe outputs, and failure reviews.

The contract prevents future skill types from inventing incompatible request or result structures. Image generation, video generation, batch generation, copywriting, and asset analysis can later share the same protocol surface while keeping their own domain-specific inputs inside `input` and safe results inside `safe_outputs`.

## 2. Phase 13-2A Scope

Phase 13-2A only defines the protocol and examples.

- It does not connect to the real execution chain.
- It does not add a real skill executor.
- It only provides `image_generation` examples.
- Batch and video are future skill types, but real-run remains blocked for them in this phase.
- Phase 12 single image real-run behavior is unchanged.
- Phase 13-1A Provider Capability Registry behavior is unchanged.

## 3. Core Objects

The minimum contract contains these objects:

- `SkillRequest`
- `SkillPreview`
- `SkillResult`
- `SkillError`
- `SkillExecutionMode`
- `SafeOutputs`
- `FailureReview`

## 4. SkillExecutionMode

`SkillExecutionMode` has two values:

- `dry_run`: validates and previews without real execution.
- `real_run`: performs real execution only after Manual Gate is confirmed.

`real_run` must always require `manual_gate.confirmed = true`.

## 5. SkillRequest

`SkillRequest` is the request object used before preview or execution.

Recommended fields:

- `contract_version`: contract version, such as `13-2A`.
- `task_id`: stable task identifier.
- `skill_type`: skill type, such as `image_generation`.
- `mode`: `dry_run` or `real_run`.
- `manual_gate.required`: whether Manual Gate is required.
- `manual_gate.confirmed`: whether the user has confirmed execution.
- `input.prompt`: user-facing generation prompt.
- `input.aspect_ratio`: requested aspect ratio.
- `input.output_count`: requested output count.
- `input.reference_images`: safe reference image descriptors.
- `constraints.allow_batch`: whether batch is allowed.
- `constraints.allow_video`: whether video is allowed.
- `constraints.max_output_count`: maximum allowed output count.
- `provider_policy.selection_mode`: how adapter selection is controlled.
- `provider_policy.ui_direct_provider`: whether UI may call or select provider directly.
- `safety.requires_safe_outputs`: whether UI output must use safe outputs only.
- `safety.expose_raw_result`: whether raw result exposure is allowed.
- `metadata.created_by`: safe creator label.

## 6. SkillPreview

`SkillPreview` is used for Apply Preview and Manual Gate presentation. It must not trigger real execution.

Recommended fields:

- `contract_version`
- `task_id`
- `skill_type`
- `mode`
- `preview_status`
- `summary`
- `planned_steps`
- `estimated_outputs`
- `manual_gate_required`
- `blocked_reasons`
- `warnings`

## 7. SkillResult

`SkillResult` is returned after a skill finishes, fails, or is rejected.

Recommended fields:

- `contract_version`
- `task_id`
- `skill_type`
- `mode`
- `ok`
- `status`
- `items`
- `safe_outputs`
- `warnings`
- `errors`
- `failure_review`
- `raw_blocked`

Recommended `status` values:

- `waiting_manual_gate`
- `confirmed`
- `running`
- `success`
- `failed`
- `rejected`

## 8. SkillError

`SkillError` is a safe error object for UI and failure review.

Recommended fields:

- `code`
- `message`
- `safe`
- `retryable`
- `source`

Recommended `code` values:

- `MANUAL_GATE_NOT_CONFIRMED`
- `OUTPUT_COUNT_EXCEEDED`
- `BATCH_REAL_RUN_BLOCKED`
- `VIDEO_REAL_RUN_BLOCKED`
- `PROVIDER_NOT_CAPABLE`
- `ADAPTER_FAILED`
- `SAFE_OUTPUT_EMPTY`
- `SENSITIVE_FIELD_BLOCKED`
- `UNKNOWN_ERROR`

## 9. SafeOutputs

For `image_generation`, `safe_outputs` currently allows only safe image descriptors:

- `safe_outputs.images[].url`
- `safe_outputs.images[].mime_type`
- `safe_outputs.images[].aspect_ratio`
- `safe_outputs.images[].width`
- `safe_outputs.images[].height`

`safe_outputs` must not include:

- `provider`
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

## 10. FailureReview

Failed results must include a safe `failure_review`.

Recommended fields:

- `summary`
- `safe_reason`
- `next_action`
- `retryable`
- `error_codes`

Failure review must not include `stdout`, `stderr`, `internal_path`, `raw_payload`, provider payloads, or stack traces.

## 11. Relationship With Provider Capability Registry

Provider Capability Registry answers whether a provider or adapter has the capability and what limits apply.

Skill Contract answers how skill requests, previews, results, errors, safe outputs, and failure reviews are represented.

A later Preflight Validator can read both `SkillRequest` and Provider Capability Registry to decide whether an execution request is allowed before a real-run path is reached.

## 12. Current Image Generation Examples

The Phase 13-2A examples live in `docs/examples/`:

- `skill_request.image_generation.json`
- `skill_preview.image_generation.json`
- `skill_result.image_generation.success.json`
- `skill_result.image_generation.failed.json`

## 13. Safety Boundaries

- `real_run` requires `manual_gate.confirmed = true`.
- Current `output_count` maximum is `1`.
- Batch and video remain blocked for real-run.
- UI must not call providers directly.
- Raw result must not enter UI.
- Only `safe_outputs` can enter Console and normalized view model display.

## 14. Relation to Adapter Result Schema

Adapter Result Schema describes the standard return shape from lower-level adapters.

`SafeAdapterResult` can be mapped into `SkillResult.safe_outputs`, `SkillResult.items`, `SkillResult.errors`, and `SkillResult.failure_review`.

`SkillResult` must not read or expose raw adapter result fields directly. Raw data remains behind the adapter boundary, and only safe display fields can move upward into the Skill Contract and Console view model.

## 15. Relation to Preflight Validator

Preflight Validator reads `SkillRequest` before execution and decides whether a real-run request is allowed.

It checks Manual Gate, mode, output count, constraints, provider policy, safe output requirements, and sensitive-field boundaries before any adapter result can exist.

## 16. Covered by Phase 13 Regression

Phase 13 regression validates the image generation SkillRequest, SkillPreview, SkillResult success, and SkillResult failure examples.

Future skill additions should add matching examples and keep Manual Gate, safe outputs, and sensitive-field safety intact.

## 17. Phase 13V Video Preview Result Extension

Phase 13V-3A reserves `video_generation` preview result and safe status placeholder shapes for single-video tasks.

These shapes do not change the current image-generation contract and do not enable video real-run.
