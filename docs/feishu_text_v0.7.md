# Hermes V0.7 Feishu Text

## Goal

Hermes V0.7 turns a Feishu text message into a V0.6 `task.json`, saves it locally, runs the V0.6 `run-task` dry-run path, and formats a success or failed reply.

## Text To Task

Feishu text is converted to:

```json
{
  "version": "0.6",
  "task_id": "auto",
  "task_type": "auto",
  "user_request": "original Feishu text",
  "source_images": [],
  "reference_images": [],
  "assets": [],
  "output_dir": "auto",
  "run_mode": "dry_run",
  "notify_feishu": true,
  "metadata": {
    "created_from": "feishu_text",
    "source": "feishu",
    "priority": "normal",
    "forced_dry_run_by_v0_7": true
  }
}
```

The original text is preserved in `user_request`.

## Why Dry-run Is Forced

V0.7 is the Feishu remote task-creation baseline. To avoid accidental API calls or credit usage, V0.7 always overwrites `run_mode` to `dry_run`, even when the Feishu text says `real-run`, `real_run`, `真实生成`, `调用 apimart`, or `run_mode=real_run`.

Real-run from Feishu should be added later in V0.8.

## Simulated Command

```powershell
python -m hermes.cli feishu-text "生成一张高端高尔夫球包广告图，4:5，真实球场，自然光，dry-run"
```

## Output Locations

The Feishu task file is saved under:

```text
tasks/feishu_inbox/
```

The V0.6 run artifacts are saved under:

```text
outputs/hermes_runs/{task_id}/
  task.raw.json
  task.normalized.json
  validation.json
  execution_plan.json
  skill_task.json
  adapter_payload.json
  result.json
  logs/run.log
```

On failure, Hermes writes `error.json`.

## Current Limitations

- No image attachment parsing
- No multi-turn Bot dialog
- No queue system
- No buttons, cards, or menus
- No GitHub upload
- No real image generation from Feishu text in V0.7

