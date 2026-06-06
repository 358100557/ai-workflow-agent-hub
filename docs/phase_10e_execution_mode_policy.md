# Phase 10E Execution Mode Policy｜执行模式与 Manual Gate 策略

## 1. 阶段定位

Phase 10D 已经让 Hermes Console 能以 read-only preview 的方式展示脱敏真实业务链路，包括任务需求、Hermes 分析、Apply Preview、safe outputs、workflow story 和 Failure Review。

Phase 10E-1 用于定义未来真实执行前的模式规则和人工确认边界。

一句话：10E-1 不是接真实执行，而是先定义什么情况下可以执行、如何确认、如何防止误执行。

当前 Console 仍保持 read-only，不调用 provider，不进入 real-run，不接 POST / PUT / DELETE，不新增执行按钮，也不改变 workflow、provider registry、Feishu 或 task schema。

## 2. 核心原则

Phase 10E 的核心原则是：

- Dry-run 可以由用户手动开关。
- real-run 必须经过 Manual Gate。
- 高风险任务必须二次确认。
- 危险任务禁止直接执行。

这些原则的含义是：

- 用户可以根据真实任务判断是否开启 dry-run。
- 系统提供推荐模式、风险等级和安全提示。
- 用户拥有最终选择权，但真实执行不能绕过人工确认。
- 关闭 dry-run 不等于立即执行。
- dry-run OFF 只代表允许进入 real-run 准备状态。
- real-run 仍然必须经过 Manual Gate，由用户明确确认后才允许继续。

Hermes 的目标不是把所有任务自动推向执行，而是让系统建议和用户判断形成可追踪的协作流程：系统负责分析风险、生成预览和说明影响；用户负责最终确认是否进入真实执行。

## 3. 执行模式定义

### 3.1 read_only

read_only 表示只展示数据，不执行任何任务。

适用场景：

- Demo 展示。
- 作品集录屏。
- 任务历史查看。
- 结果复盘。
- Failure Review 展示。
- 当前 Phase 10D Console 状态。

read_only 模式禁止：

- 调用 provider。
- 进入 real-run。
- 发起 POST / PUT / DELETE。
- 改变任务状态。
- 写入真实输出。
- 触发 Retry、Re-run、Execute 或自动修复。

read_only 是当前 Console 的基础安全模式。它允许观众理解业务链路，但不让前端成为真实执行入口。

### 3.2 dry_run

dry_run 表示生成执行计划、任务拆解、Apply Preview 或 mock result，但不真实调用 provider。

适用场景：

- 调试任务结构。
- 高风险任务预览。
- 批量任务预览。
- 视频任务预览。
- 成本不确定任务。
- 用户需要先确认方向的任务。

dry_run 的特点：

- 不消耗真实 provider 额度。
- 不调用真实外部生成服务。
- 可以检查任务结构、候选方案、输出数量和风险提示。
- 可以让用户在执行前确认模型、比例、数量、输出位置和任务方向。

dry_run 是真实执行前的缓冲层。它不是最终交付结果，也不代表任务已经进入真实生成。

### 3.3 manual_real_run

manual_real_run 表示任务允许进入真实执行准备状态，但必须通过 Manual Gate 人工确认。

适用场景：

- 单张生图。
- 需求明确、低风险、成本可控的任务。
- 用户主动关闭 dry-run 的任务。
- 用户确认 Apply Preview 后的生成任务。

manual_real_run 的最低要求：

- 显示任务摘要。
- 显示任务类型。
- 显示模型 / Provider。
- 显示输出数量。
- 显示输出比例。
- 显示风险提示。
- 显示是否可能消耗额度。
- 显示输出位置或结果保存方式。
- 用户明确确认后才允许进入真实执行。

manual_real_run 不是自动执行。它只说明任务已经具备进入真实执行确认流程的条件，真正执行仍然必须由后端 workflow 控制，并经过 Manual Gate。

### 3.4 blocked

