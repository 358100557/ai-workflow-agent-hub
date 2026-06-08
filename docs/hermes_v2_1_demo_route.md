# Hermes V2.1 Demo Route

## Demo Goal

Show the completed Hermes V2.1 Phase 7-9 loop with stable local fixture data:

- structured task and plan inspection
- Apply Preview as a human gate
- Human Review and Failure Review
- Failure Memory and rule-based Similar Search
- Golden Memory management
- Relevant Golden Memory reference cards

The demo is reference-only and preview-only. It does not call external providers or execute a selected candidate.

## Storyline

A user asks Hermes to prepare a high-end golf ad image generation batch in dry-run mode:

> 帮我准备一组高尔夫广告图批量生成任务，先 dry-run，只生成执行计划和 Apply Preview，不要真实调用图片模型。

Hermes turns the request into a structured task and plan, creates a preview-only apply package, records a failure review for an execution-boundary issue, stores a Failure Memory entry, and shows human-approved Golden Memory references in similar review/preview contexts.

## Demo Data

Fixture source:

- `data/demo/hermes_v2_1_demo_fixture.json`

Seed script:

- `scripts/seed_v2_1_demo_fixture.py`

Verification script:

- `scripts/verify_v2_1_demo_fixture.py`

Runtime demo records seeded by the script:

- `demo_task_001`
- `demo_plan_001`
- `demo_preview_001`
- `demo_human_review_001`
- `demo_failure_review_001`
- `demo_failure_memory_001`
- `demo_golden_memory_001`
- `demo_golden_memory_002`
- `demo_golden_memory_003`
- `demo_golden_memory_004`

## Console Paths

1. Open Hermes Console.
2. In Tasks & Workflows, select `demo_task_001`.
3. In Workflow Detail / Task Detail, inspect task summary and plan steps.
4. In Replan Candidates, inspect `demo_candidate_001`.
5. Click `View Apply Preview` for `demo_preview_001`.
6. In Failure Reviews, inspect `demo_failure_review_001`.
7. In Similar Failure Memory / Failure Memory, inspect `demo_failure_memory_001`.
8. In Golden Memory, switch filters between All / Approved / Draft / Deprecated / Pinned.
9. Open `demo_golden_memory_001` detail.
10. Return to Failure Review or Apply Preview and point out the Relevant Golden Memory reference card.

## Talk Track

1. Hermes receives a natural-language image generation request.
2. The request is represented as a structured demo task.
3. The task has a dry-run plan with preview-only and human-gate steps.
4. The selected candidate produces an Apply Preview, not execution.
5. `execution_allowed=false` is visible in the preview.
6. Human Review and Failure Review preserve the operator decision boundary.
7. Failure Memory records the review outcome and Similar Search remains rule-based.
8. Golden Memory captures human-approved practice.
9. Relevant Golden Memory appears as a reference card only.

## Do Not Show As Current Capability

- automatic retry
- automatic replan
- Direct Apply
- selected candidate execution
- real provider calls
- vector DB
- long-term memory
- Phase 10 or later features
- Golden Memory driving execution

## Risks And Notes

- Source links may be placeholder or archived; this should not block the demo.
- The task Run / Retry buttons exist in the broader Console, but they are not part of this demo route.
- Apply Preview approve/cancel is status-only in the current phase.
- Golden Memory content can contain human-written wording; the system UI must still be described as reference-only.
- Relevant Golden Memory cards are a reference surface, not an automated review or enforcement system.
