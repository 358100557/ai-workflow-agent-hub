# Hermes V0.4 Batch Image Adapter Plan

本文档记录对 `projects/batch_image_tool` 的只读侦察结论，以及 Hermes V0.4 接入真实批量生图工具前的适配方案。当前阶段不真实生图、不调用外部 API、不发送飞书。

## 1. 现有 batch_image_tool 结构概览

重点目录：

- `projects/batch_image_tool/cli/`：Skill CLI 入口。
- `projects/batch_image_tool/core/`：任务 schema、配置解析、执行 adapter、结果写入。
- `projects/batch_image_tool/providers/`：APIMart、Banana2、OpenAI Compatible 等 provider。
- `projects/batch_image_tool/configs/`：Skill `task.json` 示例和测试配置。
- `projects/batch_image_tool/scripts/`：回归、dry-run、真实单图/小批量测试脚本。
- `projects/batch_image_tool/task_queue/`：pending/running/completed/failed 队列层。
- `projects/batch_image_tool/ui_agent_dashboard/`：本地 Dashboard，创建 pending 任务并调用队列。
- `projects/batch_image_tool/output/`、`projects/batch_image_tool/outputs/`：历史输出和生成结果目录。
- `projects/batch_image_tool/logs/`：CLI result JSON 和日志默认目录。

未发现：

- `batch_stage_b.py`
- `run_video_one.py`
- 根目录 `task_list.csv`
- `projects/batch_image_tool/config/`

实际配置目录是 `projects/batch_image_tool/configs/`。

## 2. 找到的可调用入口

### 推荐入口：Skill CLI

文件：

```text
projects/batch_image_tool/cli/run_batch_image_skill.py
```

用法示例：

```powershell
python cli/run_batch_image_skill.py --config configs/sample_task.json --dry-run --verbose
python cli/run_batch_image_skill.py --config configs/sample_task.json --dry-run --output output/test_preview
python cli/run_batch_image_skill.py --config configs/sample_task.json --dry-run --provider banana
```

支持参数：

- `--config`：读取 Skill `task.json`
- `--intent-text` / `--intent-file`：自然语言入口
- `--dry-run`：只解析、预览、写 result JSON，不调用 provider
- `--output`：覆盖输出目录
- `--provider`：覆盖 provider
- `--model`：intent 模式覆盖模型
- `--intent-parser`：`rule` / `llm` / `auto`
- `--allow-real-execution`：intent 模式允许真实执行
- `--verbose`：输出详细日志

结论：当前批量生图工具有命令行入口，不是只能通过 Dashboard 触发。

### 队列入口

文件：

```text
projects/batch_image_tool/task_queue/run_queue.py
projects/batch_image_tool/task_queue/import_intents.py
```

队列任务流：

```text
task_queue/pending/*.json
  -> run_queue.py
  -> cli/run_batch_image_skill.py --intent-text ...
  -> task_queue/completed 或 task_queue/failed
```

队列支持：

- `intent_text`
- `intent_parser`
- `dry_run`
- `allow_real_execution`
- `provider`
- `reference_images`
- `output_name`

### Dashboard 入口

文件：

```text
projects/batch_image_tool/ui_agent_dashboard/server.py
projects/batch_image_tool/ui_agent_dashboard/start_dashboard.py
```

Dashboard API：

- `POST /api/create_task`：创建 `task_queue/pending/{task_id}.json`
- `POST /api/run_queue`：调用 `task_queue/run_queue.py --max-tasks 1 --dry-run`
- `GET /api/task?id=...`：查看任务详情

结论：Dashboard 只是队列层前端，不是唯一入口。V0.4 不建议从 Hermes 直接驱动 Dashboard。

### 专用 ASK ECHO CSV 入口

文件：

```text
projects/batch_image_tool/scripts/run_ask_echo_batch.py
```

支持参数：

- `--csv`
- `--batch-id`
- `--round`
- `--provider`
- `--model`
- `--resolution`
- `--dry-run`
- `--allow-missing-references`
- `--verbose`

该入口偏专用广告批处理 CSV，不适合作为 Hermes V0.4 的通用 image_generation 默认入口。

## 3. 输入参数分析

Skill `task.json` 顶层字段：