blocked 表示禁止直接执行。

适用场景：

- 外部发布。
- 删除文件。
- 覆盖文件。
- 账号权限变更。
- 未知 provider。
- 高风险批量任务。
- 未经确认的视频生成。
- 涉及敏感数据的任务。
- 不可逆或影响外部系统的操作。

blocked 的要求：

- 不允许直接 real-run。
- 不允许通过 UI 快捷按钮绕过确认。
- 必须明确说明阻止原因。
- 必须拆成新的 Phase、独立流程或人工处理步骤。
- 若要解除 blocked，必须先补充风险评估、确认协议和回归验证要求。

blocked 不是失败状态，而是安全状态。它用于阻止 Hermes 在边界不清、风险过高或影响不可逆时直接执行。

## 4. Dry-run 开关规则

Dry-run 是用户可控开关，不是系统一刀切规则。系统可以推荐开启或关闭，但最终由用户根据任务判断。

规则如下：

- dry-run ON：只预览，不真实执行。
- dry-run OFF：允许进入真实执行准备状态。
- dry-run OFF 不会立刻调用 provider。
- dry-run OFF 后仍必须经过 Manual Gate。
- 用户可以手动开启或关闭 dry-run。
- 系统必须在关闭 dry-run 前展示推荐模式和风险提示。
- 高风险任务关闭 dry-run 时必须出现强提醒或二次确认。
- blocked 任务不能因为 dry-run OFF 而直接进入 real-run。

dry-run OFF 的语义必须非常明确：它只是让任务从“只预览”进入“可以准备真实执行确认”的状态，不代表系统已经获得最终执行许可。

## 5. 系统推荐模式

系统应根据任务类型、成本、输出数量、外部影响和不可逆程度给出推荐模式。

| 任务类型 | 推荐模式 | 用户是否可关闭 dry-run | 说明 |
| --- | --- | --- | --- |
| 单张生图 | manual_real_run | 可以 | 低成本、明确任务可跳过 dry-run，但仍需 Manual Gate |
| 批量生图 | dry_run + Manual Gate | 可以，但强提醒 | 可能消耗额度，需先确认数量和模型 |
| 视频生成 | dry_run + Manual Gate | 谨慎允许 | 成本高、失败代价高，关闭 dry-run 需二次确认 |
| Demo 展示 | read_only | 不需要 | 仅展示，不执行 |
| 外部发布 | blocked | 不建议 | 不允许自动发布 |
| 删除 / 覆盖文件 | blocked | 不允许直接执行 | 破坏性操作必须强管控 |
| 未知 provider | blocked | 不允许直接执行 | 未知服务风险不可控 |
| 涉及敏感数据 | blocked / dry_run | 不允许直接 real-run | 必须人工审查 |

推荐模式是系统建议，不是绕过用户判断的自动规则。即使系统推荐 manual_real_run，也必须经过 Manual Gate。

## 6. Manual Gate 规则

Manual Gate 是 real-run 前的最后一道人工确认。没有 Manual Gate，就不能 real-run。

Manual Gate 至少需要展示：

- 任务标题。
- 任务类型。
- 用户原始需求摘要。
- Hermes 分析摘要。
- 模型 / Provider。
- 输出数量。
- 输出比例。
- 是否 dry-run。
- 是否 real-run。
- 风险等级。
- 是否可能消耗额度。
- 是否批量执行。
- 输出位置或结果保存方式。
- 安全提示。
- 确认 / 取消。

Manual Gate 的基本原则：

- Manual Gate 不能被 UI 快捷按钮绕过。
- Manual Gate 不应默认勾选确认。
- Manual Gate 必须让用户明确知道将要发生什么。
- Manual Gate 必须区分 dry-run、manual_real_run 和 blocked。
- 高风险任务需要二次确认。
- 用户取消确认时，不得触发 provider，也不得改变任务为 real-run 状态。
- 确认记录应能追踪到任务、候选方案、输出数量、风险等级和用户确认动作。

