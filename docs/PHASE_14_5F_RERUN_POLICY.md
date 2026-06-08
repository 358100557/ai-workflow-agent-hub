# Phase 14-5F Rerun Policy

## Goal

Phase 14-5F adds data-level failed item rerun policy and partial success merge behavior on top of Phase 14-5E batch stability.

This phase helps Hermes identify failed items, classify retryability, preserve unknown failures for human review, model `failed_only` / `selected_items` rerun intent, and merge rerun results without overwriting original successful items.

Phase 14-5F does not implement a full queue system, a UI rerun button, Workflow DAG, provider architecture changes, video, audio, frame extraction, shot analysis, or a full Creative Intent Layer.

## Current State From Phase 14-5E

Phase 14-5E already added:

- `batch_status`
- `item_status`
- `partial_success`
- `running_count`
- item-level `error`
- item-level `semantic_summary`
- `safe_outputs.assets`
- `output_assets`
- Console-safe batch fixtures and recent task compatibility

Phase 14-5F keeps those fields compatible and additively reserves rerun policy fields.

## Rerun Policy Concepts

Phase 14-5F introduces:

- `failed_item_ids`: item ids derived from failed item status.
- `retryable_items`: failed item ids that may be automatically rerun.
- `non_retryable_items`: failed item ids explicitly unsafe or invalid for automatic rerun.
- `manual_review_items`: failed item ids that require human judgment before rerun.
- `rerun_policy`: supported rerun modes and guardrails.
- `retry_count`: number of rerun attempts for an item.
- `last_error`: most recent relevant safe error context.
- `retry_history`: optional stable history of initial failure and rerun outcomes.
- `rerun_merge`: safe merge audit metadata.

Legacy `failed_items` remains an object list for compatibility. `failed_item_ids` is the lightweight id list for summary and rerun selection.

## Retryable vs Non-Retryable vs Manual Review Rules

Clearly retryable:

- `timeout`
- `provider_timeout`
- `provider_running_timeout`
- `temporary_network_error`
- `network_error`
- `queued_too_long`
- `processing_timeout`
- `rate_limited`
- `server_error`

Clearly non-retryable:

- `invalid_prompt`
- `missing_reference`
- `invalid_api_key`
- `unauthorized`
- `unsupported_size`
- `empty_input`
- `bad_request`
- `content_policy_rejected`

Manual review required:

- `unknown`
- `unexpected_response`
- `unclassified_error`
- `missing_raw_status`
- `empty_error`
- `schema_mismatch`
- `adapter_unexpected_state`

If `error.retryable === true`, the item may enter `retryable_items`. If `error.retryable === false`, the item is never auto-rerun. If no reliable classification exists, the item enters `manual_review_items`.

Running-like statuses such as `queued`, `pending`, `processing`, and `running` do not enter `failed_items`, `retryable_items`, or `manual_review_items`.

## Unknown Error Default Policy

Unknown or unclassified errors must not be automatically retried.

Default safe error shape:

```json
{
  "error": {
    "message": "unknown provider response",
    "raw_status": "unknown",
    "retryable": false,
    "retry_decision": "manual_review_required",
    "rerun_allowed_automatically": false
  }
}
```

Reason:

Unknown errors may indicate invalid inputs, missing assets, provider-side schema changes, content policy rejection, adapter bugs, unexpected response formats, or other unsafe states.

Automatically retrying unknown errors may waste API cost, repeat invalid requests, trigger provider limits, or amplify unexpected failures.

Therefore, unknown errors must not be automatically retried. They may be manually selected for rerun later after human review.

## Failed Items / Retryable Items / Manual Review Items Schema

Batch-level summary:

```json
{
  "batch_id": "batch_001",
  "batch_status": "partial_success",
  "total_items": 3,
  "success_count": 2,
  "failed_count": 1,
  "running_count": 0,
  "failed_item_ids": ["item_002"],
  "retryable_items": ["item_002"],
  "non_retryable_items": [],
  "manual_review_items": []
}
```

Legacy-compatible failed item entry:

```json
{
  "item_id": "item_002",
  "item_status": "failed",
  "status": "failed",
  "error": {
    "message": "provider timeout",
    "raw_status": "provider_timeout",
    "retryable": true,
    "retry_decision": "auto_retry_allowed",
    "rerun_allowed_automatically": true
  },
  "retryable": true,
  "retry_decision": "auto_retry_allowed",
  "rerun_allowed_automatically": true,
  "retry_count": 0
}
```

## Partial Success Merge Policy

Safe merge rules:

