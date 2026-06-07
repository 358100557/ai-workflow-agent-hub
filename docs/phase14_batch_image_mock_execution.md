# Phase 14 Batch Image Mock Execution

## Design Goal

Phase 14-3A validates the batch image execution shape without calling a provider or generating real images.

It proves that a batch image task can move from BatchTask, through Batch Preflight, into mock item execution, item safe results, batch safe result aggregation, partial success, failed item review, and regression checks.

## Current Scope

- Mock execution only.
- No real execution.
- No provider call.
- No batch video.
- No automatic retry.
- No StoryboardAgent.
- No Console UI change.

## Mock Execution Flow

The mock flow is:

1. BatchTask
2. `validateBatchPreflight`
3. Build mock execution plan
4. Run mock items
5. Build item safe results
6. Build batch safe result
7. Build failed item `failure_review`
8. Produce `success`, `partial_success`, or `failed`

## MockBatchExecutionPlan

The mock execution plan contains:

- `schema_version`
- `batch_id`
- `mode=mock`
- `total_items`
- `planned_items`
- `initial_max_batch_items`
- `limit_scope`
- `manual_gate_confirmed`
- `preflight_status`
- `real_run_blocked=true`
- `provider_called=false`

The plan is descriptive only. It does not call a provider or a real image executor.

## MockBatchItemResult

Each mock item result contains:

- `schema_version`
- `item_id`
- `item_index`
- `item_skill_type`
- `status`: `success` or `failed`
- `output_count`
- `aspect_ratio`
- `safe_outputs`
- `failure_review`
- `raw_blocked`

Successful items use `safe://` placeholder image links. Failed items contain a safe `failure_review`.

## MockBatchSafeResult

The batch safe result contains:

- `schema_version`
- `batch_id`
- `ok`
- `status`: `success`, `partial_success`, or `failed`
- `total_items`
- `success_count`
- `failed_count`
- `safe_outputs.images[]`
- `failed_items[]`
- `raw_blocked`

## Partial Success Rules

When some items succeed and some items fail, the batch status is `partial_success`.

Successful item outputs are preserved in `safe_outputs.images[]`. Failed items are collected in `failed_items[]` with safe review information. A single failed item must not discard the successful outputs from the rest of the batch.

## Failed Item Review

Each failed item includes safe review fields:

- `summary`
- `safe_reason`
- `next_action`
- `retryable`
- `error_codes`

Failed item review must not include provider details, credentials, console streams, internal paths, raw payloads, request bodies, or headers.

## Relation To Phase 14-4A

Phase 14-3A only proves the mock execution and safe result shape. Phase 14-4A may enter controlled batch image real-run, but it must keep Manual Gate, Batch Preflight, safe outputs, failed item review, and partial success handling.

## Relation To Phase 17 StoryboardAgent

The batch item structure can later be reused by StoryboardAgent for shot-level execution and partial rerun. Phase 14-3A does not implement StoryboardAgent.

## initial_max_batch_items

`initial_max_batch_items=4` is a temporary Phase 14 MVP, preview, mock, and first controlled real-run safety threshold.

It is not a permanent Hermes batch limit and must not be described as the maximum number of images Hermes can generate.

After Phase 15 introduces cost guard, concurrency limit, failure handling, and history tracking, this threshold can be configured as 8, 12, 20+, or another value based on provider capability and business need.

## Safety Boundary

The mock executor does not read environment variables, does not read `.env.local`, does not call providers, does not call a real image executor, does not write files, and does not trigger real generation.

## Phase 14-3B Reference Asset Semantics Note

Phase 14-3B keeps mock execution pure while adding optional `reference_summary` to mock item results.

`reference_summary` records reference count, standard roles, custom role count, layout constraint presence, and postprocess policy presence. It does not store raw reference files, local paths, provider payloads, or credentials.
