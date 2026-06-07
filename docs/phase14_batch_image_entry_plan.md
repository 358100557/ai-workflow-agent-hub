# Phase 14 Batch Image Entry Plan

## Phase 14 Goal

Phase 14 should connect Hermes to a real business batch image generation workflow. The focus is batch image tasks, batch item tracking, safe result aggregation, and read-only Console visibility for batch progress and outcomes.

Phase 14 is not a batch video phase.

## Phase 14 Does Not Do

- No batch video.
- No StoryboardAgent.
- No multi-provider UI.
- No automatic real-run retry.
- No bypass of Manual Gate.
- No direct UI access to provider credentials.
- No raw result exposure in Console.

## Phase 14 Should Do

- Define batch task schema.
- Define batch item schema.
- Add batch image preflight.
- Add batch count limit.
- Track `item_status`.
- Support `partial_success`.
- Record `failed_items`.
- Aggregate safe results.
- Add Console batch read-only display.
- Preserve failure review for failed items.
- Keep raw provider response out of UI and safe artifacts.

## Principles Inherited From Phase 13V

- Skill Contract remains the canonical request/result boundary.
- Adapter Result Schema remains the safe output boundary.
- Preflight remains required before real execution.
- Safe outputs are the only result surface for Console display.
- Regression scripts should cover accepted, rejected, failed, and partial success cases.
- Lightweight UI should show user-relevant task flow before technical details.
- Access Key and raw result safety boundaries remain unchanged.

## Future Reservations

- Batch item schema should include `item_skill_type`; do not permanently hard-code every item to image-only.
- Future item types can include `video_generation`.
- Future StoryboardAgent can use `shot_id` to connect image, video, and merge stages.
- Partial rerun should be designed around individual failed items, not automatic whole-batch retry.
- Future composition steps can reuse `safe_outputs`, `failure_review`, and `partial_success`.

## Phase 14 Initial Acceptance Direction

Phase 14 should be considered ready to start when:

- Phase 13V final baseline is passing.
- Console lightweight display remains compatible with single image and single video artifacts.
- Batch image task boundaries are reviewed before implementation.
- Manual Gate and preflight requirements remain in place.
- `.env.local`, Access Key, raw result, headers, request payload, `stdout`, `stderr`, and internal paths remain outside repo and UI.
