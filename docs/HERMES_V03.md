# Hermes V0.3

Hermes V0.3 新增 `image_generation_executor` 适配层，用于把 Hermes 任务转换成后续批量生图工具可消费的执行计划。

## 当前能力

- `task_type=image_generation` 时进入 `image_generation_executor`
- 不真实生图
- 只生成 `execution_plan.json`
- 生成 `result.json`
- 飞书通知仍可用
- `dry_run_executor` 保留作为 fallback

## 当前不做

- 不调用真实生图 API
- 不接 RunningHub
- 不接 Banana
- 不接 apimart
- 不接 Dashboard
- 不监听飞书消息
- 不上传 GitHub

## 手动验证步骤

1. 创建任务：

```powershell
python scripts\hermes_create_task.py "生成4张4:5高尔夫球包广告图，参考图在 references/bag01，户外自然光，高端商业摄影风格"
```

2. 执行任务：

```powershell
python scripts\hermes_run_task.py tasks\任务目录\task.json
```

3. 检查输出：

```text
output\hermes\任务ID\execution_plan.json
output\hermes\任务ID\result.json
```

4. 检查 `task.json`：

`status` 应为 `success`

5. 检查飞书：

应收到 `running` / `success` 通知

