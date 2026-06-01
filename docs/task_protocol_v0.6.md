# Hermes Task Protocol V0.6

V0.6 defines a flexible task protocol for changing image and media tasks while keeping one Hermes entrypoint.

## Standard Shape

```json
{
  "version": "0.6",
  "task_id": "auto",
  "task_type": "auto",
  "user_request": "",
  "source_images": [],
  "reference_images": [],
  "assets": [],
  "output_dir": "auto",
  "run_mode": "dry_run",
  "notify_feishu": true,
  "metadata": {}
}
```

## Field Rules

- `version`: protocol version, currently `"0.6"`.
- `task_id`: manual ID, or `"auto"` / empty for `hermes_YYYYMMDD_HHMMSS_xxxx`.
- `task_type`: defaults to `"auto"`. Suggested values include `auto`, `image_generation`, `image_edit`, `image_expand`, `image_variation`, `batch_image_generation`, `video_plan`, and `other`, but Hermes does not restrict future values.
- `user_request`: required. The original natural-language request is preserved exactly and must not be overwritten by later parsing.
- `source_images`: array of source images to edit, expand, resize, or preserve.
- `reference_images`: array of product, person, style, scene, or other reference images.
- `assets`: array reserved for videos, audio, CSV, docs, and other inputs.
- `output_dir`: manual output directory, or `"auto"` / empty for `outputs/hermes_runs/{task_id}/`.
- `run_mode`: `dry_run` or `real_run`. Missing values default to `dry_run`.
- `notify_feishu`: boolean, default `true`.
- `metadata`: object for extensibility, such as `created_from`, `priority`, `operator`, `notes`, `count`, `aspect_ratio`, or `provider`.

## Artifacts

Each run writes:

```text
outputs/hermes_runs/{task_id}/
  task.raw.json
  task.normalized.json
  validation.json
  execution_plan.json
  skill_task.json
  adapter_payload.json
  result.json
  logs/
    run.log
```

Failures also write:

```text
error.json
```

`error.json` contains `task_id`, `stage`, `message`, `detail`, and `timestamp`.

## Safety

Default execution is `dry_run`, which calls the batch image tool with `--dry-run`. Real image generation only happens when `run_mode` is explicitly `real_run`.

