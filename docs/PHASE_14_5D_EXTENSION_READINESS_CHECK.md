# Phase 14-5D Extension Readiness Check

## Goal

Phase 14-5D checks whether current Hermes task, plan, skill, provider, result, Console, and batch structures are at risk of being hard-coded into a single `image_generation` or `batch_image` tool.

This phase records guardrails and compatibility direction only. It does not implement new video, audio, frame extraction, shot analysis, background music, full DAG orchestration, Reference Analyzer, or Creative Intent Parser features.

## Task Contract

- Goal: Add extension-readiness guardrails and document image-only or prompt-only risks.
- Scope: Documentation under `docs/`; no runtime code changes.
- Non-goals: No provider execution changes, no Console layout changes, no API behavior changes, no schema migration, no new dependencies, and no new real video/audio/frame-analysis logic.
- Impact Level: L0 documentation only.
- Affected Modules: Architecture/readiness documents only.
- Side Effects: None.
- API Contract: No fields are removed, renamed, or required.
- Provider / Adapter / Registry: Inspected only.
- Execution Path: Dry-run, real-run, Apply Preview, and Manual Gate are inspected only and remain unchanged.
- Validation Plan: Run existing lightweight regression and smoke commands after adding documents.
- Acceptance Criteria: New docs exist, risks are recorded, future `outputs.assets` direction is documented, raw/display boundaries are clear, and existing batch image behavior remains compatible.

## Checked Areas

- task schema
- execution plan
- skill task
- provider adapter
- result normalizer
- adapter_result
- console display
- batch workflow
- failure review
- docs / roadmap

## Findings

### 1. `outputs.images` / `outputs.video_path`

Current:

- Current single-image and batch image safe results use `safe_outputs.images` and `outputs.images`.
- `scripts/batchImageSafeOutputMapper.js` searches image-specific paths first: `safe_outputs.images`, `adapter_result.safe_outputs.images`, `outputs.images`, `result.images`, `artifacts.images`, and `file_outputs.images`.
- `hermes_console/workflowDataAdapter.js` already allows image and video-like display keys, including `images`, `image_path`, `image_url`, `video_path`, `video_url`, `videos`, `files`, and `artifacts`.
- Phase 13V docs reserve safe video outputs through `safe_outputs.videos[]`.

Risk:

- Batch output mapping is image-specific by design for Phase 14. If future output normalization keeps adding type-specific top-level fields only, Hermes may fragment into image-only, video-only, and audio-only result branches.
- `video_path` as a scalar path is not enough for future commercial workflows that may produce clips, thumbnails, frame sequences, subtitles, project files, analysis reports, and final exports.

Decision:

- Keep `outputs.images`, `safe_outputs.images`, and existing video fields compatible.
- Do not migrate current artifacts in Phase 14-5D.
- Document `outputs.assets[]` and `safe_outputs.assets[]` as future additive fields.

Action:

- Added `docs/CREATIVE_WORKFLOW_EXTENSION_GUIDE.md` with an additive `outputs.assets[]` example and asset type list.
- Current phase does not change normalizers or generated result files.

TODO(creative-workflow): `outputs.images` should remain compatible, but future outputs should also support `outputs.assets[]`.

### 2. `image_generation` / `batch_image` Naming

Current:

- `HermesTask.task_type` defaults to `image_generation`.
- The rule-based legacy parser returns `video_generation` only for video keywords, `image_edit` for edit keywords, and `image_generation` otherwise.
- `PlanExecutor` routes `image_generation` and `batch_image` steps to the image generation executor in real-run mode.
- Batch preflight currently accepts `batch_image_generation` with item skill type `image_generation` only.
- Phase 14 docs state these names are current stage constraints, not permanent business limits.

Risk:

- Defaulting unknown tasks to image generation can hide future task intents such as analysis, extraction, subtitles, export, or comparison graphics.
- The term `batch_image` is a current adapter bridge name, not a future workflow concept. If used as the business-level category, it can block multi-skill commercial workflows.

Decision:

- Keep existing names unchanged for compatibility.
- Future phases should introduce `task_intent` and skill routing above legacy `task_type` names instead of renaming stable fields.

Action:

- Added future `task_intent` recommendations to the extension guide.
- Recorded that `single_image_multi_subject_layout`, `instructional_comparison_graphic`, and `multi_product_independent_reference` need semantic routing before Task Builder.

### 3. Provider Adapter

Current:

