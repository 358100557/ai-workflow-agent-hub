# Phase 13V Summary

## Phase 13V Goal

Phase 13V extends Hermes from `image_generation` toward `video_generation` by completing the single-video Skill foundation: capability mapping, dry-run, preflight, safe result protocol, mock execution, controlled real-run, status follow-up, result parser diagnosis, candidate parser mapping, and lightweight Console display.

This phase is scoped to single video tasks. It does not open batch video, multi-provider video fallback, automatic retry, or direct UI execution.

## Completed Capabilities

- `video_generation` Skill has a documented Hermes protocol direction.
- `text_to_video` and `image_to_video` request shapes are reserved.
- `status_query` is reserved for future controlled polling or callback normalization.
- `VideoSkillRequest` examples are available for text-to-video and image-to-video.
- Video dry-run and preview preflight rules are defined.
- Video real-run remains controlled by Manual Gate and strict preflight.
- `VideoPreviewResult` is defined for safe planned output display.
- `VideoStatusPlaceholder` is defined for queued, running, succeeded, failed, expired, and unknown states.
- `VideoSafeAdapterResult` is defined for preview, status query, future success, future failed, mock success, mock failed, and controlled real-run artifacts.
- Wrapper probe documented candidate entry points for text-to-video, image-to-video, and status query.
- Mock execution closed the loop from `VideoSkillRequest` to preflight, mock adapter, status flow, safe result, and failure review.
- Controlled single text-to-video real-run was submitted successfully under Manual Gate.
- Manual web reconciliation confirmed the web-side video task completed successfully.
- Status follow-up was safely normalized without writing raw result or raw status.
- Result parser diagnosis identified that Hermes did not obtain a completed direct video link.
- Field-name-only diagnostic records field paths and candidate names without recording values.
- Safe candidate parser mapping can normalize safe direct links when present, preserve web task links when no direct link exists, and preserve failure review on failed tasks.
- Console UI lightweight display principles are documented and the default Console view now emphasizes task, status, result, and next step.

## Real Video Execution Conclusion

- The controlled single video real-run path can submit a text-to-video task successfully.
- The web page confirmed that the video generation task completed successfully.
- Hermes currently did not obtain a direct video URL from status follow-up.
- The safe web task link is the current safe display entry for the completed web-side result.
- Result parser and status query extraction remain known follow-up optimization points.

## Known Limitations

- Direct video URL extraction is not yet automatic in Hermes.
- `image_to_video` real-run is not open.
- Batch video real-run is not open.
- Automatic retry is not open.
- Multi-provider video fallback is not open.
- Console currently provides lightweight read-only display, not complex video task management.
- Status follow-up can safely preserve a web task link, but it may not always expose a direct downloadable video link.

## Safety Boundaries

- Access Key stays only in private local configuration such as `.env.local`.
- `.env.local` is not committed.
- Access Key never enters repo files, UI, safe outputs, docs examples, logs, or Console state.
- Raw result and raw status do not enter Console.
- `stdout`, `stderr`, `internal_path`, request payload, and headers do not enter UI or safe artifacts.
- Batch video remains blocked.
- Real-run must require Manual Gate confirmed and controlled preflight acceptance.
- UI does not directly call the video wrapper or external service.
- Safe outputs are the only output surface intended for Console display.

## Phase 14 Impact

Phase 14 is for real business batch image generation, not batch video. However, Phase 13V clarified reusable rules that Phase 14 should keep:

- Batch item results should have `item_status`.
- Batch items should reserve `item_skill_type` rather than hard-code every future path to image only.
- Batch result summaries should use `safe_outputs`.
- Failures should preserve `failure_review`.
- Batch aggregation should support `partial_success`.
- Future StoryboardAgent work can reuse these shapes across `image_generation`, `video_generation`, and later merge/composition steps.

## Change Impact Checklist

- task schema: Not changed in this phase; 13V summary only documents existing prepared protocol work.
- workflow engine: Not touched.
- provider registry: Not touched.
- provider adapter: Not changed by this summary phase.
- dry-run path: Not changed.
- real-run path: Not changed; no new execution was triggered.
- apply preview: Not touched.
- manual gate: Not changed; documented as a continuing safety boundary.
- result artifacts: Existing safe artifacts were not rewritten by this summary.
- adapter_result: Not changed.
- execution_plan: Not changed.
- frontend API contract: Not changed.
- frontend state / UI flow: Not changed in this phase; 13V-8D changes are summarized only.
- Feishu notification: Not touched.
- file output structure: Only summary docs and final verifier are added.
- logs / error reporting: Not changed.
- data compatibility / migration: No migration required.
- existing sample tasks: Not modified in this phase.
- tests / smoke checks: Final baseline verification covers key 13V documents, safe artifacts, no raw files, git safety, and prior verifier presence.
