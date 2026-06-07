# Phase 14-5C Mapped Result Reconciliation

## Design Goal

Phase 14-5C uses the Phase 14-5B safe output mapper to reconcile the existing Phase 14-4A controlled batch image real-run safe artifacts. The goal is to decide whether already-saved safe artifacts contain image outputs that can now be mapped, and to produce controlled rerun readiness without calling any provider again.

This phase does not rerun the batch. It does not retry. It does not submit, create, or generate new tasks.

## Current Stage Scope

- Read existing safe artifacts only.
- Run mapped reconciliation only.
- Generate controlled rerun readiness only.
- Do not call a provider.
- Do not retry.
- Do not modify the real execution path.
- Do not modify Console UI.
- Do not open batch video.

## Input Artifacts

The reconciliation reads the existing safe artifacts from `hermes_console/data/batch_real_runs/batch_image_demo_001/`:

- `batch_task.json`
- `safe_result.json`
- `safe_adapter_result.json`
- `status.json`
- `items/item_001/safe_result.json`
- `items/item_002/safe_result.json`
- `items/item_003/safe_result.json`
- `items/item_004/safe_result.json`
- item `failure_review.json` files
- `failed_item_review.json`
- `result_reconciliation.json`
- `provider_output_diagnosis.json`
- `rerun_plan.json`

Only safe artifacts are read. Raw result and raw status files remain blocked.

## Mapped Reconciliation Rules

For each item, Hermes calls `batchImageSafeOutputMapper.mapItemSafeImageOutputs` on the item safe artifact and other existing safe artifact shapes that are already part of the batch result.

If an existing safe artifact maps to at least one image, the item becomes `mapped_success`.

If no safe image can be mapped, the item remains `mapped_empty_output`.

The reconciliation does not fabricate image links. It does not read raw result, raw payload, stdout, stderr, headers, request body, or internal path fields.

## Batch Reconciliation Rules

The batch reconciliation summarizes:

- `total_items`
- `mapped_success_count`
- `mapped_failed_count`
- `mapped_safe_outputs.images[]`
- `mapped_failed_items[]`
- `mapped_status`: `success`, `partial_success`, or `failed`
- `raw_blocked=true`

When all items still have no mapped image output, the mapped status remains `failed`.

## Controlled Rerun Readiness

This phase only produces a readiness decision. It does not run the rerun.

Readiness includes:

- `rerun_recommended`
- `rerun_allowed_now`
- `rerun_scope`
- `prerequisites`
- `blockers`
- `safety_checks_required`
- `reason`

For the current Phase 14-4A artifacts, no safe images are mapped. That means the mapper is installed, but existing artifacts still cannot be reconciled into success. A controlled rerun may be useful later, but it requires operator confirmation and a new provider call, so it is not allowed automatically.

Current readiness:

- `rerun_recommended=true`
- `rerun_allowed_now=false`
- `rerun_scope=item_only_after_mapping_fix_and_operator_confirmation`
- blockers include manual confirmation, no auto retry, and new provider call required

## Safety Boundary

- Do not call provider.
- Do not retry.
- Do not read `.env.local`.
- Do not save raw result.
- Do not save raw status.
- Do not modify protected bridge files.
- Do not open batch video.
- Do not fabricate `safe_outputs.images`.
- Do not treat `EMPTY_OUTPUT` as success.

## Relation To Phase 14-5B

Phase 14-5B introduced `batchImageSafeOutputMapper`. Phase 14-5C applies that mapper to the existing safe artifacts and records whether the fixed mapping can recover safe image outputs from those artifacts.

## Later Phase Options

If a rerun is desired, the next step should be a controlled item-only rerun plan with manual confirmation. If no rerun is desired, Console can display the failed batch with diagnosis and readiness.

Possible next phases:

- Phase 14-5D Controlled Item-only Rerun Plan / Readiness
- Phase 14-6A Console Batch Lightweight Display

## Temporary Limits

`initial_max_batch_items=4` is a Phase 14 MVP, preview, mock, and first controlled real-run safety threshold. It is not a permanent Hermes batch limit. After Phase 15 introduces cost guard, concurrency limit, failure handling, and history tracking, the configured limit can move to 8, 12, 20+, or another value based on business context and provider capability.

`initial_max_reference_assets_per_item=4` is also a temporary reference semantics safety threshold, not a permanent reference asset limit.
