# Hermes V0.2

Hermes V0.2 提供任务执行器骨架，用 dry-run 执行闭环验证任务读取、状态更新、结果写入和飞书通知。

## 当前能力

- 读取已有 `task.json`
- dry-run 执行任务
- 写入 `result.json`
- 更新 `task.json` status
- 飞书通知 `running` / `success` / `failed`

## 当前不做

- 不真实调用生图 API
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

3. 检查：

- `task.json` status 是否变成 `success`
- `output/hermes/{task_id}/result.json` 是否生成
- 飞书是否收到 `running` 和 `success` 通知

