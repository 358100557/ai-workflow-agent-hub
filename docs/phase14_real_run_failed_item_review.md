# Phase 14-5A Real-run Failed Item Review

## Design Goal

Phase 14-5A reviews the EMPTY_OUTPUT result from the Phase 14-4A controlled batch image real-run. It creates safe failed item review, result reconciliation, provider output diagnosis, and rerun planning artifacts without executing any new work.

## Current Scope

- Diagnosis and review only.
- No new real execution.
- No provider call.
- No retry.
- No execution chain change.
- No Console UI change.

## Phase 14-4A Result Summary

- total_items=4.
- success_count=0.
- failed_count=4.
- status=failed.
- failure_reason=EMPTY_OUTPUT.
- safe_outputs.images=[].
- Every item has a safe failure_review.
- reference_summary was preserved for every item.

## EMPTY_OUTPUT Meaning

EMPTY_OUTPUT means the controlled item path entered the real-run entry, but Hermes did not receive a usable safe image output.

Possible interpretations:

- The provider return shape was not mapped into the expected safe output shape.
- The single-image executor result shape differs from the batch wrapper expectation.
- The output artifact path was not captured by the safe collector.
- The item executor returned no safe image outputs.
- The provider execution failed but was normalized into empty safe output.
- The exact raw cause is unknown because this phase does not read or store raw result data.

## Possible Cause Categories

- PROVIDER_RETURN_SCHEMA_MISMATCH
- ADAPTER_OUTPUT_MAPPING_MISSING
- SAFE_OUTPUT_COLLECTION_MISSING
- ITEM_EXECUTOR_RETURNED_EMPTY
- ARTIFACT_PATH_NOT_CAPTURED
- PROVIDER_EXECUTION_FAILED_WITHOUT_SAFE_OUTPUT
- UNKNOWN_EMPTY_OUTPUT

## Failed Item Review

Each failed item review records:

- item_id
- item_status
- failure_reason
- reference_summary
- safe_reason
- next_action
- retryable
- error_codes

The review does not include raw provider payloads, secrets, console streams, request bodies, headers, or internal paths.

## Result Reconciliation

Phase 14-5A checks:

- batch total_items equals the item count.
- success_count + failed_count equals total_items.
- safe_outputs.images.length equals success_count.
- failed_items.length equals failed_count.
- every failed item has a failure_review.
- batch safe_result, safe_adapter_result, and status are consistent.

## Rerun Plan Draft

The rerun plan is diagnostic only:

- rerun_allowed=false.
- rerun_scope=item_only_after_mapping_fix.
- requires_provider_output_mapping_fix=true.
- no_auto_retry=true.
- next_action=diagnose provider output mapping before any rerun.

No item is retried in this phase.

## Safety Boundary

- Do not read `.env.local`.
- Do not submit keys.
- Do not save raw result.
- Do not save raw status.
- Do not output stdout, stderr, internal paths, request bodies, or headers.
- Do not call provider.
- Do not retry.
- Do not fabricate safe_outputs.images.
- Do not treat EMPTY_OUTPUT as success.

## Temporary Thresholds

`initial_max_batch_items=4` remains a Phase 14 MVP / preview / mock / first controlled real-run safety threshold. It is not a permanent Hermes batch limit. After Phase 15 introduces cost guard, concurrency limit, failure handling, and history tracking, this can be configured to 8, 12, 20+, or another business-specific value.

`initial_max_reference_assets_per_item=4` remains a Phase 14-3B / 14-4A safety test threshold. It is not a permanent reference asset limit. Long-term reference limits should depend on user needs, provider capability, preflight, and cost or stability guardrails.

## Relation To Phase 14-6A

If Phase 14-5A only completes diagnosis, later work can enter one of these phases:

- Phase 14-5B Provider Output Mapping Fix.
- Phase 14-6A Console Batch Lightweight Display.

This phase does not repair real execution mapping directly.
