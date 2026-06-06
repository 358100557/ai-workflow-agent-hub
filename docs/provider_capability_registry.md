# Provider Capability Registry

## 1. Design Goal

Provider Capability Registry records what each provider or adapter can do, what limits it has, and which safety boundaries must remain enforced.

The goal is to keep capability decisions in one readable place instead of spreading conditional checks across workflow, Console, and adapter code. Future phases can use this registry as an input for Skill Contract, Adapter Result Schema, and Preflight Validator work.

## 2. Phase 13-1A Scope

Phase 13-1A is read-only planning and validation.

- Register only the current local batch image tool adapter.
- Do not add a new real provider.
- Do not expose provider selection in the Console.
- Do not enable batch real-run.
- Do not enable video real-run.
- Do not change the Phase 12 single image real-run chain.
- Do not change workflow, provider, Feishu, or task schema.

## 3. Registry Fields

- `provider_id`: stable registry identifier.
- `display_name`: human-readable adapter label.
- `enabled`: whether the adapter is available for registry-aware validation.
- `capabilities`: supported capability flags.
- `limits`: hard limits for safe preflight.
- `safety`: required safety boundaries.
- `notes`: short implementation notes for maintainers.

## 4. Capability Fields

`capabilities` should describe only what the adapter can support under current safety rules.

- `image_generation`
- `video_generation`
- `text_generation`
- `reference_image`
- `multi_prompt`
- `batch`
- `aspect_ratio`
- `output_count`
- `real_run`
- `dry_run`

## 5. Limit Fields

`limits` defines boundaries that later validators can enforce before execution.

- `allowed_aspect_ratios`
- `max_output_count`
- `max_prompt_length`

For Phase 13-1A, `max_output_count` must remain `1`.

## 6. Safety Fields

`safety` records mandatory boundaries for UI and execution planning.

- `requires_manual_gate`
- `ui_direct_call_allowed`
- `expose_raw_result`
- `allow_batch_real_run`
- `allow_video_real_run`

For Phase 13-1A, Manual Gate remains required, Console direct calls remain disabled, raw result exposure remains disabled, and batch or video real-run remains blocked.

## 7. Relationship With Phase 12

Phase 12 completed the safe single image real-run path and Console display loop.

Phase 13-1A does not change that behavior. It only makes the current adapter capability boundary explicit and machine-checkable. The registry can later support preflight validation and adapter contract work, but it is not an execution switch in this phase.

## 8. Current Conclusion

The initial registry should contain one enabled adapter:

- `local_batch_image_tool_adapter`

It supports controlled single image real-run with Manual Gate. It does not enable batch, video, multi-prompt, or Console direct provider selection.

## 9. Relation to Skill Contract

Provider Capability Registry describes whether an adapter is capable of a task and which limits must be enforced.

Skill Contract describes how a skill request, preview, result, safe output, and failure review should be shaped.

A later Preflight Validator can combine both inputs: it can read a `SkillRequest`, compare it with the registry limits and safety flags, and decide whether execution is allowed before any real-run path is reached.

## 10. Relation to Preflight Validator

Preflight Validator reads Provider Capability Registry before execution and checks whether the selected adapter supports the requested skill type, mode, output count, aspect ratio, and safety flags.

The registry remains read-only. Preflight uses it as validation input, not as an execution switch.

## 11. Covered by Phase 13 Regression

Phase 13 regression runs the provider capability verifier together with Skill Contract, Adapter Result Schema, and Preflight Validator checks.

Any future provider or adapter change should update this registry and pass the unified regression before it is considered stable.
