# Phase 14-5B Provider Output Mapping Fix

## Design Goal

Phase 14-5B fixes the safe output mapping gap in the Phase 14 controlled batch image real-run wrapper. The goal is to let the batch wrapper collect safe image outputs from single-image real-run safe artifacts and normalize them into `safe_outputs.images[]`.

## Current Problem

- Phase 14-4A sent 4 items through the controlled single-image execution entry.
- The batch result still produced `safe_outputs.images=[]`.
- The batch failure reason was `EMPTY_OUTPUT`.
- Phase 14-5A completed failed item review, result reconciliation, and provider output diagnosis.
- This phase does not rerun the batch. It only repairs safe output mapping and collection.

## Single-image Safe Output Shapes

The mapper may inspect only safe artifacts, not raw provider responses. Allowed safe input shapes include:

- `safe_result.safe_outputs.images[]`
- `adapter_result.safe_outputs.images[]`
- `outputs.images[]`
- `result.images[]`
- `artifacts.images[]`
- `file_outputs.images[]`
- `image_path` or `image_url` when already confirmed as a safe artifact field
- local safe file references from confirmed output directories

## Batch Image Safe Output Mapper

The mapper extracts displayable image outputs from one item safe artifact and normalizes them into:

```json
{
  "item_id": "item_001",
  "url": "safe://example-image/item_001.png",
  "type": "image",
  "aspect_ratio": "9:16",
  "source": "safe_output_mapping"
}
```

`source_path` may be retained as a field path such as `safe_outputs.images[0].url`. It is not a filesystem path.

## Mapping Rules

- Prefer `safe_outputs.images[]`.
- Then inspect `outputs.images[]`.
- Then inspect `artifacts.images[]` and `file_outputs.images[]`.
- If a safe local output reference exists, map it as a safe file reference.
- Do not read raw result.
- Do not read provider payload.
- Do not save stdout or stderr.
- Do not expose internal paths.
- If a field cannot be confirmed safe, do not map it.
- If no safe image output exists, keep `EMPTY_OUTPUT`.

## EMPTY_OUTPUT Fix Boundary

This phase only fixes mapping. If existing safe artifacts do not contain any safe image output, the mapped result remains `EMPTY_OUTPUT`.

The mapper must not fabricate image links, rewrite failed items into success without a safe image candidate, or treat missing output as success.

## Relation To Phase 14-4A

Phase 14-4A verified that the controlled batch item-by-item execution path can enter the single-image entry.

Phase 14-5B repairs the safe output collection logic used by that batch wrapper. The real execution entry is unchanged.

## Relation To Phase 14-5A

Phase 14-5A diagnosed `EMPTY_OUTPUT` and identified output mapping as a likely fix area.

Phase 14-5B turns that diagnosis into a safe candidate mapper and verification coverage.

## Safety Boundary

- No real execution.
- No provider call.
- No `.env.local` read.
- No raw result storage.
- No secret exposure.
- No internal path exposure.
- No protected bridge modification.

## Temporary Thresholds

`initial_max_batch_items=4` remains a Phase 14 MVP / preview / mock / first controlled real-run safety threshold. It is not a permanent Hermes batch limit. Later cost guard, concurrency limit, failure handling, and history tracking can support 8, 12, 20+, or another configured value.
