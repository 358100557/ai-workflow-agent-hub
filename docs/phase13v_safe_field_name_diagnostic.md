# Phase 13V-8B Safe Field-name Diagnostic

## 1. Background

Phase 13V-8A confirmed that the existing video task succeeded on the web page, while Hermes still did not obtain a completed direct video link from automated follow-up.

The current gap is a result parser and status-query mapping problem, not a generation problem.

## 2. Design Goal

Phase 13V-8B establishes a field-name-only diagnostic mode.

The diagnostic records only field paths and candidate field names. It does not record field values, raw result payloads, raw status payloads, credentials, request bodies, or headers.

## 3. Why Field-name-only

Parser work needs to know which field paths should be considered in future safe extraction.

Field-name-only diagnostics provide that shape information without storing raw provider responses or sensitive values.

## 4. Candidate Field Types

The diagnostic separates candidate fields into:

- video link candidate fields
- web task link candidate fields
- status candidate fields
- failure review fields

These names are parser candidates only. They are not direct values and do not imply a completed direct video link is available.

## 5. Safety Boundary

- Do not save raw result payloads.
- Do not save raw status payloads.
- Do not save field values.
- Do not print Access Key values.
- Do not submit a new task.
- Do not retry the task.
- Do not fabricate a `video_url`.
- Keep `web_task_url` as the current safe fallback.

## 6. Relationship With Phase 13V-8A

Phase 13V-8A concluded that the parser needs repair or extension.

Phase 13V-8B prepares for that work by listing safe field path observations and candidate field names from existing safe artifacts only.

## 7. Next Steps

Next work can proceed to either:

- Phase 13V-8C safe candidate parser mapping.
- Console read-only lightweight display using current safe artifacts.

Any direct video URL extraction should remain a separate controlled phase.
