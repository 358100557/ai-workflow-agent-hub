# Phase 14-4A Controlled Batch Image Real-run

## Design Goal

Phase 14-4A performs the first controlled batch image real-run for Hermes.

The goal is to verify that a `batch_image_generation` task can pass Batch Preflight, execute image items one by one, write item safe results, and aggregate a batch safe result with `success`, `partial_success`, or `failed` status.

## Current Scope

- Batch `image_generation` only.
- First controlled real-run only.
- Sequential item-by-item execution.
- No batch video.
- No automatic retry.
- No multi-provider fallback.
- No StoryboardAgent.
- No Console UI change.

## User Count And Stage Safety Threshold

Image count should be user-configurable in the long term.

Provider Capability, Preflight, and Cost Guard should decide the executable range. `initial_max_batch_items=4` is only a temporary Phase 14 MVP, preview, mock, and first controlled real-run safety threshold.

It is not a permanent Hermes batch limit. It must not be described as the maximum number of images Hermes can generate.

After Phase 15 adds cost guard, concurrency limit, failure handling, and history tracking, the configured batch limit can become 8, 12, 20+, or another value based on provider capability, user need, business scenario, and cost strategy.

## Reference Asset Semantics Compatibility

Batch items may carry:

- `reference_intent`
- `reference_assets`
- `standard_role`
- `custom_role`
- `preserve`
- `allow_change`
- `layout_constraints`
- `reference_policy`

If the current real-run adapter does not fully support multi-reference semantics, this phase preserves those fields in the batch task and item safe summary. It does not fabricate provider support.

Reference semantics can be safely folded into prompt summary text for the controlled real-run. Raw reference payloads and internal paths are not written.

## Execution Flow

```text
BatchTask
  -> validateBatchPreflight
  -> build controlled batch execution plan
  -> item-by-item single image real-run
  -> item safe result
  -> item failure_review if failed
  -> batch safe result
  -> status summary
```

## Controlled Real-run Limits

Current stage limits:

- `initial_max_batch_items=4`
- `output_count=1` for each item
- `item_skill_type=image_generation`
- `aspect_ratio=9:16`
- Manual Gate confirmed
- Batch Preflight accepted
- `concurrency_limit=1`
- `allow_auto_retry=false`
- `allow_batch_video=false`

## Batch Safe Result

The batch safe result contains:

- `batch_id`
- `ok`
- `status`: `success`, `partial_success`, or `failed`
- `total_items`
- `success_count`
- `failed_count`
- `safe_outputs.images[]`
- `failed_items[]`
- `raw_blocked=true`

## Item Safe Result

Each item safe result contains:

- `item_id`
- `item_index`
- `item_skill_type`
- `status`
- `safe_outputs.images[]`
- `reference_summary`
- `failure_review`
- `raw_blocked=true`

## Partial Success Rule

Successful item outputs are kept even if another item fails.

Failed items are listed in `failed_items` and keep a safe `failure_review`. The batch does not discard successful outputs because one item failed.

This phase does not auto retry. Phase 14-5A can improve real-run result reconciliation, failed item review, and rerun planning.

## Safety Boundary

- Raw result files are not written to the batch output directory.
- Raw provider payload does not enter the UI.
- Credentials do not enter results.
- Runtime stdout, stderr, internal paths, request bodies, and headers do not enter results.
- UI does not call providers directly.
- Batch video remains blocked.

## Relation To Phase 14-5A

Phase 14-4A completes the first controlled batch image real-run.

Phase 14-5A can organize real-run result reconciliation, failed item review, and controlled rerun planning without changing the safety boundary.
