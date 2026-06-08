# Phase 14 Final Review & Archive

## Goal

Phase 14-5H performs the final review and archive for Phase 14.

The goal is to confirm that the real business batch image workflow has a stable baseline covering batch input, item-level execution state, safe result mapping, adapter result compatibility, recent task visibility, failed item classification, rerun policy data, and lightweight Console display.

This phase does not add new execution features. It records the completed baseline, validation results, known historical blockers, security / git hygiene status, and archive decision.

## Phase 14 Scope

Phase 14 focuses on the batch image generation workflow.

In scope:

- business pilot / demo fixture archive
- batch task and item task shape
- dry-run and real-run compatibility checks
- provider result safe mapping
- `result.json` / `adapter_result.json` compatibility
- `recent_tasks` batch visibility
- `batch_status` / `item_status`
- `partial_success`
- failed item classification
- retryable / non-retryable / manual-review policy
- lightweight rerun merge policy
- Console batch result lightweight display
- future Creative Intent / Asset extensibility guardrails

Out of scope for Phase 14:

- real video execution
- real audio execution
- frame extraction
- shot analysis
- full Workflow DAG
- full Creative Intent Layer
- full Reference Analyzer
- Asset Store
- RAG
- real UI rerun button

## Completed Milestones

### Phase 14-5C

Business pilot / demo fixture archive.

Phase 14-5C established the business pilot and demo fixture baseline used by later Phase 14 verification. Historical fixture blockers are recorded below and are not treated as current Phase 14 batch workflow failures.

### Phase 14-5D

Creative workflow extension readiness check.

Phase 14-5D documented guardrails so Hermes does not become hard-coded as a single `image_generation` / `batch_image` tool. It recorded future directions for Assets, multi-skill workflows, Creative Intent Layer, Reference Binding, Constraint Builder, Task Intent Router, Conflict Scan, and Semantic Apply Preview.

### Phase 14-5E

Batch stability enhancement.

Phase 14-5E added and verified batch/item stability fields such as `batch_status`, item-level status, item-level error summary, `partial_success`, `semantic_summary` compatibility, provider async status notes, and Console-safe batch fixtures.

### Phase 14-5F

Failed item rerun and partial success merge policy.

Phase 14-5F added failed item classification, `retryable_items`, `non_retryable_items`, `manual_review_items`, unknown-error manual review policy, `rerun_policy`, retry metadata, and safe merge behavior that preserves original successful items.

### Phase 14-5G

Console batch result lightweight display.

Phase 14-5G added a lightweight Console view for batch summary, item list, failed item details, rerun safety hint, unknown-error manual review display, and collapsed debug details.

## Final Capability Summary

Phase 14 current baseline supports:

1. Batch task / item task fixtures and mapper structures.
2. `batch_status` and `item_status`.
3. `total_items`, `success_count`, `failed_count`, and `running_count`.
4. `partial_success` batch state.
5. `failed_items`, `failed_item_ids`, `retryable_items`, `non_retryable_items`, and `manual_review_items`.
6. Unknown / unclassified error policy: `retry_decision = "manual_review_required"` and no automatic retry.
7. `rerun_policy` with `failed_only` and `selected_items` modes as data-level policy.
8. `retry_count`, `last_error`, and optional `retry_history`.
9. Optional `semantic_summary` lightweight creative semantics fields.
10. `safe_adapter_result` / `adapter_result` and `recent_tasks` compatibility.
11. Console batch summary display.
12. Console lightweight item list.
13. Console failed / retryable / manual-review display.
14. Collapsed detail areas for batch summary, rerun policy, semantic summary, and sanitized adapter result.
15. Creative Intent Layer future direction documented without implementation.

## Batch Workflow Data Flow

Current Phase 14 data flow:

1. User / demo fixture input.
2. Batch task generation.
3. Item-level context and item-level prompt/reference isolation.
4. Dry-run / real-run execution path compatibility.
5. Provider result safe output mapping.
6. Batch result with status counts and item summaries.
7. `adapter_result` / `safe_adapter_result` normalization.
8. `recent_tasks` batch task visibility.
9. Console lightweight batch display.

Phase 14 currently focuses on batch image workflow. Video, audio, DAG execution, full Creative Intent parsing, full asset storage, and RAG are future extensions, not current Phase 14 implementation.

## Key Files

Docs:

- `docs/CREATIVE_WORKFLOW_EXTENSION_GUIDE.md`
- `docs/PHASE_14_5D_EXTENSION_READINESS_CHECK.md`
- `docs/PHASE_14_5E_BATCH_STABILITY.md`
- `docs/PHASE_14_5F_RERUN_POLICY.md`
- `docs/PHASE_14_5G_CONSOLE_BATCH_DISPLAY.md`
- `docs/PHASE_14_FINAL_REVIEW_AND_ARCHIVE.md`

Scripts:

- `scripts/batchImageSafeOutputMapper.js`
- `scripts/batchRerunPolicy.js`
- `scripts/mockBatchImageExecutor.js`
- `scripts/run_phase14_batch_image_real_run.js`
- `scripts/verify_phase_14_5e_batch_stability.py`
- `scripts/verify_phase_14_5f_rerun_policy.py`
- `scripts/verify_phase_14_5g_console_batch_display.py`
- `scripts/verify_phase_14_final_archive.py`

Console:

- `hermes_console/workflowDataAdapter.js`
- `hermes_console/app.js`
- `hermes_console/style.css`
- `hermes_console/data/recent_tasks.json`
- `hermes_console/data/batch_image_stability_001.json`
- `hermes_console/data/batch_image_rerun_001.json`

## Validation Summary

Status: Phase 14 final archive validation passed.

Passed:

- `python scripts/verify_phase_14_5e_batch_stability.py`
- `python scripts/verify_phase_14_5f_rerun_policy.py`
- `python scripts/verify_phase_14_5g_console_batch_display.py`
- `python scripts/verify_phase_14_final_archive.py`

Optional historical checks were run and remain blocked by known historical issues:

- `python scripts/verify_v2_1_business_pilot_1.py`: blocked because `data/business_pilot/business_pilot_1/assets` is missing.
- `python scripts/verify_v2_1_demo_fixture.py`: blocked because legacy `verify_v2_1_candidate_apply_preview.py` expects `Generate Apply Preview`.

These historical blockers do not block the Phase 14 batch workflow archive.

## Known Historical Blockers

These blockers are historical and do not block the current Phase 14 final archive:

1. Business pilot fixture missing assets.

   `verify_v2_1_business_pilot_1.py` expects `data/business_pilot/business_pilot_1/assets`.

   These assets are intentionally not committed because real/reference images should not enter Git.

2. Legacy UI token check.

   `verify_v2_1_demo_fixture.py` still expects legacy UI token `Generate Apply Preview`.

   Current Console UI has evolved, and this legacy token check does not block the current Phase 14 batch workflow.

If needed, these should be handled later through a dedicated legacy fixture cleanup phase.

## Compatibility Notes

- Existing dry-run and real-run switch semantics remain unchanged.
- Provider adapter core logic is not changed by Phase 14-5H.
- Console main layout is not changed by Phase 14-5H.
- Rerun policy logic is not changed by Phase 14-5H.
- `outputs.images` compatibility remains while future `outputs.assets` direction is documented.
- `semantic_summary` remains optional and additive.
- Unknown errors remain manual-review-only by default.
- Current fixtures remain parseable by the Console adapter.

## Change Impact Checklist

- task schema: Checked. Phase 14-5H validates existing fields only and does not add or rename schema fields.
- workflow engine: Not touched. No workflow execution code was changed.
- provider registry: Not touched. No registry configuration or provider lookup behavior was changed.
- provider adapter: Not touched. Provider request, response, retry, and parsing logic remain unchanged.
- dry-run path: Not touched. Existing dry-run verification was executed but no dry-run behavior was changed.
- real-run path: Not touched. Existing real-run entry semantics remain unchanged.
- apply preview: Not touched. No Apply Preview generation or UI behavior was changed.
- manual gate: Not touched. Manual Gate semantics remain unchanged.
- result artifacts: Checked. Existing batch fixtures remain readable; no artifact migration is required.
- adapter_result: Checked. Final verifier reads `safe_adapter_result` / `adapter_result` compatibility without modifying it.
- execution_plan: Not touched. No execution plan generation or file path behavior was changed.
- frontend API contract: Not touched. No backend or frontend API interface was changed.
- frontend state / UI flow: Not touched. Phase 14-5H does not change Console runtime behavior.
- Feishu notification: Not touched. No notification flow or payload behavior was changed.
- file output structure: Checked. No new output artifact directories or generated media files are introduced.
- logs / error reporting: Checked. Final verifier reports current checks and historical blockers only; runtime logging is unchanged.
- data compatibility / migration: Checked. Existing 14-5E / 14-5F / 14-5G fixtures remain compatible; no migration is required.
- existing sample tasks: Checked. `recent_tasks`, batch stability fixture, and batch rerun fixture remain parseable.
- tests / smoke checks: Checked. Phase 14-5E, 14-5F, 14-5G, and final archive verification pass; legacy blockers are documented as historical.

## Security / Git Hygiene Notes

The project `.gitignore` covers sensitive and generated paths including:

- `.env`
- `.env.local`
- `*.local.env`
- `config/secrets.local.json`
- `__pycache__/`
- `*.pyc`
- `_snapshots/`
- `output/`
- `outputs/`
- `node_modules/`

Phase 14-5H does not commit real business images, generated large outputs, `.env`, `.env.local`, `__pycache__`, `_snapshots`, or output artifacts.

## Archive Decision

Phase 14 is archived as a stable batch image workflow baseline.

The current implementation supports batch image task execution, partial success, failed item classification, retry/manual-review policy, lightweight rerun merge policy, and Console batch result display.

Future phases should build on this baseline without breaking Phase 14 compatibility.

Phase 14 已封存为真实业务批量生图链路稳定基线。

当前版本支持批量任务执行、部分成功、失败项分类、可重跑 / 人工判断策略、轻量重跑合并策略，以及 Console 批量结果展示。

后续 Phase 15 应在不破坏 Phase 14 兼容性的基础上继续增强失败、历史、成本与资产追踪。

## Next Phase Suggestion

Phase 15: failure / history / cost / asset tracking enhancement.

Suggested Phase 15 focus:

1. Failure history persistence.
2. Task / batch / item history.
3. Cost tracking.
4. `asset_id` / `task_id` / `item_id` relationships.
5. Preparation for future Asset Store / Candidate Review / lightweight RAG.
