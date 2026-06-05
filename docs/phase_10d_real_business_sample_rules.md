# Phase 10D-1｜真实业务样本选择与脱敏规则

## 1. 阶段定位

Phase 10D-1 用于确定 Hermes Console 后续真实业务链路展示的默认样本方向，并定义样本脱敏规则。

当前阶段只做样本选择和安全边界说明，不接真实执行，不调用 provider，不调用 Feishu，不触发 real-run，不改变 workflow、provider、task schema 或 Console UI 主体结构。

## 2. 默认 Demo Sample Task

Phase 10D 沿用 Phase 10C 已确认的默认样本：

```text
小米 SU7 未来城市广告图生成任务
```

样本任务描述：

- 生成一张小米 SU7 未来城市广告海报，16:9 横版。
- 画面中一辆小米 SU7 行驶在未来城市高架道路上。
- 黄昏时分，城市霓虹灯和玻璃建筑反射车身。
- 视觉风格为高端科技感、速度感、赛博但克制的商业广告视觉。
- 样本仅用于演示 Hermes Console 的任务理解、Apply Preview、结果展示、fallback 和 Failure Review，不代表真实商业交付。

## 3. 样本边界

当前样本是脱敏演示样本，不是小米真实商业项目，不包含真实小米官方素材，不包含真实客户数据，不包含真实投放计划、合同、报价、内部需求文档或商业敏感信息。

允许在文案中使用“小米 SU7”作为演示对象名称，但不得加入未经授权的品牌素材、商标文件、官方图片、真实广告成片或真实业务资产。

默认样本不得再使用高尔夫球包 / golf bag。除非后续用户明确要求，该案例不作为 Hermes Console、Agent Demo 或录屏默认样本。

## 4. 禁止展示 / 使用

以下内容不得进入样本数据、UI 展示、录屏材料或作品集说明：

- 真实图片、真实商业素材、真实客户素材。
- provider、provider secret、provider payload。
- `api_key`、`token`、`Authorization`、credential、env。
- `stdout`、`stderr`、`cli`、`command`。
- raw payload、raw request、raw response。
- internal path、absolute path、本机绝对路径或内部文件路径。
- error stack、raw error、未过滤的 response body。
- 真实客户名称、真实合同、真实投放信息、真实结算信息。
- 高尔夫球包 / golf bag 作为默认样本任务。

## 5. 允许展示

以下内容可以作为 normalized safe view model 的一部分展示：

- 样本标题、任务描述、prompt。
- Hermes 分析摘要、参考图说明、锁定元素。
- Apply Preview 候选项、candidate_id、actions、dry_run_compatible。
- Outputs placeholder、thumbnail、preview image、demo image。
- dataSource、fallbackChain、cacheHit、loadedAt。
- safe summary、errorSummary、Failure Review safe summary。
- safe log status：logsAvailable、executionPlanAvailable、debugArtifactAvailable。
- 下一步人工建议，但只能是纯文本，不得做成执行按钮。

## 6. UI 展示规则

Console 继续保持 Phase 10C UI Baseline：

- 左侧导航、最近任务、中间任务流、底部自然语言输入区不做主体结构变更。
- 文案以中文为主，必要技术词可以中英并列。
- 小型图标、badge、折叠区域可以用于辅助状态说明。
- Apply Preview 表示执行预览，不表示真实生成结果。
- Failure Review 只展示失败复盘摘要和人工建议，不做自动修复、自动重试、重新规划或真实执行。
- 所有 UI 展示必须来自 normalized safe view model，不直接读取 raw task、raw result、raw API response 或 raw failure payload。

## 7. 执行边界

当前阶段明确不做：

- 不触发真实执行。
- 不调用 provider。
- 不调用 Feishu。
- 不新增 POST / PUT / DELETE。
- 不新增 Run / Execute / Regenerate / Real Run / Apply to Production 按钮。
- 不改变 workflow 执行链路。
- 不改变 provider registry。
- 不改变 task schema。
- 不处理 `data/golden_memory.json`。

这些限制是为了让 Hermes Console 在后续真实业务展示中保持可控、可追踪、可复盘。

## 8. 后续阶段基础

Phase 10D-1 的产出为后续阶段提供样本和安全边界：

- 10D-2：真实业务链路展示结构梳理。
- 10D-3：业务样本的安全展示字段检查。
- 10D-4：录屏与作品集说明同步。
- 10D-5：Preview Release 与真实业务展示边界复核。
- 10D-6：进入下一阶段前的最终 guardrail 检查。

后续任何阶段如果需要引入真实素材、真实客户信息、真实执行能力或 provider 调用，必须先单独定义影响范围、脱敏规则和人工确认边界。

## 9. 当前验证结论

- `hermes_console/data/mock_task_001.json` 当前为小米 SU7 Demo 样本。
- `hermes_console/data/recent_tasks.json` 当前最近任务指向小米 SU7 Demo 样本。
- 当前样本为脱敏演示数据，使用安全 placeholder，不包含真实小米官方素材。
- 当前 Console 仍保持 read-only preview，不触发真实执行。
- 当前输出仅供 Console 演示、录屏和作品集说明使用。

## 10. 后续阶段脱敏检查清单

后续 10D 阶段在修改样本数据、输出展示、录屏说明或业务链路展示前，必须逐项检查以下内容。

### 10.1 样本来源检查

- 小米 SU7 仅作为公开产品名和公开车型概念使用。
- 不使用小米官方广告图、官网素材、媒体素材或未经授权图片。
- 不声称该 Demo 是小米真实商业项目。
- 不声称已为小米交付广告内容。

### 10.2 图片与输出路径检查

- 所有图片均为 placeholder、mock preview 或通用演示图。
- 不包含真实客户素材。
- 不包含本机绝对路径。
- 不包含公司内部目录。
- 不包含 provider 输出原始路径。
- 不包含未脱敏文件名。

### 10.3 文案与品牌边界检查

- 产品名仅使用公开型号小米 SU7。
- 不使用真实 campaign 名称。
- 不使用真实投放渠道、预算、客户信息。
- 不使用“已交付”“真实客户项目”“官方合作”等表述。
- 必须标注为脱敏演示样本 / 非真实商业项目。

### 10.4 敏感字段检查

- 不包含 `api_key`。
- 不包含 `token`。
- 不包含 `Authorization`。
- 不包含 provider secret。
- 不包含 `raw_payload`。
- 不包含 request / response。
- 不包含 `stdout` / `stderr`。
- 不包含 `cli` / `command`。
- 不包含 env / credential。
- 不包含 `internal_path` / `absolute_path`。

### 10.5 执行边界检查

- 不新增 POST / PUT / DELETE。
- 不触发 provider。
- 不触发 real-run。
- 不新增 Retry / Re-run / Execute / Real Run 按钮。
- 不绕过 workflowDataAdapter。
- 不改变 workflow / provider / task schema。

### 10.6 后续阶段使用要求

- 10D-2 数据结构适配前必须检查一次。
- 10D-3 outputs 展示增强前必须检查一次。
- 10D-6 回归验证时必须完整检查一次。
