# Phase 13V-6A Controlled Video Real-run

## 1. Design Goal

Phase 13V-6A performs one controlled single-video real-run smoke for Hermes.

The goal is to validate the minimum real execution path for a single `text_to_video` task while preserving the Phase 13V safety boundary.

## 2. Current Scope

- single `text_to_video` only
- `duration_seconds <= 5`
- `aspect_ratio = 9:16`
- `output_count = 1`
- Manual Gate confirmed
- batch video remains blocked
- no direct UI call
- no batch video
- no automatic retry
- no image-to-video real-run

## 3. Access Key Safety Policy

- Access Key is stored only in `.env.local`.
- `.env.local` must remain git-ignored.
- The adapter reads only `process.env.XIAOYUNQUE_ACCESS_KEY`.
- The local runner may load `.env.local` into process memory when needed.
- Access Key values do not enter repo files, docs, examples, Console data, safe outputs, or logs.
- Only a short safe preview may be printed by the local runner.

## 4. Execution Flow

The controlled flow is:

1. `VideoSkillRequest`
2. Manual Gate confirmed
3. video real-run preflight
4. controlled single wrapper call
5. status/result normalization
6. safe adapter result
7. safe result files

The run script writes only safe JSON files under `hermes_console/data/video_real_runs/mock_video_task_001/`.

## 5. Success Safe Fields

Success or async-safe status may include only:

- `status`
- safe video link
- web task link
- thumbnail link
- `duration_seconds`
- `aspect_ratio`
- safe message

Raw response data is blocked.

## 6. Failed Safe Fields

Failure output may include only:

- safe error code
- safe message
- `failure_review.summary`
- `failure_review.safe_reason`
- `failure_review.next_action`
- `retryable`

Raw error stacks and raw response payloads are blocked.

## 7. Explicit Non-goals

This phase does not add:

- batch video
- video retry
- Console display enhancement
- Feishu push
- provider UI
- multi-provider fallback
- StoryboardAgent

## 8. Phase 13V-7A Status Follow-up Relation

Phase 13V-7A may query the existing Phase 13V-6A task state through the status-query path only.

It must not submit a new task, retry the existing task, write raw status payloads, or expose credentials.

## 9. Phase 13V-7B Manual Web Reconciliation Relation

Phase 13V-7B records manual web confirmation that the existing Phase 13V-6A task succeeded on the web page.

Hermes still must not fabricate a direct video link when the automated parser has not extracted one.