Manual Gate 的作用不是增加一次形式化点击，而是确保用户在真实成本、输出影响和外部副作用发生前做出明确判断。

## 7. 风险等级

### 7.1 low

low 风险任务通常满足：

- 单张生图。
- 非敏感 prompt。
- 不写文件，或只写入安全输出目录。
- 不外部发布。
- 不覆盖已有文件。
- provider、模型、比例和输出数量明确。

low 的策略：

- 允许用户关闭 dry-run。
- 仍需 Manual Gate。
- 不允许绕过任务摘要、模型、输出位置和成本提示。

### 7.2 medium

medium 风险任务通常包括：

- 批量生图。
- 多候选生成。
- 可能消耗较多额度。
- 需要写入多个输出文件。
- 需要人工确认输出位置。
- 任务描述有一定不确定性，但可以通过预览澄清。

medium 的策略：

- 默认建议 dry-run。
- 用户关闭 dry-run 时必须强提醒。
- Manual Gate 必须显示数量、模型、输出位置和可能成本。
- 不允许无确认批量 real-run。

### 7.3 high

high 风险任务通常包括：

- 视频生成。
- 批量视频。
- 外部发布。
- 删除 / 覆盖文件。
- 账号权限变更。
- 涉及敏感素材。
- 未知 provider。
- 不可逆操作。

high 的策略：

- 默认 dry-run 或 blocked。
- 禁止 direct real-run。
- 用户关闭 dry-run 时必须二次确认。
- 对不可逆、外部发布、权限变更和未知 provider，应保持 blocked，直到独立设计人工流程和安全验证。

## 8. 任务类型策略

### 8.1 单张生图

单张生图通常属于 low 风险任务。用户可以关闭 dry-run，进入 manual_real_run 准备状态。

必须确认：

- 模型 / Provider。
- 输出比例。
- 输出数量。
- 输出位置或结果保存方式。
- prompt 摘要和关键约束。

单张生图不必每次强制 dry-run。对于需求明确、成本低、输出数量为 1 的任务，允许用户跳过 dry-run，但仍必须经过 Manual Gate。

### 8.2 批量生图

批量生图默认 dry-run。

必须展示：

- 批量数量。
- 模型 / Provider。
- 单图比例。
- 候选方案。
- 可能消耗额度。
- 输出位置或结果保存方式。

用户可以关闭 dry-run，但需要强提醒和 Manual Gate。不允许无确认批量 real-run，也不允许把批量任务拆成多个隐藏的单张任务来绕过确认。

### 8.3 视频生成

视频生成默认 dry-run，成本高，失败代价高，生成时长和输出大小也更难预测。

策略：

- 建议必须先 Apply Preview。
- 用户关闭 dry-run 时必须二次确认。
- Manual Gate 必须展示时长、比例、模型 / Provider、可能消耗额度和输出位置。
- 不允许 direct real-run。
- 未经确认的视频生成应保持 blocked 或 dry_run。

### 8.4 Demo / 作品集

Demo / 作品集模式应保持 read_only。

规则：

- 不执行。
- 不调用 provider。
- 不消耗额度。
- 不接 POST / PUT / DELETE。
- 不新增 Retry、Re-run、Execute、Real Run 或 Apply to Production 入口。
- 只展示 normalized safe view model。

Demo 的价值是解释 Hermes 的任务理解、预览、结果追踪和安全边界，不应把演示界面变成生产执行入口。

### 8.5 外部发布

外部发布默认 blocked。

包括但不限于：

- 发布到社交平台。
- 发布到广告投放系统。
- 发送到客户或外部协作空间。
- 更新线上内容。

外部发布不允许自动执行。若未来需要接入，必须单独设计发布前审核、内容检查、账号权限、发布范围、撤回策略和人工确认流程。

### 8.6 删除 / 覆盖文件

删除 / 覆盖文件属于 high risk 或 blocked。

规则：