- Architecture invariants require provider integration through adapters and registry.
- `docs/provider_capability_registry.md` defines provider capability as read-only validation input.
- Current registry contains `local_batch_image_tool_adapter` with capability flags, limits, and safety fields.
- `hermes/adapters/batch_image_tool_adapter.py` is a bridge to the local batch image tool CLI and contains provider/model mapping for that adapter boundary.
- `hermes_console/readOnlyApiServer.js` and `workflowDataAdapter.js` block provider internals from display surfaces.

Risk:

- Future code could treat provider as a concrete model API or let UI select provider directly.
- Adapter-specific fields such as CLI command, stdout, stderr, requested provider, or concrete model defaults can leak if a future skill bypasses safe result normalization.

Decision:

- Provider remains a capability execution backend behind registry and adapter boundaries.
- UI direct provider calls remain blocked.
- Future provider expansion must update capability registry and safe result mapping before display.

Action:

- Documented "Provider is a capability execution backend, not a single model API" in the guide.
- No provider adapter code changed.

### 4. Task Prompt / Reference Structure

Current:

- Legacy `HermesTask` stores `raw_request`, `final_prompt`, and optional `reference_dir`.
- `StandardTaskRequest.from_legacy_task` collects files from `files`, `source_images`, `reference_images`, `assets`, `input_images`, and `input_videos`.
- Phase 14-3B already introduced `reference_assets`, `reference_intent`, `layout_constraints`, `reference_policy`, `preserve`, and `allow_change` in docs and examples.
- Batch preflight validates `reference_assets` shape, role, placement, and sensitive-field boundaries.

Risk:

- Prompt-only or plain `reference_images` structures cannot safely represent product identity locks, overlay markers, multiple independent products, multi-subject layouts, or instructional comparison graphics.
- A single uploaded reference image may contain multiple subjects; a plain image list cannot express subject count or target subject.

Decision:

- Keep current prompt and reference fields compatible.
- Future phases should add a Creative Intent Layer before Task Builder and semantic `reference_bindings`.

Action:

- Added future Reference Binding, Constraint Builder, and `reference_bindings` examples to the guide.

TODO(creative-intent): References should support `role`, `priority`, `lock_level`, `target_subject`, and `target_product` in future phases.

### 5. `raw_result` / `display_result`

Current:

- `docs/adapter_result_schema.md` separates `AdapterResult` and `SafeAdapterResult`.
- `docs/skill_contract.md` says only `safe_outputs` can enter Console and normalized view model display.
- `hermes_console/workflowDataAdapter.js` sanitizes display values and blocks provider, token, API key, CLI, command, stdout, stderr, raw payload, request, response, internal path, absolute path, secret, credential, and environment fields.
- `scripts/batchImageSafeOutputMapper.js` avoids blocked source paths and produces safe image outputs with `raw_blocked: true`.
- Some lower-level adapter results may still contain command/stdout/stderr inside adapter boundaries, which is acceptable only if they do not enter display surfaces.

Risk:

- Future skills may introduce new raw fields or new display code paths and accidentally bypass the current safe display filter.
- A generic `adapter_result` name can be ambiguous unless the system states whether it is internal raw adapter output or display-safe adapter output.

Decision:

- Use `raw_result` or `execution_result` for internal complete execution data.
- Use `display_result`, `safe_adapter_result`, or normalized view model for UI and Feishu display.
- Every future skill must pass through a safe display-result filter before user-facing display.

Action:

- Added the raw/display boundary to the extension guide.
- No Console behavior changed.

### 6. Batch Context Isolation

Current:

- Batch tasks store item-level `item_id`, `item_index`, `item_skill_type`, `prompt`, `aspect_ratio`, `reference_assets`, `constraints`, and `safe_outputs`.
- Batch execution is documented as sequential item-by-item execution in Phase 14-4A.
- Failed items preserve `failure_review`.
- Batch preflight checks item skill type, output count, aspect ratio, reference asset validity, and sensitive fields.

Risk:

- Future reruns could accidentally reuse previous item prompt, reference, color, product, aspect ratio, model, or provider context if context snapshots are not explicitly item-scoped.
- Multi-product or multi-subject requests may be damaged by implicit single-image assumptions, such as "only one product" or "one person only".

Recommended Future Fix:

- Add explicit item execution snapshots containing final prompt, reference bindings, constraints, selected skill, provider capability id, and produced asset ids.
- Separate batch-global constraints, item defaults, and item-specific constraints.
- Rebuild failed-item rerun context from the target item plus approved batch-global constraints only.

Current Phase Action:

- Documented context isolation guardrails in `docs/CREATIVE_WORKFLOW_EXTENSION_GUIDE.md`.
- No batch execution or rerun logic changed.

### 7. Console Display

Current:

