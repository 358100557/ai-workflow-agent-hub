# Hermes V2.1 Business Pilot 1

## 1. 任务背景

Business Pilot 1 是 Hermes V2.1 的第一条真实广告业务 dry-run 案例。

目标是为一张 9:16 单人高端高尔夫广告图准备结构化 dry-run 产物，包括 task、execution plan、prompt、reference mapping、Apply Preview、risk notes 和 naming rules。

本次不真实生图，不调用 Provider，不进入 Direct Apply，不执行 selected candidate。

## 2. 输入定义

业务需求：

- 生成 1 张 9:16 竖版高端商业广告摄影图的 dry-run 任务方案。
- 场景和风格参考 `ref_01_scene_style.jpg`。
- 球包主体严格锁定 `ref_02_product_bag.jpg`。
- 人物为 30 岁白人男性，黑色短袖、黑色长裤、黑色鞋子。

参考图：

- `data/business_pilot/business_pilot_1/assets/ref_01_scene_style.jpg`
- `data/business_pilot/business_pilot_1/assets/ref_02_product_bag.jpg`

## 3. 输出文件列表

运行脚本：

```text
python scripts/run_v2_1_business_pilot_1_dry_run.py
```

输出目录：

```text
data/business_pilot/business_pilot_1/output/
```

输出文件：

- `task.json`
- `execution_plan.json`
- `prompt_list.json`
- `reference_mapping.json`
- `apply_preview.json`
- `risk_notes.json`
- `naming_rules.json`

## 4. 参考图角色说明

`ref_01_scene_style.jpg` 只作为：

- 场景参考
- 风格参考
- 构图逻辑参考
- 空间氛围参考
- 拱门背景参考
- 高端商业摄影质感参考
- 单人展示逻辑参考

它不用于球包主体、球包颜色、球包结构或品牌信息。

`ref_02_product_bag.jpg` 只作为 ASK ECHO 球包主体参考，并严格锁定：

- 整体轮廓和比例
- 米白 + 卡其 + 黑色细节配色
- 口袋分区
- 拉链与黑色边线
- ASK ECHO 字样
- 侧面图案
- 顶部开口 / 头框
- 肩带结构
- 底座结构
- 球杆状态

## 5. Apply Preview 边界

`apply_preview.json` 明确记录：

- `execution_allowed=false`
- `dry_run=true`
- `preview_only=true`
- `provider_call_allowed=false`
- `human_review_required=true`

这表示 Hermes 当前只准备结构化输出，不执行真实图片生成。

## 6. 不做的事情

本试点不做：

- 真实生图
- Provider 调用
- Direct Apply
- selected candidate execution
- 自动 retry
- 自动 replan
- Failure Memory 回写
- Golden Memory 自动生成 / approve / deprecate
- vector DB
- long-term memory
- Console V2 rewrite

## 7. 如何用于后续真实执行

后续如果进入真实执行阶段，应先由人工验收本次 dry-run 产物：

1. 检查 `reference_mapping.json` 中两张参考图职责是否清晰。
2. 检查 `prompt_list.json` 是否准确锁定图 2 球包结构和配色。
3. 检查 `risk_notes.json` 是否覆盖产品变形、Logo 错误、构图裁切等风险。
4. 检查 `apply_preview.json` 是否仍然保持 `execution_allowed=false`。
5. 人工确认后，再在未来明确实现的执行阶段中接入真实 Provider。

当前阶段不能把本 dry-run 产物直接视为可执行任务。
