# Hermes V0.4

Hermes V0.4 adds a dry-run adapter from Hermes `execution_plan.json` to the existing local `batch_image_tool` Skill CLI.

## Current Capabilities

- Reads Hermes `execution_plan.json`
- Converts it into `batch_image_tool` `skill_task.json`
- Calls `run_batch_image_skill.py --dry-run`
- Writes `adapter_result.json`
- Records adapter call result in Hermes `result.json`

## Current Non-Goals

- No real image generation
- No external API calls
- No GitHub upload
- No Feishu message listening
- No changes to `batch_image_tool` core business logic

## Manual Verification

1. Create a Hermes task:

```powershell
python scripts\hermes_create_task.py "生成4张4:5高尔夫球包广告图，参考图在 references/bag01，户外自然光，高端商业摄影风格"
```

2. Run the task:

```powershell
python scripts\hermes_run_task.py tasks\真实任务目录\task.json
```

3. Check output files:

```text
output\hermes\任务ID\execution_plan.json
output\hermes\任务ID\skill_task.json
output\hermes\任务ID\adapter_result.json
output\hermes\任务ID\result.json
```

Note: replace `真实任务目录` with the actual generated `task_xxx` directory name.

