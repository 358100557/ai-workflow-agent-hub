# Hermes V0.1

Hermes V0.1 提供最小任务创建闭环：从自然语言输入创建标准任务包，并通知飞书任务群。

## 当前能力

- 自然语言创建任务
- 规则解析 `count` / `aspect_ratio` / `task_type` / `reference_dir`
- 写入 `task.json`
- 写入 `final_prompt.txt`
- 写入 `reference_manifest.json`
- 发送飞书任务创建通知

## 当前不做

- 不真实生图
- 不监听飞书消息
- 不接 Dashboard
- 不调用外部 LLM

## 使用方式

```powershell
python scripts\hermes_create_task.py "生成4张4:5高尔夫球包广告图，参考图在 references/bag01，户外自然光，高端商业摄影风格"
```

没有传入命令行参数时，脚本会进入交互输入：

```powershell
python scripts\hermes_create_task.py
```

## 输出文件

任务会写入：

- `tasks/{task_id}/task.json`
- `tasks/{task_id}/final_prompt.txt`
- `tasks/{task_id}/reference_manifest.json`

`reference_manifest.json` 只扫描 `.jpg` / `.jpeg` / `.png` / `.webp` 文件。参考图目录不存在时不会报错，V0.1 会写入空 manifest。

## 下一步规划

- V0.2：读取 `task.json` 并调用批量生图工具
- V0.3：执行成功/失败后回传飞书
- V0.4：飞书消息触发 Hermes 创建任务