| 字段 | 说明 |
| --- | --- |
| `project_name` | 项目名 |
| `task_name` | 任务名，用于日志和 result 文件命名 |
| `api_provider` | `apimart` / `banana2` / `openai_compatible` / `jimeng` |
| `model_name` | provider 模型名 |
| `mode` | `text2image` / `image2image` / `edit` |
| `prompt_template` | 可为空 |
| `rules` | 附加规则，可为空 |
| `aspect_ratio` | `1:1` / `4:5` / `9:16` / `16:9`，CLI 额外支持 `4:3` |
| `count` | 生成数量 |
| `output_dir` | 输出目录 |
| `naming_rule` | 文件命名前缀、后缀、起始编号、扩展名 |
| `retry_count` | 重试次数 |
| `dry_run` | 配置级 dry-run |
| `allow_real_execution` | 真实执行开关 |
| `allow_small_batch` | `count > 1` 的真实执行开关 |
| `global_options` | resolution、parser、fidelity 等 |
| `tasks` | 子任务数组 |

`tasks[]` 字段：

| 字段 | 说明 |
| --- | --- |
| `task_id` | 子任务 ID |
| `prompt` | prompt 文本 |
| `references` | 参考图路径数组 |
| `negative_prompt` | 负面词 |
| `seed` | 可选 |
| `output_name` | 可选；为空则按 naming_rule 生成 |
| `metadata` | 额外信息 |
| `overrides` | provider、mode、model、aspect_ratio 等覆盖项 |

provider 真实执行最终调用形态：

```text
provider.generate_image(
  prompt=final_prompt,
  output_dir=...,
  prefix=...,
  suffix=...,
  start_index=...,
  aspect_ratio=...,
  resolution=...,
  model_name=...,
  reference_images=...,
  mode=...,
)
```

## 4. 输出目录分析

Skill CLI dry-run：

- 默认结果 JSON：`projects/batch_image_tool/logs/{timestamp}_{task_name}_result.json`
- 默认日志：`projects/batch_image_tool/logs/{timestamp}_{task_name}.log`
- 预览输出路径写入 result JSON 的 `task_preview`
- dry-run 不生成真实图片

Skill CLI 真实执行：

- 图片输出到 `task.json.output_dir` 或 `--output` 覆盖目录
- `output_paths` 写入 result JSON
- 真实执行有 guardrails：必须 `allow_real_execution=true`，`count>1` 还需要 `allow_small_batch=true`

Dashboard / Queue：

- 队列状态文件：`projects/batch_image_tool/task_queue/{pending,running,completed,failed}/`
- 队列日志：`projects/batch_image_tool/task_queue/logs/`
- Dashboard 上传参考图：`projects/batch_image_tool/ui_agent_dashboard/uploads/`

历史输出目录：

- `projects/batch_image_tool/output/`
- `projects/batch_image_tool/outputs/`

## 5. Hermes execution_plan.json 到 batch_image_tool 参数映射表

| Hermes execution_plan 字段 | batch_image_tool Skill config 字段 | 建议映射 |
| --- | --- | --- |
| `task_id` | `task_name` / `tasks[0].task_id` | `task_name=task_id`，子任务 ID 可为 `{task_id}_001` |
| `task_type` | `metadata.task_type` | 写入 `tasks[0].metadata.task_type` |
| `count` | `count` | 原样映射 |
| `aspect_ratio` | `aspect_ratio` | 原样映射，需限制在支持列表 |
| `prompt` | `tasks[0].prompt` | 原样映射；也可写入 `prompt_template` |
| `negative_prompt` | `tasks[0].negative_prompt` | 原样映射 |
| `reference_images[].path` | `tasks[0].references` | 取 path 列表 |
| `reference_images[].role` | `tasks[0].metadata.reference_roles` | 保留角色信息 |
| `output_dir` | `output_dir` | 可映射到 Hermes output 下的子目录，或 batch 工具目录内相对路径 |
| `intended_outputs[0].filename` | `naming_rule` | 用 prefix/suffix/start_index 近似生成 |
| `provider` | `api_provider` | Hermes 当前 provider 是 future 占位；V0.4 需显式选择默认 `apimart` 或从 metadata 读取 |
| `mode` | `mode` | 有参考图时建议 `image2image`，无参考图时 `text2image` |

建议生成的 batch Skill config 结构：

