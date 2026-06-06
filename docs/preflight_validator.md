# Preflight Validator

## 1. Design Goal

Preflight Validator provides one consistent safety check before real-run starts.

It keeps Manual Gate, output count, provider capability, batch and video blocking, multi-input blocking, UI direct provider blocking, and sensitive-field scanning out of scattered executor, bridge, and adapter logic.

## 2. Phase 13-4A Scope

Phase 13-4A defines the protocol, examples, and a pure validator function.

- It does not connect to the real execution chain.
- It does not add real execution capability.
- It only covers `image_generation` examples.
- Batch and video remain blocked for real-run.
- Phase 12 single image real-run behavior is unchanged.
- Phase 13-1A Provider Capability Registry behavior is unchanged.
- Phase 13-2A Skill Contract behavior is unchanged.
- Phase 13-3A Adapter Result Schema behavior is unchanged.

## 3. Core Objects

- `PreflightInput`
- `PreflightResult`
- `PreflightReasonCode`
- `PreflightSafeMessage`
- `PreflightValidationContext`

## 4. PreflightInput

Recommended fields:

- `schema_version`
- `task_id`
- `skill_request`
- `provider_capability`
- `execution_context`
- `safety_policy`

## 5. Skill Request Source

`skill_request` should follow `docs/skill_contract.md`.

Preflight reads `skill_request.skill_type`, `skill_request.mode`, `skill_request.manual_gate`, `skill_request.input`, `skill_request.constraints`, `skill_request.provider_policy`, and `skill_request.safety`.

## 6. Provider Capability Source

`provider_capability` should come from `hermes_console/data/provider_capabilities.json`.

Preflight reads capability flags, limits, and safety flags as read-only validation input.

## 7. Execution Context

Recommended fields:

- `requested_mode`
- `requested_skill_type`
- `requested_output_count`
- `requested_aspect_ratio`
- `has_multiple_prompts`
- `has_multiple_models`
- `has_multiple_providers`
- `is_batch_request`
- `is_video_request`

## 8. Safety Policy

Recommended fields:

- `require_manual_gate`
- `max_output_count`
- `allow_batch_real_run`
- `allow_video_real_run`
- `allow_ui_direct_provider`
- `block_sensitive_fields`

## 9. PreflightResult

Recommended fields:

- `schema_version`
- `ok`
- `status`
- `safe_to_execute`
- `reason_codes`
- `safe_message`
- `warnings`
- `sanitized_summary`

`status` values:

- `accepted`
- `rejected`

## 10. Reason Codes

- `ACCEPTED`
- `MANUAL_GATE_NOT_CONFIRMED`
- `REAL_RUN_NOT_ALLOWED`
- `SKILL_NOT_SUPPORTED`
- `PROVIDER_NOT_CAPABLE`
- `OUTPUT_COUNT_EXCEEDED`
- `BATCH_REAL_RUN_BLOCKED`
- `VIDEO_REAL_RUN_BLOCKED`
- `MULTI_PROMPT_BLOCKED`
- `MULTI_MODEL_BLOCKED`
- `MULTI_PROVIDER_BLOCKED`
- `SENSITIVE_FIELD_BLOCKED`
- `UI_DIRECT_PROVIDER_BLOCKED`
- `INVALID_ASPECT_RATIO`
- `INVALID_TASK_SCHEMA`
- `UNKNOWN_ERROR`

## 11. Accepted Conditions

Current `image_generation` real-run is accepted only when:

- `skill_type = image_generation`
- `mode = real_run`
- `manual_gate.required = true`
- `manual_gate.confirmed = true`
- `provider_capability.capabilities.image_generation = true`
- `provider_capability.capabilities.real_run = true`
- `provider_capability.capabilities.output_count = true`
- `output_count = 1`
- `output_count <= limits.max_output_count`
- `constraints.allow_batch = false`
- `constraints.allow_video = false`
- `provider_policy.ui_direct_provider = false`
- `safety.requires_safe_outputs = true`
- `safety.expose_raw_result = false`
- request is not batch
- request is not video
- request is not multi-prompt
- request is not multi-model
- request is not multi-provider
- request has no sensitive fields

## 12. Rejected Conditions

- Manual Gate not confirmed: `MANUAL_GATE_NOT_CONFIRMED`
- output count exceeds limit: `OUTPUT_COUNT_EXCEEDED`
- batch real-run request: `BATCH_REAL_RUN_BLOCKED`
- video real-run request: `VIDEO_REAL_RUN_BLOCKED`
- provider capability mismatch: `PROVIDER_NOT_CAPABLE`
- UI direct provider request: `UI_DIRECT_PROVIDER_BLOCKED`
- multiple prompts: `MULTI_PROMPT_BLOCKED`
- multiple models: `MULTI_MODEL_BLOCKED`
- multiple providers: `MULTI_PROVIDER_BLOCKED`
- sensitive field key found: `SENSITIVE_FIELD_BLOCKED`

## 13. Safe Message Rules

Rejected messages must be safe.

They must not expose:

- concrete provider service names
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
- stack traces

## 14. Relationship With Provider Capability Registry

Preflight reads provider capabilities to decide whether `image_generation`, `real_run`, `output_count`, and `aspect_ratio` are supported.

It does not modify the registry and does not trigger execution.

## 15. Relationship With Skill Contract

Preflight reads `SkillRequest` to validate Manual Gate, mode, output count, constraints, provider policy, and safety requirements.

## 16. Relationship With Adapter Result Schema

Preflight happens before `AdapterResult`.

It decides whether execution may start. It does not process adapter output; Adapter Result Schema handles the post-execution result shape.

## 17. Current Boundary

- Batch real-run remains blocked.
- Video real-run remains blocked.
- Multi-provider requests remain blocked.
- UI direct provider calls remain blocked.
- Raw result does not enter UI.

## 18. Covered by Phase 13 Regression

Phase 13 regression validates accepted and rejected preflight cases for Manual Gate, output count, batch, video, sensitive fields, and provider capability.

Future execution entry points should pass these checks before reaching any real-run path.

## 19. Phase 13V-2A Video Dry-run Boundary

Phase 13V-2A adds a controlled `video_generation` dry-run and preview preflight branch for single-video `text_to_video` and `image_to_video` requests.

Accepted video dry-run returns `VIDEO_DRY_RUN_ACCEPTED` with `safe_to_execute = false`. Video real-run remains rejected with `VIDEO_REAL_RUN_BLOCKED`, and batch video remains rejected with `BATCH_VIDEO_BLOCKED`.

This branch is pure validation only. It does not read credentials, call external APIs, submit video tasks, or modify files.
