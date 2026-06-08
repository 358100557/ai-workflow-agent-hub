# Phase 14-5E Batch Stability

## Goal

Phase 14-5E strengthens the real business batch image workflow from "can run" to "stable, traceable, displayable, and reviewable."

This phase keeps the Phase 14 mainline focused on batch image stability. It adds lightweight creative semantics fields reserved by Phase 14-5D, but it does not implement the full Creative Intent Layer, Reference Analyzer, video, audio, frame extraction, shot analysis, or Workflow DAG.

## Current Batch Data Flow

Current controlled batch flow:

```text
batch task input
  -> BatchTask / BatchItem
  -> batch preflight
  -> per-item single image bridge execution
  -> item safe result
  -> batch safe result
  -> safe_adapter_result.json
  -> status.json
  -> optional Console data fixture / recent_tasks entry
  -> Console normalized safe view model
```

Important current files:

- `scripts/run_phase14_batch_image_real_run.js`: controlled batch image real-run script.
- `scripts/mockBatchImageExecutor.js`: mock batch execution used by dry-run and regression checks.
- `scripts/batchImageSafeOutputMapper.js`: maps safe provider output shapes into batch image safe outputs.
- `hermes_console/data/batch_real_runs/batch_image_demo_001/safe_result.json`: existing controlled batch safe result.
- `hermes_console/data/batch_real_runs/batch_image_demo_001/safe_adapter_result.json`: existing controlled batch safe adapter result.
- `hermes_console/data/recent_tasks.json`: recent task list consumed by Console.
- `hermes_console/workflowDataAdapter.js`: Console read-only normalizer and safe output filter.

## Current Batch Item Fields

Before Phase 14-5E, batch item safe results already had:

- `item_id`
- `item_index`
- `item_skill_type`
- `status`
- `output_count`
- `aspect_ratio`
- `safe_outputs.images`
- `reference_intent`
- `reference_summary`
- `failure_review`
- `raw_blocked`
- `updated_at`

Phase 14-5E additively reserves:

- `item_status`: normalized item status while keeping `status`.
- `input_summary`: short item-level prompt summary.
- `item_input.item_prompt`: item-scoped prompt.
- `item_input.item_references`: item-scoped reference descriptors.
- `item_input.constraints`: item-scoped constraints.
- `output_assets`: future Asset-compatible item output list.
- `safe_outputs.assets`: additive safe output asset list.
- `error`: item-level safe error summary.
- `retryable`: item-level retryability flag.
- `semantic_summary`: lightweight future Creative Intent fields.
- `context_isolation`: item-level context isolation diagnostics.

Supported item statuses:

- `created`
- `preview_ready`
- `waiting_approval`
- `running`
- `success`
- `failed`
- `skipped`

## Current Result / Adapter Result Fields

Before Phase 14-5E, batch safe results already had:

- `batch_id`
- `ok`
- `status`
- `total_items`
- `success_count`
- `failed_count`
- `safe_outputs.images`
- `failed_items`
- `raw_blocked`

Phase 14-5E additively reserves:

- `batch_status`: normalized batch status while keeping legacy `status`.
- `running_count`
- `safe_outputs.assets`
- `output_assets`
- `item_statuses`
- `semantic_summary`
- item-level `error` and `retryable` in `failed_items`

Supported batch statuses:

- `created`
- `running`
- `all_success`
- `partial_success`
- `failed`
- `skipped`

Compatibility note: legacy `status` remains compatible. For all-success batches, `status` may remain `success` while `batch_status` records `all_success`.

## Stability Risks

### Dry-run / Real-run Field Drift

Current:

- Mock execution and controlled real-run both produce batch/item safe results.
- Older artifacts may not contain the new Phase 14-5E additive fields until regenerated.

Risk:

- Console or review tooling could require separate dry-run and real-run parsing paths.

Current Phase Action:

- Added matching fields to `scripts/mockBatchImageExecutor.js` and `scripts/run_phase14_batch_image_real_run.js`.
- Added verifier coverage for mock partial success and mapped safe output batches.

### Partial Success Collapse

Current:

- Existing Phase 14 code can express `partial_success`.

Risk:

- Some UI status normalization treated unknown statuses as draft-like fallback.

Current Phase Action:

- Updated Console normalizer to treat `partial_success` and `all_success` as completed display states.
- Kept `failed` as failed.

### Item Failure Traceability

Current:

- Failed items had `failure_review`.

Risk:

- Failure review alone is not enough for structured future rerun planning.

Current Phase Action:

- Added item-level `error` shape with `message`, `raw_status`, `retryable`, `provider`, `skill`, and `created_at`.
- If provider is not safely available, future artifacts may set `provider` to `null`.

### Batch Context Isolation

Current:

- Batch items contain item-level prompts, references, constraints, and reference summaries.

Risk:

- Future reruns could accidentally reuse prompt, reference, product, color, aspect ratio, or provider context from another item.

Current Phase Action:

- Added `item_input` and `context_isolation` fields in new batch result builders.
- `context_isolation.warnings` can contain future warnings such as `possible_context_leak` or `possible_reference_reuse`.

Future Fix:

- Build failed-item rerun context only from `item_input`, approved batch-level constraints, and selected provider capability.

### Provider Async Status Misclassification

Current:

- Video follow-up adapter already classifies `queued`, `pending`, `created`, `running`, `processing`, `generating`, `in_progress`, and failure statuses.
- Console task status normalizer previously did not explicitly map `queued`, `pending`, or `processing`.

Risk:

- Provider async states could display as fallback/draft-like states or be misread by future display logic.

Current Phase Action:

