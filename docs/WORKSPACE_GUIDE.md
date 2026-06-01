# 工作区使用指南

## 核心原则

这个工作区服务于长期 AI Agent 协作，不是一次性临时目录。所有任务都应遵循输入清楚、过程可追踪、输出可复用、项目可封存的原则。

## 推荐工作流

1. 收集需求
   - 简单任务可以直接在聊天中说明。
   - 复杂任务建议先放入 `inbox_tasks`，使用 `docs/CODEX_TASK_TEMPLATE.md` 模板。

2. 放置输入
   - 产品图放入 `assets/product_images`。
   - 参考图放入 `assets/reference_images`。
   - 原始视频放入 `assets/source_videos`。
   - 不建议把输入素材直接放进 `outputs`。

3. 选择项目
   - 批量图片任务进入 `projects/batch_image_tool`。
   - 视频流程进入 `projects/video_pipeline`。
   - Prompt 整理进入 `projects/prompt_library`。
   - 金融看板进入 `projects/finance_dashboard`。
   - 游戏和互动原型进入 `projects/game_projects`。

4. 执行任务
   - Codex 应先读取任务卡和项目说明。
   - 修改前确认相关文件范围。
   - 生成结果放入 `outputs`。
   - 关键变更写入 `logs/change_log.md`。

5. 归档项目
   - 阶段完成后，将稳定版本、说明、输入样例和输出样例打包到 `archive`。
   - 归档目录名建议格式：`项目名_YYYYMMDD_说明`。

## 命名建议

- 日期使用 `YYYYMMDD`。
- 批量任务使用 `batch_用途_日期`。
- Prompt 文件使用 `场景_用途_v版本.md`。
- 输出图片使用 `任务名_序号.png` 或 `任务名_序号.jpg`。
- 输出视频使用 `任务名_版本.mp4`。

## Agent 协作注意事项

- 需要联网、安装依赖、调用外部 API 时，应在任务卡中明确说明。
- 不允许修改的文件必须写在 `不要修改` 字段。
- 批量处理前先做小样本测试。
- 视频生成前先确认分镜、比例、时长、风格和输出格式。
- Prompt 资产进入库前必须补全用途、输入、输出、禁忌项和版本。
