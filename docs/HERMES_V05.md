# Hermes V0.5

Hermes V0.5 adds the minimal real-run switch for the local `batch_image_tool` adapter.

## Current Capabilities

- Defaults to dry-run
- Supports `--real-run`
- Supports `--provider`
- Default provider is `apimart`
- In real-run mode, Hermes calls `batch_image_tool` without `--dry-run`
- Real-run may call external APIs and consume credits

## Usage

Default dry-run:

```powershell
python scripts\hermes_run_task.py tasks\真实任务目录\task.json
```

Explicit dry-run with provider:

```powershell
python scripts\hermes_run_task.py tasks\真实任务目录\task.json --provider apimart
```

Real-run with APIMart:

```powershell
python scripts\hermes_run_task.py tasks\真实任务目录\task.json --real-run --provider apimart
```

Real-run with Banana:

```powershell
python scripts\hermes_run_task.py tasks\真实任务目录\task.json --real-run --provider banana
```

## Current Non-Goals

- No hard count limit
- No provider whitelist
- No multi-user permission system
- No Feishu message listening
- No GitHub upload

## Safety Behavior

Without `--real-run`, Hermes always calls:

```text
run_batch_image_skill.py --dry-run
```

With `--real-run`, Hermes removes `--dry-run` and writes a real-run enabled `skill_task.json` for the local batch image tool.

