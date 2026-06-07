# Phase 13V-8C Safe Candidate Parser Mapping

## 1. Background

Phase 13V-8B added a field-name-only diagnostic mode. It records candidate field names and field paths without storing field values. The candidate video link fields are:

- video_url
- result_url
- download_url
- asset_url
- file_url
- media_url
- play_url
- video_download_url
- output_url

The candidate status fields are:

- status
- state
- task_status
- generation_status
- progress_status

## 2. Design Goal

Phase 13V-8C converts those field names into safe parser mapping rules. The parser only accepts safe artifacts or safe response objects. It does not process raw results, raw status payloads, request bodies, headers, local secrets, or provider logs.

The goal is to let Hermes identify safe video result candidates and normalize them into a VideoSafeAdapterResult-style structure when a safe direct video link is present.

## 3. Candidate Field Categories

Video link candidates:

- video_url
- result_url
- download_url
- asset_url
- file_url
- media_url
- play_url
- video_download_url
- output_url
- safe_outputs.videos[].url

Web task link candidates:

- web_task_url
- task_url
- thread_url
- workspace_url

Status candidates:

- status
- state
- task_status
- generation_status
- progress_status

Failure review fields:

- failure_review.summary
- failure_review.safe_reason
- failure_review.next_action
- failure_review.error_codes
- errors[]

## 4. Normalization Rules

If a safe direct video link is present, the parser can normalize it into safe_outputs.videos[].

If only a web task link is present, the parser must not fabricate a video URL. It preserves the web task link, sets completed_video_link_obtained_by_hermes=false, and keeps safe_outputs.videos=[].

If the status is succeeded but no direct video URL exists, the parser marks parser_needs_fix_or_external_link_only=true so later phases can distinguish a completed web task from a missing direct link.

If the status is failed, the parser preserves safe errors and safe failure_review fields, with safe_outputs.videos=[].

Raw result payloads never enter this parser.

## 5. Safety Boundaries

- Do not save raw result.
- Do not save raw status.
- Do not run field-value diagnostics.
- Do not read Access Key material.
- Do not trigger new tasks.
- Do not retry.
- Do not fabricate video_url.
- Do not expose provider names, tokens, request bodies, headers, or internal paths.
- Only safe:// and placeholder:// direct video links are accepted as direct video output in this phase.

## 6. Relation To Phase 13V-8B

Phase 13V-8B records safe field names and paths.

Phase 13V-8C turns those field names into a safe candidate parser module, example inputs/outputs, and a verifier. It still does not read raw values or query the existing video task.

## 7. Next Step

If this parser mapping remains stable, the next phase can add a Console read-only lightweight display that shows safe status, safe web task link fallback, and safe parser diagnosis state.

If direct video URL extraction is required later, it must be designed as a separate safe extraction phase.
