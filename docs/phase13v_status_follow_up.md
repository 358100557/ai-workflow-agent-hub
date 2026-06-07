# Phase 13V-7A Status Follow-up

## 1. Design Goal

Phase 13V-7A performs a controlled status follow-up for the existing `mock_video_task_001` task submitted in Phase 13V-6A.

The phase only queries the existing task state and safely normalizes the result for future Console read-only use. It does not submit, create, generate, retry, or start a new video task.

## 2. Current Phase Scope

- Query only an existing single video task.
- Do not generate a new video.
- Do not enable batch video.
- Do not enable `image_to_video` real-run.
- Do not automatically retry.
- Do not make a Console UI change.
- Do not send Feishu notifications.
- Write only safe follow-up artifacts.

## 3. Status Flow

Supported normalized statuses:

- `queued`
- `running`
- `succeeded`
- `failed`
- `unknown`

The follow-up runner treats the status query as read-only. If no safe completed video link is found, it keeps the task in `queued` or `running` instead of inventing a result link.

## 4. Completed Result

If the existing task has completed and a safe video link is visible:

- `safe_adapter_result.follow_up.json` uses `ok=true`.
- `status` is `succeeded`.
- `safe_outputs.videos[]` contains the safe video link.
- The safe web task link may be retained.
- `raw_blocked=true`.

## 5. Unfinished Result

If the existing task is still `queued` or `running`:

- `safe_adapter_result.follow_up.json` uses `ok=true`.
- `safe_outputs.videos=[]`.
- `status_info.web_task_url` is retained when available.
- No fake `video_url` is written.
- `raw_blocked=true`.

## 6. Failed Result

If the status query returns a safe failed state or the follow-up cannot complete safely:

- `safe_adapter_result.follow_up.json` uses `ok=false`.
- `safe_outputs.videos=[]`.
- `errors[]` contains safe error codes only.
- `failure_review.follow_up.json` is written.
- Raw error details, process output, request bodies, and network metadata are not written.

## 7. Safety Boundary

- Access Key values do not enter the repository, UI, safe outputs, logs, or examples.
- The status query does not submit a new task.
- Raw status payloads are not written.
- Batch video remains blocked.
- `.env.local` must remain unstaged and untracked.
- Console may only read normalized safe artifacts in later phases.

## 8. Relation to Phase 13V-6A

Phase 13V-6A completed the controlled single `text_to_video` submission and wrote the initial safe status artifacts.

Phase 13V-7A only follows up on that existing task using the safe web task context already present in Phase 13V-6A outputs.

## 9. Later Phase Relation

Phase 13V-8A may add a read-only Console status view or notification design.

Those later steps must still keep raw results, credentials, batch video, provider UI selection, and direct UI calls out of scope unless a separate controlled phase explicitly enables them.

## 10. Phase 13V-7B Manual Web Reconciliation

Phase 13V-7B records that manual web checking confirmed the existing task succeeded on the web page.

This does not change the Phase 13V-7A automated follow-up result: Hermes still did not obtain a completed direct video link and the status-query parser needs diagnosis.

## 11. Phase 13V-8A Parser Diagnosis

Phase 13V-8A diagnoses the parser gap using safe artifacts only.

It does not run status query again, does not submit a new task, and does not store raw response payloads.

## 12. Phase 13V-8B Field-name-only Diagnostic

Phase 13V-8B reads existing safe artifacts and records field paths only.

It keeps the 13V-7A follow-up status unchanged and does not perform a new status query.
