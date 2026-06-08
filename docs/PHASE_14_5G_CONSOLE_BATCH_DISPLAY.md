# Phase 14-5G Console Batch Result Lightweight Display

## Goal

Phase 14-5G makes Hermes Console understand batch results without turning the Console into a complex batch management UI.

The Console now has a lightweight display path for existing Phase 14-5E / 14-5F batch fields:

- `batch_status`
- `total_items`
- `success_count`
- `failed_count`
- `running_count`
- `retryable_count`
- `manual_review_count`
- item-level status
- failed item safe error summaries
- rerun policy safety hints

Phase 14-5G only improves lightweight Console display. It does not implement real rerun action, a queue system, complex filters, UI-heavy batch management, Workflow DAG, video/audio/frame skills, or a full Creative Intent UI.

## Display Principles

- Default view shows only decision-critical information.
- Complex debug details stay collapsed by default.
- Failed item messages are short and safe to display.
- Unknown or unclassified errors must be shown as requiring manual review.
- The UI must not imply that unknown errors are automatically retryable.
- Non-batch tasks continue using the existing image/video result display path.

## Batch Summary Fields

The Console adapter normalizes a `result.batchDisplay` object for batch-like tasks.

Displayed summary fields:

- `batchStatus`
- `totalItems`
- `successCount`
- `failedCount`
- `runningCount`
- `retryableCount`
- `manualReviewCount`

If counts are missing, the adapter falls back to item status derivation where possible, or `0` where no safe data exists.

## Item List Fields

The lightweight item list shows:

- `itemId`
- status label
- output count
- retryable / manual-review / non-retryable marker
- short error summary
- `retryCount`

The list does not show full prompt text, raw provider responses, raw error stacks, full `semantic_summary`, or full `retry_history`.

Long item lists are capped in the default view with a hidden-count note.

## Failed Item Display

The failed item summary displays only failed items and uses the Phase 14-5F classification:

- `retryable_items` -> `可重跑`
- `manual_review_items` -> `需人工判断`
- `non_retryable_items` -> `不可自动重跑`

Error text is truncated and filtered through Console-safe adapter normalization. Raw provider payloads, tokens, CLI commands, and internal paths are not shown.

## Rerun Policy Hint

When `rerun_policy`, retryable items, or manual-review items exist, Console shows:

```txt
自动重跑仅适用于明确可重试项；未知错误需人工判断。
```

This is a safety hint only. Phase 14-5G does not add a rerun button, does not trigger a rerun action, and does not change Phase 14-5F merge policy.

## Collapsed Details

The following details are available but collapsed by default:

- batch detail summary
- `rerun_policy`
- `semantic_summary`
- sanitized `adapter_result`

Collapsed JSON uses sanitized adapter data. Sensitive keys such as credentials, tokens, raw payloads, commands, CLI fields, stdout, and stderr are filtered before display.

## Compatibility Notes

- `hermes_console/workflowDataAdapter.js` additively normalizes `result.batchDisplay`.
- `hermes_console/app.js` renders batch display only when `batchDisplay.isBatch === true`.
- Existing normal image/video result display remains unchanged for non-batch tasks.
- `recent_tasks` keeps its existing list behavior and can carry batch rerun summary fields.
- Missing `retryable_items`, `manual_review_items`, `items`, or `rerun_policy` values fall back safely to empty arrays/objects.
- `failed_items` is tolerated as an object list or an id list.
- No provider, skill executor, dry-run/real-run switch, Feishu notification, or rerun merge logic is changed.

## Regression Validation

Status: Phase 14-5G targeted validation passed.

Passed:

- `node --check hermes_console/app.js`
- `node --check hermes_console/workflowDataAdapter.js`
- `python -m py_compile scripts/verify_phase_14_5g_console_batch_display.py`
- `python scripts/verify_phase_14_5e_batch_stability.py`
- `python scripts/verify_phase_14_5f_rerun_policy.py`
- `python scripts/verify_phase_14_5g_console_batch_display.py`
- `node scripts/verify_console_lightweight_display.js`

Known historical validation blockers outside Phase 14-5G:

- `python scripts/verify_v2_1_business_pilot_1.py` fails because `data/business_pilot/business_pilot_1/assets` is missing.
- `python scripts/verify_v2_1_demo_fixture.py` fails because legacy `verify_v2_1_candidate_apply_preview.py` still expects the old Console token `Generate Apply Preview`.

## Next Phase Suggestion

Phase 14-5H: Phase 14 total regression and archive.