- Original successful items must be preserved.
- Only items selected for rerun may be updated.
- `failed_only` mode only reruns items in `retryable_items`.
- `manual_review_items` are excluded from `failed_only`.
- `selected_items` can include a manual-review item only when manual review is explicitly confirmed.
- Rerun output must not replace the entire original batch.
- After merge, `success_count`, `failed_count`, `running_count`, `total_items`, and `batch_status` are recalculated.
- Rerun success changes the item to `success`.
- Rerun failure keeps the item `failed` and increments retry metadata.
- `semantic_summary` and `item_input` are preserved if the rerun result does not provide replacements.

## Retry Metadata

Phase 14-5F supports:

```json
{
  "retry_count": 1,
  "last_error": {
    "message": "provider timeout",
    "raw_status": "provider_timeout",
    "retryable": true,
    "retry_decision": "auto_retry_allowed",
    "rerun_allowed_automatically": true
  },
  "last_rerun_at": "2026-06-08T11:20:00.000Z",
  "retry_history": [
    {
      "attempt": 1,
      "status": "failed",
      "message": "provider timeout",
      "raw_status": "provider_timeout",
      "retryable": true
    },
    {
      "attempt": 2,
      "status": "success",
      "created_at": "2026-06-08T11:20:00.000Z"
    }
  ]
}
```

`retry_count` defaults to `0`. After a rerun, it increments by one. Unknown error `last_error` must retain `retry_decision = "manual_review_required"`.

## Compatibility Notes

- Existing `status`, `batch_status`, `item_status`, `failed_items`, `safe_outputs.images`, `safe_outputs.assets`, `output_assets`, `error`, `failure_review`, `semantic_summary`, and `raw_blocked` remain compatible.
- `failed_item_ids`, `retryable_items`, `non_retryable_items`, `manual_review_items`, `rerun_policy`, `retry_count`, `last_error`, `retry_history`, and `rerun_merge` are additive.
- `failed_items` remains an object list; `failed_item_ids` provides the id-only summary.
- Console layout is not changed.
- Provider core call logic is not changed.
- Dry-run and real-run switch semantics are not changed.
- No new dependency is introduced.

## Regression Validation

Status: Phase 14-5F targeted validation passed.

Passed:

- `python scripts/verify_phase_14_5e_batch_stability.py`
- `python scripts/verify_phase_14_5f_rerun_policy.py`
- `python -m py_compile scripts/verify_phase_14_5e_batch_stability.py scripts/verify_phase_14_5f_rerun_policy.py`
- `node --check scripts/batchRerunPolicy.js`
- `node --check scripts/batchImageSafeOutputMapper.js`
- `node --check scripts/mockBatchImageExecutor.js`
- `node --check scripts/run_phase14_batch_image_real_run.js`
- `node scripts/verify_phase14_batch_mock_execution.js`
- `node scripts/verify_phase14_provider_output_mapping_fix.js`
- `node scripts/verify_phase14_batch_preflight.js`
- `node scripts/verify_console_lightweight_display.js`

Checked broader historical scripts:

- `scripts/verify_v2_1_business_pilot.py`: not present in this workspace.
- `python scripts/verify_v2_1_business_pilot_1.py`: blocked by missing `data/business_pilot/business_pilot_1/assets`.
- `python scripts/verify_v2_1_demo_fixture.py`: blocked by historical `Console UI token missing: Generate Apply Preview`.

The broader blocked checks are unrelated to Phase 14-5F rerun policy fields and were not fixed in this phase.

## Change Impact Checklist

- task schema: Additive result / adapter_result fields only; no required task input field changed.
- workflow engine: Not changed.
- provider registry: Not changed.
- provider adapter: Core provider call logic not changed.
- dry-run path: Mock batch result shape additively enhanced with rerun policy fields.
- real-run path: Controlled batch artifact builders add rerun policy fields; real execution entry and provider call parameters unchanged.
- apply preview: Not changed.
- manual gate: Not changed.
- result artifacts: Additive rerun fields and retry metadata reserved.
- adapter_result: Safe adapter result can carry failed item buckets and rerun policy.
- execution_plan: Not changed.
- frontend API contract: Additive safe fields only; old fields remain.
- frontend state / UI flow: No layout or interaction change.
- Feishu notification: Not changed.
- file output structure: Added one Console fixture, one doc, one helper script, and one verifier script.
- logs / error reporting: Safe item error classification and retry metadata added.
- data compatibility / migration: No migration required.
- existing sample tasks: Existing single-image and Phase 14-5E fixtures remain compatible.
- tests / smoke checks: Phase 14-5F targeted and existing Phase 14 smoke checks passed. Broader historical checks have missing fixture / legacy UI token blockers documented above.

## Next Phase Suggestion

Phase 14-5G: Console batch result display optimization.