```json
{
  "project_name": "hermes",
  "task_name": "task_YYYYMMDD_HHMMSS",
  "api_provider": "apimart",
  "model_name": "gpt-image-2",
  "mode": "text2image",
  "prompt_template": "",
  "rules": "",
  "aspect_ratio": "4:5",
  "count": 4,
  "output_dir": "output/hermes/task_YYYYMMDD_HHMMSS/images",
  "naming_rule": {
    "prefix": "image",
    "suffix": "",
    "start_index": 1,
    "padding": 3,
    "extension": "png"
  },
  "retry_count": 0,
  "dry_run": true,
  "allow_real_execution": false,
  "allow_small_batch": false,
  "global_options": {
    "resolution": "1k",
    "auto_open_output_dir": false,
    "fidelity_mode": "standard",
    "single_validation_mode": false,
    "parser": "hermes_v0.4_adapter"
  },
  "tasks": [
    {
      "task_id": "task_YYYYMMDD_HHMMSS_001",
      "prompt": "...",
      "references": [],
      "negative_prompt": "",
      "output_name": "",
      "metadata": {
        "source": "hermes",
        "hermes_execution_plan": "..."
      },
      "overrides": {}
    }
  ]
}
```

## 6. 推荐 V0.4 实现方案

推荐做法：在 Hermes 内新增 adapter，不大改 `batch_image_tool`。

### Phase 1：plan -> batch config

新增模块建议：

```text
hermes/adapters/batch_image_tool_adapter.py
```

职责：

1. 读取 Hermes `execution_plan.json`
2. 生成 batch Skill config：
   - 建议路径：`output/hermes/{task_id}/batch_image_tool_task.json`
3. 默认 `dry_run=true`
4. 默认 `allow_real_execution=false`
5. 默认 provider 可先用 `apimart`，后续从 `task.metadata.provider` 或 CLI 参数覆盖
6. 默认 model 可先写 `gpt-image-2`，或在 adapter 中读取 batch 工具 provider 默认模型

### Phase 2：Hermes 调用 batch CLI dry-run

在 `image_generation_executor` 或 runner 中调用：

```powershell
python projects\batch_image_tool\cli\run_batch_image_skill.py --config output\hermes\{task_id}\batch_image_tool_task.json --dry-run --verbose
```

V0.4 建议仍强制 `--dry-run`，只验证参数、预览和 result JSON。

### Phase 3：读取 batch result

从 CLI stdout 提取：

```text
result_json: ...
log_path: ...
```

写回 Hermes `result.json`：

- `batch_config_path`
- `batch_result_json_path`
- `batch_log_path`
- `batch_returncode`
- `batch_stdout_tail`
- `batch_stderr_tail`

### Phase 4：真实执行再后置

真实执行建议放到 V0.5 或更晚版本，需要显式开关：

- Hermes task metadata：`allow_real_execution=true`
- batch config：`allow_real_execution=true`
- `count > 1` 时：`allow_small_batch=true`
- CLI 不加 `--dry-run`

## 7. 当前风险点

- `batch_image_tool` 的 provider 配置依赖 `.env`，Hermes 不应读取或打印真实密钥。
- 真实执行会产生费用，V0.4 必须强制 dry-run。
- batch Skill config 的 `output_dir` 是相对 batch 工具项目根解析还是当前工作目录解析，需要在 V0.4 dry-run 中验证。建议 adapter 直接写绝对路径或以 batch 工具项目根为准。
- `reference_images` 当前最多实际送 provider 的数量通常为 3，Hermes plan 可能包含更多参考图，需要 adapter 截断或标记。
- `aspect_ratio` 需要限制到 batch 工具支持值：`1:1` / `4:5` / `9:16` / `16:9`，CLI 额外支持 `4:3`。
- batch CLI result JSON 默认写入 `projects/batch_image_tool/logs/`，Hermes 需要记录路径，不应假设它在 Hermes output 目录。
- Dashboard 队列入口偏自然语言 `intent_text`，不适合直接消费 Hermes V0.3 的结构化 `execution_plan.json`。
- ASK ECHO CSV 入口是专用工作流，不适合作为通用 Hermes image_generation 默认入口。

## 8. 下一步 Codex 实现建议

建议 Hermes V0.4 只实现 dry-run adapter：

1. 新增 `hermes/adapters/batch_image_tool_adapter.py`
2. 增加函数：
   - `build_batch_image_tool_config(execution_plan_path: str) -> dict`
   - `write_batch_image_tool_config(plan: dict, output_path: str) -> str`
   - `run_batch_image_tool_dry_run(config_path: str) -> dict`
3. 修改 `image_generation_executor`：
   - 保留现有 `execution_plan.json`
   - 写出 `batch_image_tool_task.json`
   - 调用 batch CLI 时默认强制 dry-run
   - 把 batch CLI result/log 路径写入 Hermes `result.json`
4. 不修改 `projects/batch_image_tool` 核心执行代码。
5. 不接 Dashboard。
6. 不真实生图。
7. 先用一条 Hermes 任务验证 batch CLI dry-run 成功，再考虑 V0.5 真实执行。