- Console normalizer now maps `queued`, `pending`, and `processing` to `running`.
- Running-like states are not treated as failed.

## Changes Made

### Batch Result Builders

Updated:

- `scripts/mockBatchImageExecutor.js`
- `scripts/batchImageSafeOutputMapper.js`
- `scripts/run_phase14_batch_image_real_run.js`

Additive result fields:

- `batch_status`
- `running_count`
- `item_status`
- `input_summary`
- `item_input`
- `output_assets`
- `safe_outputs.assets`
- `error`
- `retryable`
- `semantic_summary`
- `context_isolation`

No provider call behavior changed.

### Console Read-only Compatibility

Updated:

- `hermes_console/workflowDataAdapter.js`

Changes:

- `queued`, `pending`, and `processing` map to `running`.
- `partial_success` and `all_success` map to completed display state.
- safe output allowlist includes `assets`.
- recent task output count can use `total_items` for batch tasks.

No Console layout was changed.

### Console Batch Fixture

Added:

- `hermes_console/data/batch_image_stability_001.json`

Updated:

- `hermes_console/data/recent_tasks.json`

Purpose:

- Provides a safe read-only batch task fixture so `recent_tasks` can include a batch task id without Console load failure.
- Shows partial success, item status, item error summary, and semantic field reservation.

### Verification

Added:

- `scripts/verify_phase_14_5e_batch_stability.py`

Coverage:

- `batch_id` / `item_id` existence.
- `batch_status = partial_success`.
- `success_count`, `failed_count`, `running_count`, and `total_items`.
- item-level `error` summary.
- item-level `semantic_summary`.
- `safe_outputs.assets` and `output_assets`.
- `adapter_result` / safe adapter fixture readability.
- `recent_tasks` batch recognition.
- Console status normalization for async and partial-success states.

## Lightweight `semantic_summary`

Phase 14-5E reserves this optional field:

```json
{
  "semantic_summary": {
    "intent_type": null,
    "subject_count": null,
    "product_count": null,
    "layout": null,
    "reference_roles": [],
    "locked_elements": [],
    "editable_elements": [],
    "negative_constraints": [],
    "semantic_warnings": []
  }
}
```

This is a compatibility reservation for future Creative Intent Layer work. Phase 14-5E does not infer people count, product count, instructional comparison layout, product identity, or overlay semantics.

## Compatibility Notes

- Existing `status`, `safe_outputs.images`, `failed_items`, `failure_review`, and `raw_blocked` fields remain compatible.
- `batch_status`, `item_status`, `safe_outputs.assets`, and `semantic_summary` are additive.
- Existing dry-run and real-run entry behavior is unchanged.
- Existing Manual Gate and batch preflight behavior is unchanged.
- Existing provider adapter core real-call logic is unchanged.
- Existing Console layout is unchanged.
- Existing mock/demo/fallback ability is preserved.
- No new dependency is introduced.

## Regression Validation

Status: Phase 14-5E targeted validation passed.

Passed:

- `python -m py_compile hermes_console/singleImageRealRunBridge.py hermes/task_schema.py hermes/schemas/task_request.py scripts/verify_phase_14_5e_batch_stability.py`
- `python scripts/verify_phase_14_5e_batch_stability.py`
- `node scripts/verify_phase14_batch_mock_execution.js`
- `node scripts/verify_phase14_provider_output_mapping_fix.js`
- `node scripts/verify_phase14_batch_preflight.js`
- `node scripts/verify_console_lightweight_display.js`
- `node --check scripts/run_phase14_batch_image_real_run.js`
- `node --check scripts/mockBatchImageExecutor.js`
- `node --check scripts/batchImageSafeOutputMapper.js`

Checked but not available in this workspace:

- `npm run dev`: skipped because this workspace has no `package.json`.
- `python -m pytest tests`: skipped because `pytest` is not installed. No dependency was installed for this phase.

Existing broader validation with environment or historical fixture blockers:

- `python scripts/verify_v2_1_business_pilot_1.py`: failed because `data/business_pilot/business_pilot_1/assets` is missing.
- `python scripts/run_v2_1_business_pilot_1_dry_run.py`: failed for the same missing assets path.
- `python scripts/verify_v2_1_demo_fixture.py`: failed because the historical verifier expects the UI token `Generate Apply Preview`, which is not present in the current app.

These blocked checks were documented as compatibility risks for follow-up. They did not require changing provider call logic, Console layout, or Phase 14-5E schema reservations.

## Change Impact Checklist

- task schema: Additive safe result and fixture fields only; no required task input field changed.
- workflow engine: Not changed.
- provider registry: Not changed.
- provider adapter: Core provider call logic not changed.
- dry-run path: Mock dry-run result shape additively enhanced.
- real-run path: Controlled batch result builder additively enhanced; real execution entry and provider call parameters unchanged.
- apply preview: Not changed.
- manual gate: Not changed.
- result artifacts: Additive fields reserved; old fields remain.
- adapter_result: Safe adapter result can now carry batch counts, item status, item errors, and semantic summaries.
- execution_plan: Not changed.
- frontend API contract: Additive safe fields only; old fields remain.
- frontend state / UI flow: No layout or interaction change.
- Feishu notification: Not changed.
- file output structure: Added one Console fixture, one doc, and one verifier script.
- logs / error reporting: Item-level safe error summary added to generated safe results.
- data compatibility / migration: No migration required.
- existing sample tasks: Existing single-image task remains.
- tests / smoke checks: Phase 14-5E targeted validation passed. Broader historical checks have missing fixture / legacy UI token blockers documented above.

## Next Phase Suggestion

Phase 14-5F: Failed item rerun / partial success strategy enhancement.
