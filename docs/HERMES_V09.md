# Hermes V0.9 Local Task Inbox and State Machine

Hermes V0.9 adds a local task workspace and a small task state machine. It does not change the V0.5 real-run chain, the V0.6 task protocol, the V0.7 Feishu text entry, or the V0.8 Feishu listener.

## Workspace

The watcher creates this structure when it starts:

```text
hermes_workspace/
  inbox/
  running/
  done/
  failed/
  logs/
  outputs/
```

## Task Format

Minimal V0.9 task:

```json
{
  "task_id": "task_v09_demo_001",
  "status": "created",
  "type": "image_generation",
  "prompt": "生成一张高端高尔夫球包产品广告图，真实摄影风格",
  "real_run": false,
  "created_at": "",
  "updated_at": ""
}
```

The watcher converts this into a V0.6-compatible task before running it:

- `type` maps to `task_type`
- `prompt` maps to `user_request`
- `real_run: false` maps to `run_mode: dry_run`
- `real_run: true` maps to `run_mode: real_run`
- missing `output_dir` defaults to `hermes_workspace/outputs/{task_id}`

## State Machine

Success path:

```text
created -> running -> success
```

Failure path:

```text
created -> running -> failed
```

Every state change updates `updated_at`. Failed tasks also get an `error` field.

## Usage

Copy the demo task into the inbox:

```powershell
Copy-Item examples\task_v09_demo_001.json hermes_workspace\inbox\task_v09_demo_001.json
```

Run the watcher once:

```powershell
python hermes_watch.py --once
```

Check completed tasks:

```powershell
dir hermes_workspace\done
```

Check failed tasks:

```powershell
dir hermes_workspace\failed
```

Check per-task logs:

```powershell
type hermes_workspace\logs\task_v09_demo_001.log
```

Check generated outputs:

```powershell
dir hermes_workspace\outputs\task_v09_demo_001
```

## Dry-run and Real-run

Default behavior is dry-run.

A task only runs real generation if either:

- the task file explicitly contains `"real_run": true`
- the watcher is launched with `--real-run`

Examples:

```powershell
python hermes_watch.py --once
python hermes_watch.py --once --real-run
```

V0.9 disables Feishu notification while processing local inbox tasks by calling the existing run-task logic with `notify_override=False`.
