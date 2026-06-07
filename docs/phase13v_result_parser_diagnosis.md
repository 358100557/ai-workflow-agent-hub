# Phase 13V-8A Result Parser Diagnosis

## 1. Background

Phase 13V-6A submitted one controlled single-video `text_to_video` real-run and saved a safe web task link.

Phase 13V-7A performed an automated status follow-up on that existing task. Hermes normalized the follow-up to `failed` with safe reason `SAFE_PROVIDER_REJECTED` and did not obtain a completed direct video link.

Phase 13V-7B recorded a manual web check confirming that the existing web task completed and the video was generated successfully on the web page.

## 2. Diagnosis Goal

Phase 13V-8A diagnoses why Hermes status-query handling did not produce a completed direct video link while the web task itself succeeded.

This phase only compares safe artifacts and records parser diagnosis. It does not query the provider, submit work, retry, or fix result extraction.

## 3. Current Conclusion

The video generation itself succeeded on the web page.

Hermes did not obtain a direct `video_url` from the current status follow-up. The issue is therefore in the status-query surface, the parser mapping, or the safe extraction assumptions.

## 4. Possible Causes

- The status-query response structure differs from the parser mapping.
- The completed video field returned by `get_thread` is not one of the fields currently checked by Hermes.
- The web page can display a completed result while the status endpoint does not expose a direct video URL.
- The task, thread, or run identifier mapping may be incomplete.
- The parser only checks a limited set of field names and should consider safe candidate fields.

## 5. Safety Principles

- Do not save raw result payloads.
- Do not save raw status payloads.
- Do not print Access Key values.
- Do not submit a new task.
- Do not retry the task.
- Do not fabricate a direct `video_url`.
- Keep the safe web task link as the current fallback display link.

## 6. Recommended Next Steps

- Add safe parser candidate field mapping for completed video result fields.
- Add a field-name-only diagnostic mode that records paths, not values.
- Let Console read-only display show safe web task link plus manual web status first.
- If a direct video URL is required, design safe result extraction in a separate phase.

## 7. Phase 13V-8B Field-name-only Relation

Phase 13V-8B implements the field-name-only diagnostic mode recommended here.

It records safe artifact field paths and candidate parser field names only; it does not record values or raw provider responses.
