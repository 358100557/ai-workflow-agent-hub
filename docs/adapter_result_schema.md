# Adapter Result Schema

## 1. Design Goal

Adapter Result Schema defines a stable return shape for lower-level adapters, local wrappers, and tool bridges.

Hermes should read standard `AdapterResult` and `SafeAdapterResult` objects instead of reading raw provider results directly. This keeps adapter output predictable, separates raw execution details from UI-safe data, and gives Failure Review a consistent safe source.

## 2. Phase 13-3A Scope

Phase 13-3A only defines the protocol and examples.

- It does not connect to the real execution chain.
- It does not add a real adapter.
- It only covers `image_generation` examples.
- Batch and video are future skill types, but real-run remains blocked for them in this phase.
- Phase 12 single image real-run behavior is unchanged.
- Phase 13-1A Provider Capability Registry behavior is unchanged.
- Phase 13-2A Skill Contract behavior is unchanged.

## 3. Core Objects

The minimum schema contains these objects:

- `AdapterResult`
- `SafeAdapterResult`
- `AdapterItem`
- `AdapterError`
- `FailureReview`
- `BlockedRawFields`
- `RawResultBoundary`

## 4. AdapterResult

`AdapterResult` is the standard result returned by an adapter boundary before it is reduced into a UI-safe result.

Recommended fields:

- `schema_version`
- `adapter_id`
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
- `blocked_raw_fields`
- `raw_blocked`
- `metadata`

Recommended `status` values:

- `success`
- `failed`
- `rejected`

## 5. AdapterItem

For `image_generation`, `AdapterItem` currently allows:

- `type`
- `url`
- `mime_type`
- `aspect_ratio`
- `width`
- `height`

`AdapterItem` must not include concrete provider service names, credentials, local commands, process output, internal paths, raw payloads, request bodies, or transport headers.

## 6. SafeAdapterResult

`SafeAdapterResult` is the result shape that can enter `SkillResult`, normalized view model, and Console.

Recommended fields:

- `schema_version`
- `task_id`
- `skill_type`
- `ok`
- `status`
- `items`
- `safe_outputs`
- `warnings`
- `errors`
- `failure_review`
- `raw_blocked`

Requirements:

- Keep only safe display fields.
- Do not keep adapter-internal fields.
- Do not keep raw result.
- Do not keep concrete provider service names.
- Do not keep internal paths.
- Do not keep command-line details or process output.

## 7. AdapterError

`AdapterError` is a safe error object that can be mapped to `SkillError` and Failure Review.

Recommended fields:

- `code`
- `message`
- `safe`
- `retryable`
- `source`

Recommended `code` values:

- `ADAPTER_FAILED`
- `PROVIDER_TIMEOUT`
- `PROVIDER_REJECTED`
- `SAFE_OUTPUT_EMPTY`
- `SENSITIVE_FIELD_BLOCKED`
- `INVALID_ADAPTER_RESULT`
- `UNKNOWN_ERROR`

## 8. FailureReview

Failed adapter results must include a safe `failure_review`.

Recommended fields:

- `summary`
- `safe_reason`
- `next_action`
- `retryable`
- `error_codes`

Failure Review must not include `stdout`, `stderr`, `internal_path`, raw provider payload, request body, headers, concrete external service names, or stack traces.

## 9. BlockedRawFields

`blocked_raw_fields` records which raw fields were blocked during safe result conversion.

It may record field names only. It must not record field values.

Allowed field names include:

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

## 10. Raw Result Boundary

Raw result data can exist only inside the adapter boundary or local debugging boundary.

Raw result data must not enter:

- Console
- normalized view model
- `SkillResult.safe_outputs`
- portfolio documents
- demo documents

## 11. Relationship With Skill Contract

`AdapterResult` is the standard lower-level adapter return shape.

`SafeAdapterResult` can map into `SkillResult.safe_outputs`, `SkillResult.items`, `SkillResult.errors`, and `SkillResult.failure_review`.

`SkillResult` should not directly read internal fields from raw `AdapterResult`.

## 12. Relationship With Provider Capability Registry

Provider Capability Registry decides whether an adapter supports a capability and which limits apply.

Adapter Result Schema does not decide whether execution is allowed. It only standardizes execution results after the adapter boundary and defines the safe filtering contract.

A later Preflight Validator can use `SkillRequest` plus Provider Capability Registry before execution; Adapter Result Schema applies after an adapter returns.

## 13. Current Image Generation Examples

The Phase 13-3A examples live in `docs/examples/`:

- `adapter_result.image_generation.success.json`
- `adapter_result.image_generation.failed.json`
- `safe_adapter_result.image_generation.success.json`
- `safe_adapter_result.image_generation.failed.json`

## 14. Safety Boundaries

- `safe_outputs` is the only image result surface allowed to enter UI.
- Raw result must not enter UI.
- Failed results must be safe.
- `blocked_raw_fields` records field names only, never values.
- Examples must not contain real brands, concrete provider service names, credentials, or internal paths.

## 15. Relation to Preflight Validator

Preflight Validator runs before Adapter Result Schema is involved.

Preflight decides whether execution may start. Adapter Result Schema only standardizes the result after an adapter boundary returns.

## 16. Covered by Phase 13 Regression

Phase 13 regression validates adapter result and safe adapter result examples for success and failure.

Future adapter changes should preserve raw result isolation, safe outputs, safe failure review, and sensitive-field blocking.

## 17. Phase 13V Video Safe Result Extension

Phase 13V-3A reserves video safe adapter result shapes for preview, status query, future success, and future failure.

These video examples remain protocol-only and do not add a real video adapter or enable video real-run.