- Console read-only adapter normalizes output into safe view models.
- `workflowDataAdapter.js` collects safe display assets recursively from sanitized outputs.
- Display key allowlist includes image, video, file, and artifact-like fields.
- Real-run preflight in `readOnlyApiServer.js` is intentionally single-image gated for the current Console path.
- Recent task demo data still uses `outputs.images`.

Risk:

- Console execution gates are currently image-specific, which is acceptable for Phase 14 but should not become the future commercial workflow UI contract.
- UI could remain result-image centric unless future safe asset display treats images, videos, audio, subtitles, reports, and project files as assets.

Decision:

- Keep current Console display and single-image gate unchanged.
- Future UI should consume `display_result.assets[]` or equivalent safe normalized assets while preserving image display compatibility.

Action:

- Recorded future Asset Store and safe asset display direction.
- No Console layout or API behavior changed.

## Additional Image-Only / Prompt-Only Risk Scan

Checked risks:

- `outputs.images`: Present and compatible; future additive assets recommended.
- `image_generation`: Present as current skill type and default legacy task type; future `task_intent` layer recommended.
- `batch_image`: Present as adapter/step bridge naming; keep as technical compatibility label, not business category.
- `image_path`: Present in Console display allowlists and output mappers; safe filtering exists.
- `video_path`: Present in Console gates and display allowlists; future assets should avoid scalar-only video outputs.
- prompt-only task: Present in legacy parser/task schema; future Creative Brief Parser should split brief, references, and constraints.
- references as plain image list: Present in legacy paths; Phase 14-3B `reference_assets` partially mitigates this.
- provider == model API: Guarded by architecture docs and capability registry; risk remains for future direct UI/provider expansion.
- UI only supports images: Current execution gate is single-image; display normalizer already has limited video/file keys.
- result only supports images: Batch mapper is image-specific; video safe result docs exist.
- task parser only understands prompt / size / model: Legacy parser is rule-based and prompt-heavy; future Creative Intent Layer recommended.

## Compatibility Notes

- Existing `outputs.images`, `safe_outputs.images`, `adapter_result.json`, `safe_adapter_result.json`, `result.json`, mock data, demo data, and batch image examples remain unchanged.
- `outputs.assets[]` is future additive direction only. No migration is required.
- `image_generation`, `batch_image_generation`, and `batch_image_tool_adapter` names remain stable for existing Phase 14 flows.
- Existing dry-run and real-run behavior is unchanged.
- Apply Preview and Manual Gate remain required before real execution.
- Current mock, demo, fallback, and safe failure review abilities are not removed.

## Regression Validation

Status: Passed.

Commands run:

- `python -m py_compile hermes_console/singleImageRealRunBridge.py hermes/task_schema.py hermes/schemas/task_request.py`: passed.
- `node scripts/verify_phase14_batch_image_schema.js`: passed.
- `node scripts/verify_phase14_reference_asset_semantics.js`: passed.
- `node scripts/verify_phase14_batch_preflight.js`: passed.
- `node scripts/verify_phase14_batch_mock_execution.js`: passed.
- `node scripts/verify_phase14_provider_output_mapping_fix.js`: passed.
- `node scripts/verify_adapter_result_schema.js`: passed.
- `node scripts/verify_console_lightweight_display.js`: passed.

Unavailable check:

- `python -m pytest tests`: not run because `pytest` is not installed in the current Python environment. No dependency was installed because Phase 14-5D is documentation-only.

Manual inspection notes:

- Console recent task file exists and still uses compatible `outputs.images`.
- Batch safe result and safe adapter result files remain safe, image-compatible artifacts.
- New docs do not affect runtime.

## Change Impact Checklist

- task schema: Inspected. No schema code or sample artifact was changed.
- workflow engine: Inspected. No workflow engine code was changed.
- provider registry: Inspected. Registry remains read-only and unchanged.
- provider adapter: Inspected. No adapter code was changed.
- dry-run path: Not changed.
- real-run path: Not changed.
- apply preview: Not changed.
- manual gate: Not changed.
- result artifacts: Not changed. Future `outputs.assets[]` is documented only.
- adapter_result: Not changed. Raw/display boundary is documented only.
- execution_plan: Not changed.
- frontend API contract: Not changed.
- frontend state / UI flow: Not changed.
- Feishu notification: Not changed.
- file output structure: Only new docs are added.
- logs / error reporting: Not changed.
- data compatibility / migration: No migration required.
- existing sample tasks: Not changed.
- tests / smoke checks: Passed the Phase 14 batch schema, reference semantics, preflight, mock execution, provider output mapping, adapter result schema, Console display, and Python compile checks listed above.

## Next Phase Suggestion

Phase 14-5E: Real business batch workflow stability hardening.
