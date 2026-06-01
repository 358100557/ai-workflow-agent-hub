# AI Agent 本地工作区

这个工作区用于长期管理本地 AI Agent 工作流，重点覆盖批量生图、视频生成、Prompt 资产沉淀、素材整理、Codex 任务卡、项目封存和过程日志。

工作区的目标是让 Hermes、Codex Agent 和人工操作之间形成稳定协作：输入任务进入 `inbox_tasks`，项目代码和工作流放入 `projects`，可复用提示词沉淀到 `prompts`，素材集中到 `assets`，生成结果统一进入 `outputs`，已完成或暂停的项目封存到 `archive`，关键变更记录在 `logs`。

## 目录说明

| 目录 | 用途 |
| --- | --- |
| `inbox_tasks` | 临时任务卡、待处理需求、从聊天中整理出来的 Codex 指令。 |
| `projects` | 长期项目目录，每个项目保持独立代码、配置、说明和输出入口。 |
| `projects/batch_image_tool` | 批量生图工具、图片生成脚本、任务队列和结果整理逻辑。 |
| `projects/video_pipeline` | 视频生成工作流、分镜、镜头参数、渲染脚本和自动化管线。 |
| `projects/prompt_library` | Prompt 资产库相关工具、索引、版本整理脚本。 |
| `projects/finance_dashboard` | 金融看板、数据分析、报表展示类项目。 |
| `projects/game_projects` | 游戏原型、互动演示、玩法实验和前端小游戏。 |
| `prompts` | 可复用 Prompt 资产库，按业务场景分类保存。 |
| `prompts/golf_ads` | 高尔夫广告、生图、产品展示相关 Prompt。 |
| `prompts/bag_replacement` | 球包替换、商品替换、局部编辑类 Prompt。 |
| `prompts/video_keywords` | 视频关键词、分镜关键词、镜头语言和动态描述 Prompt。 |
| `assets` | 原始素材区，原则上只放可复用输入素材，不放临时输出。 |
| `assets/product_images` | 产品图、商品图、SKU 图片、待替换主体。 |
| `assets/reference_images` | 风格参考图、场景参考图、构图参考图。 |
| `assets/source_videos` | 原始视频、参考视频、待剪辑视频和镜头素材。 |
| `outputs` | AI 生成结果和脚本产物的统一出口。 |
| `outputs/images` | 图片生成结果、批量生图输出、编辑后的图片。 |
| `outputs/videos` | 视频生成结果、预览片、最终片和中间渲染结果。 |
| `archive` | 已完成、暂停或废弃项目的封存目录。 |
| `logs` | 工作区变更日志、执行记录、排障记录。 |
| `scripts` | 工作区维护脚本、检查脚本、批处理入口。 |
| `docs` | 工作区规则、SOP、任务模板和长期文档。 |

## 日常使用流程

1. 把新需求整理成任务卡，放入 `inbox_tasks`，或直接发给 Codex。
2. 明确任务归属项目，例如 `projects/batch_image_tool` 或 `projects/video_pipeline`。
3. 把输入素材放入 `assets` 下对应目录，不要散放在项目根目录。
4. 把可复用 Prompt 写入 `prompts`，并记录用途、输入、输出、禁忌项和版本。
5. 让 Codex 按任务卡执行，修改项目文件、生成脚本或整理结果。
6. 生成文件统一放入 `outputs/images` 或 `outputs/videos`。
7. 重要变更写入 `logs/change_log.md`。
8. 项目阶段完成后，把稳定版本或历史包移动到 `archive`。

## Codex 接任务的标准格式

建议所有复杂任务都使用任务卡格式，减少口头描述带来的歧义。

```text
任务名：
项目：
优先级：
输入文件：
目标：
约束：
不要修改：
输出要求：
手动验证步骤：
```

任务卡应尽量写清楚输入位置、预期输出位置、哪些文件不能改、是否允许联网、是否允许安装依赖、是否需要运行检查脚本。

## 使用原则

- 不把临时文件堆在根目录。
- 不把素材、输出、脚本和文档混放。
- 重要 Prompt 必须版本化。
- 批量任务必须保留输入清单和输出路径。
- 视频工作流必须保留分镜、参数和最终导出文件。
- Codex 修改过的关键文件应在日志中记录。
# Hermes V0.9 Local Task Inbox

Hermes V0.9 adds a local task workspace and state machine:

```text
hermes_workspace/
  inbox/
  running/
  done/
  failed/
  logs/
  outputs/
```

Task flow:

```text
created -> running -> success
created -> running -> failed
```

Run one inbox scan:

```powershell
python hermes_watch.py --once
```

Run the demo task:

```powershell
Copy-Item examples\task_v09_demo_001.json hermes_workspace\inbox\task_v09_demo_001.json -Force
python hermes_watch.py --once
```

Check results:

```powershell
dir hermes_workspace\done
dir hermes_workspace\failed
type hermes_workspace\logs\task_v09_demo_001.log
dir hermes_workspace\outputs\task_v09_demo_001
```

Default execution is dry-run. Real-run is only enabled when the task JSON has `"real_run": true` or the watcher is launched with:

```powershell
python hermes_watch.py --once --real-run
```

See `docs/HERMES_V09.md` and `docs/archive/Hermes_V0.9_task_inbox_state_machine.md`.
