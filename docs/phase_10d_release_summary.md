# Phase 10D Release Summary

## Phase 10D 定位

Phase 10D 将 Hermes Console 的默认 Demo 从泛化样本推进到脱敏真实业务链路展示。当前样本为“小米 SU7 未来城市广告图生成任务”，仅作为公开产品名和公开车型概念的演示样本，不代表真实商业项目，不使用小米官方素材，不包含真实客户数据。

本阶段仍然是 read-only preview。Console 只展示 normalized safe view model，不触发真实执行，不调用 provider，不进入 real-run。

## 10D-1 到 10D-5 完成清单

1. 10D-1：确定小米 SU7 未来城市广告图生成为默认 Demo 样本，并补充脱敏规则与检查清单。
2. 10D-2：补充真实业务任务字段展示，businessTaskFields 通过 safe normalization 进入 UI。
3. 10D-3：增强 Apply Preview 与 Outputs 展示，候选卡片可展示 safe outputs、loadedAt、cacheHit、fallback 和 errorSummary。
4. 10D-4：补充 workflow story，让页面表达输入需求、Hermes 理解、执行预览、安全输出、失败复盘和人工决策链路。
5. 10D-5：增强 Failure Review 展示，包含阶段、失败类型、严重程度、业务影响、人工建议和 blocked actions。

## 当前 Console 可展示的业务链路

- 输入需求：用户用自然语言描述横版汽车广告图需求。
- 业务字段：展示业务目标、投放场景、类别、画幅、模型选择和候选摘要。
- Hermes 分析：展示主体、场景、光效、风格和约束的安全摘要。
- Apply Preview：展示多个候选方案、缩略图、动作摘要和 dry-run compatible 信息。
- Outputs：展示脱敏 safe outputs 和只读结果追踪信息。
- Workflow Story：展示从需求到预览、输出、复盘的业务链路叙事。
- Failure Review：展示安全复盘摘要、可能原因、fallbackChain、manual actions 和 blocked actions。

## 当前仍不做的事情

- 不 real-run。
- 不调用 provider。
- 不调用 Feishu。
- 不 retry。
- 不 replan。
- 不自动修复。
- 不接 POST / PUT / DELETE。
- 不新增 Run / Execute / Regenerate / Real Run / Apply to Production 按钮。
- 不修改 workflow、provider、Feishu 或 task schema。
- 不处理 data/golden_memory.json。

## 安全边界

- UI 不直接读取 raw task、raw result、raw API response、raw failure payload 或 raw workflow story。
- UI 展示必须经过 workflowDataAdapter 的 safe filter、sanitizeOutputs、normalizeTaskOutputs、normalizeFailureReview、normalizeWorkflowStory 和 normalizeBusinessTaskFields。
- 样本数据不包含真实客户素材、内部路径、绝对路径、provider 输出原始路径、api_key、token、Authorization、credential、env、stdout、stderr、cli、command、raw_payload、request 或 response。
- Apply Preview 只作为执行预览和人工确认材料，不代表真实生成结果。
- Failure Review 只展示 safe summary，不自动触发修复、重试、重新规划或真实执行。

## 回归验证结果

- JSON parse：mock_task_001.json 与 recent_tasks.json 解析通过。
- Adapter syntax：workflowDataAdapter.js 通过 node --check。
- App syntax：app.js 通过 node --check。
- Normalized view model：businessTaskFields、Apply Preview、safe outputs、workflowStory、Failure Review、loadedAt、cacheHit、fallbackChain 均可读取。
- Read-only server：127.0.0.1:8799 的静态页面、app.js、workflowDataAdapter.js、style.css、data JSON、/api/tasks/recent、/api/tasks/mock_task_001 均可通过 GET 读取。
- UI smoke：VM DOM smoke 可渲染 workflow timeline，并检查到 Apply Preview、safe outputs、Failure Review、Manual actions、Blocked actions、workflow story 和 SU7。
- 执行入口检查：未发现 Retry / Re-run / Replan / Execute / Real Run / Apply to Production 可点击入口。
- 脱敏检查：未发现 golf bag / 高尔夫球包作为默认样本，未发现真实小米官方素材、真实客户数据、内部路径或敏感凭据。

## 收口结论

Phase 10D 可以收口。当前成果适合作为 Hermes Console 的真实业务链路展示基线，范围限定在 read-only、安全展示、人工确认前的可视化解释和失败复盘。

## Phase 10E 入口条件

Phase 10E 如进入 Execution Mode & Manual Gate Policy，必须先单独定义：

- Manual Gate 的确认语义和 UI 边界。
- dry-run 与 real-run 的明确切换条件。
- Apply Preview 到真实执行之间的审核协议。
- provider 调用的 adapter/registry 边界。
- 失败后的 retry / replan / repair 策略和人工确认要求。
- 新增执行能力的回归测试与安全封存标准。
