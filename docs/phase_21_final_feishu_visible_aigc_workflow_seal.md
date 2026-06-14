# Phase 21 Final Feishu Visible AIGC Workflow Seal

## Seal Result

PASS.

Phase 21 seals the Hermes Agent-side visible Feishu AIGC workflow as an MVP / Lite prototype. It is a demonstrable workflow loop, not a full production system.

## Main Workflow

The sealed workflow is:

1. A user sends a natural language task from mobile Feishu.
2. Hermes receives the Feishu inbound message.
3. Hermes creates a task draft.
4. Hermes creates an apply preview.
5. Manual Gate keeps the task in `waiting_approval`.
6. The task does not execute before explicit approval.
7. After approval, Hermes enters controlled single-image real-run.
8. A real provider generates exactly one image.
9. The real artifact is persisted into the project output structure.
10. `result` and `adapter_result` reference the real artifact.
11. Hermes can send Feishu text result callbacks.
12. Hermes can send a Feishu inline image callback.
13. The Feishu group can directly display the generated image.

## Key Commits

- `362af48` fix: clarify preview waiting image result state in console
- `99dcdaa` Phase 21 add portfolio evidence pack
- `eaa6260` Phase 21D final seal visible result delivery workflow
- `c29e340` Phase 21D-2 add inline Feishu image callback lite
- `0db65b0` Phase 21D-1 add result link callback lite for Feishu tasks
- `95d5463` Phase 21A fix persist real provider image artifact
- `ccbc370` Phase 21B add lite Feishu result callback for approved image tasks
- `db4ad41` Phase 21A add approved single-image real-run bridge for Feishu tasks

## Sealed Capabilities

- Real Feishu entry can feed Hermes tasks.
- Mobile natural language messages can become task drafts.
- Task drafts can become apply previews.
- Apply previews remain confirmation previews and do not call providers.
- Manual Gate blocks `waiting_approval` tasks.
- Approved tasks can enter controlled single-image real-run.
- The provider is called once in the approved smoke path.
- Exactly one image is generated in the approved smoke path.
- Real artifacts are persisted into project output.
- `result` and `adapter_result` can point to the persisted real artifact.
- Success and failed Feishu text callbacks are supported.
- Result link callback logic exists with safe fallback.
- Feishu inline image callback can display the generated image in the group.
- Duplicate text callback and duplicate image callback guards are in place.
- Placeholder and mock safe image upload paths are blocked.
- Phase 21 Portfolio Evidence Pack is complete.

## Safety Conclusion

- Manual Gate was not bypassed.
- `waiting_approval` does not auto-execute.
- `waiting_approval` does not call the provider.
- `waiting_approval` does not enter real-run.
- `waiting_approval` does not send completion callback.
- `waiting_approval` does not upload images.
- Callback logic does not call the provider.
- Callback logic does not enter real-run.
- Duplicate callbacks are blocked.
- Duplicate image callbacks are blocked.
- Placeholder, mock, and safe images are not uploaded as final artifacts.
- Rich Feishu cards are not implemented in this phase.
- Batch image generation, video generation, and multi-provider fallback are not part of this seal.
- Output images are not committed to git.
- User-facing callback text does not expose sensitive credentials, provider raw responses, or local absolute paths.

## Result Link Callback Note

Phase 21D-1 is sealed as PARTIAL_PASS / safe fallback.

Result link parsing and callback formatting exist, but no public asset URL or verified local preview URL is sealed as available. Do not describe public image link hosting as implemented.

## Portfolio Evidence

`docs/phase_21_portfolio_evidence_pack.md` is complete and can be used for:

- Portfolio project page material.
- Resume project experience.
- README reuse.
- Interview talk track.
- Screenshot and recording checklist.

The public-facing wording should remain MVP / Lite and should not claim production SLA, full team approval, batch scheduling, public asset hosting, rich cards, or multi-provider routing.

## Phase 20E-3I Console Note

`362af48` records a Console copy fix only.

It clarifies that preview / waiting approval tasks without image outputs should not say the image has been generated. It does not change the Phase 21 execution chain.

## Backlog

Record but do not implement in this seal:

- Console Real Artifact Display Sync.
- Feishu button-based approval.
- Result Hosting / Public Asset URL.
- Good Case / Template Memory.
- Template Matching.
- Execution Error Taxonomy.
- Batch asset workflow enhancement.
- Video storyboard / video generation workflow.
- Multi-provider fallback.
- Cost tracking.
- Team approval and permission governance.

## Git And Artifact Policy

- Pre-existing unrelated changes or untracked files are recorded only.
- They are not cleaned up in this phase.
- Real generated images under output are not committed.
- This seal document does not include sensitive local paths or sensitive credential values.

## Next Focus

- Portfolio V1.4A: homepage project section simplification.
- Portfolio V1.4B: Hermes project detail page.
- Final resume project experience copy.
- GitHub sanitization and public packaging.