- 不允许自动执行。
- 不允许通过普通 Manual Gate 简单放行。
- 必须单独设计安全确认。
- 必须明确目标文件、影响范围、是否可恢复和备份策略。
- 不允许在任务执行中隐藏删除或覆盖副作用。

## 9. UI 表达建议

本节只描述未来 UI 建议，不在 10E-1 实现。

未来 UI 可以显示：

- 当前模式：Read-only / Dry-run / Manual real-run / Blocked。
- Dry-run 开关：ON / OFF。
- 系统建议：建议开启 dry-run / 可关闭 dry-run。
- 风险等级：低 / 中 / 高。
- 人工确认：必需。
- blocked reason：阻止原因。
- 可能成本：是否会消耗 provider 额度。
- 执行范围：单次 / 批量 / 视频 / 外部发布。

UI 文案必须避免让用户误解为“关闭 dry-run 就会立即执行”。按钮、开关和提示都应表达为进入确认流程，而不是直接执行。

Phase 10E-1 只写文档，不实现 UI，不新增 Manual Gate 组件，不新增 dry-run 开关，不新增真实执行入口。

## 10. 安全边界

任何模式下都禁止：

- 绕过 workflow。
- 绕过 workflowDataAdapter。
- 绕过 Manual Gate 直接 real-run。
- 在 UI 直接调用 provider。
- 在 UI 直接处理 token / api_key。
- 把 raw payload 暴露给前端。
- 自动发布外部内容。
- 自动删除 / 覆盖文件。
- 隐藏 provider、文件写入、外部 API、通知发送等副作用。

real-run 必须满足：

- 由后端 workflow 控制。
- 经过 Manual Gate。
- 有明确 dry-run 状态。
- 有明确任务摘要。
- 有明确用户确认。
- 有明确模型 / Provider。
- 有明确输出数量和输出位置。
- 有可追踪 result / failure review。
- 不改变 provider registry 与 task schema 边界。

Apply Preview 仍然只用于执行预览和人工确认材料，不应调用 LLM，不应调用 provider，不应触发 real-run，也不应调用任何真实外部 API。

## 11. 系统建议与用户决策

Hermes 可以基于任务类型、输出数量、成本、外部影响和敏感性给出推荐模式，但推荐不等于授权执行。

系统负责：

- 识别任务类型。
- 给出推荐模式。
- 标出风险等级。
- 生成 Apply Preview。
- 显示 blocked reason。
- 提醒可能成本和副作用。

用户负责：

- 判断是否关闭 dry-run。
- 判断是否接受风险提示。
- 在 Manual Gate 中确认或取消。
- 对高风险任务进行二次确认。
- 对 blocked 任务转入人工流程或新的 Phase。

这套分工确保 Hermes 可以提供执行建议，但不会替用户做最终真实执行决定。

## 12. 后续阶段建议

10E-1 只定义规则，不实现任何执行能力。

建议后续阶段：

- 10E-2：任务风险分级规则。
- 10E-3：Console 执行模式展示。
- 10E-4：Manual Gate 预览卡片。
- 10E-5：10E 回归验证与封存。

10E-2 可以进一步细化风险判断字段和任务类型映射。10E-3 才考虑 UI 展示。10E-4 才考虑 Manual Gate 的预览卡片和确认交互。任何真实执行能力都必须在独立阶段定义影响范围、回归验证和安全封存标准。

## 13. 10E-1 收口检查

本阶段完成时应确认：

- 未改变 task schema。
- 未改变 workflow 执行链路。
- 未改变 provider registry。
- 未改变 dry-run / real-run 边界。
- 未绕过 workflowDataAdapter。
- 未影响 `ARCHITECTURE_INVARIANTS.md` 中任何条款。
- 未提交 `data/golden_memory.json`。
- 未提交无关 `??` 文件。
- 未新增真实执行能力。
- 未新增 UI 执行入口。
- 未新增自动 retry、自动 replan 或自动修复。

