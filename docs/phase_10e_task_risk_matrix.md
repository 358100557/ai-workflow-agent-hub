# Phase 10E Task Risk Matrix｜任务风险分级规则

## 1. 阶段定位

Phase 10E-1 已经定义了 Hermes 的执行模式，包括 `read_only`、`dry_run`、`manual_real_run` 和 `blocked`，并明确 dry-run 可由用户手动开关、dry-run OFF 不等于立即执行、real-run 必须经过 Manual Gate。

Phase 10E-2 用于定义任务类型与风险等级之间的映射关系。

一句话：10E-2 不是执行任务，而是让 Hermes 知道这个任务风险多高，默认应该推荐什么执行模式。

这些规则不是为了把系统做死，也不是让 Hermes 只能处理预设模板。规则的作用是给 LLM 判断和用户决策提供安全边界：系统推荐，不替用户最终决策；用户可关闭 dry-run，但 real-run 必须经过 Manual Gate。

当前阶段仍只新增文档，不改代码，不改 UI，不调用 provider，不接 POST / PUT / DELETE，不实现 dry-run 开关，不实现 real-run，也不改变 workflow、provider registry、Feishu 或 task schema。

## 2. 核心原则

Phase 10E-2 的核心原则是：

- 系统不死板强制。
- 系统负责风险识别和建议。
- 用户保留最终判断权。
- dry-run 可以由用户手动开关。
- dry-run OFF 不等于立即执行。
- real-run 必须经过 Manual Gate。
- 高风险任务关闭 dry-run 时必须强提醒。
- 危险任务必须 blocked。

Hermes 不是只能处理预设情况的模板系统，而是骨架稳定、输入灵活、执行可控的弹性架构。

- 骨架稳定：协议、安全、fallback、Manual Gate、safe filter 不变。
- 感官灵活：系统可识别任务类型、上下文和风险。
- 肌肉灵活：用户可根据真实业务判断是否关闭 dry-run。
- 执行可控：所有 real-run 必须经过人工确认。

## 3. 风险等级定义

### 3.1 low

low 表示低风险任务。低风险任务通常成本较低、影响范围小、可人工检查，不涉及外部发布，也不涉及破坏性操作。

适合：

- 单张生图。
- Prompt 优化。
- 只读分析。
- Demo 展示。
- 失败复盘。
- 小范围参数调整。

默认策略：

- 可允许用户关闭 dry-run。
- 但 real-run 仍需 Manual Gate。
- 可给轻量提示，不需要强拦截。
- 如果任务只是 read-only 展示，不需要进入 real-run 准备状态。

low 不代表可以绕过确认。只要涉及真实执行，Manual Gate 仍然是必需边界。

### 3.2 medium

medium 表示中风险任务。中风险任务通常会产生多个输出、消耗更多 provider 额度，或需要较多上下文判断。

适合：

- 批量生图。
- 多候选生图。
- 多参考图任务。
- 多模型候选任务。
- 会写入多个输出文件的任务。

默认策略：

- 建议 dry-run + Manual Gate。
- 用户可以关闭 dry-run。
- 关闭 dry-run 时必须强提醒。
- 必须展示数量、模型、输出位置、可能消耗。

medium 任务允许用户根据真实业务关闭 dry-run，但系统必须把数量、成本和输出影响提前说清楚。

### 3.3 high

high 表示高风险任务。高风险任务通常成本高、失败代价高、执行耗时长，或涉及复杂输出。

适合：

- 视频生成。
- 批量视频。
- 高成本 provider。
- 大批量任务。
- 覆盖文件。
- 涉及敏感素材。
- 涉及账号权限。
- 未知 provider。

默认策略：

- 默认 dry-run + Manual Gate。
- 用户可以关闭 dry-run，但必须强提醒。
- 批量视频或高成本任务必须二次确认。
- 不允许绕过 Manual Gate。
- 如果任务涉及未知 provider、外部发布、删除或重要文件覆盖，应进入 blocked。

high 不等于完全禁止用户关闭 dry-run。它的含义是必须把风险讲清楚，并通过强提醒、二次确认和 Manual Gate 控制真实执行。

### 3.4 blocked

blocked 表示禁止直接执行的任务。blocked 任务通常具备破坏性、外部影响、权限风险或不可逆风险。

适合：

- 外部发布。
- 删除文件。
- 覆盖重要目录。
- 提交生产环境。
- 发送消息给外部群。
- 修改密钥 / token / 配置。
- 未知危险操作。

默认策略：

- blocked。
- 不允许直接执行。
- 必须拆成新 Phase 或人工流程。
- 必须明确阻止原因。

blocked 是底线规则。它不依赖用户是否关闭 dry-run，也不能通过普通 Manual Gate 直接放行。

## 4. 任务类型风险矩阵

| 任务类型 | 风险等级 | 默认模式 | 用户可否关闭 dry-run | 备注 |
| --- | ---: | --- | --- | --- |
| 单张生图 | Low | manual_real_run | 可以 | 仍需 Manual Gate |
| Prompt 优化 | Low | dry_run / read_only | 可以 | 可只展示建议 |
| 批量生图 | Medium | dry_run + Manual Gate | 可以，但强提醒 | 显示数量和成本 |
| 多候选生图 | Medium | dry_run + Manual Gate | 可以 | 适合先预览 |
| 视频生成 | High | dry_run + Manual Gate | 可以，但强提醒 | 成本高 |
| 批量视频 | High | dry_run + 二次确认 | 可以，但强提醒 | 高成本高失败率 |
| 外部发布 | Blocked | blocked | 不允许 | 不自动发布 |
| 删除 / 覆盖文件 | Blocked / High | blocked | 不允许直接执行 | 破坏性操作 |
| Demo 展示 | Low | read_only | 不需要 | 不执行 |
| 失败复盘 | Low | read_only | 不需要 | 只展示 |

矩阵说明：

- 视频生成不是完全禁止用户关闭 dry-run。
- 视频生成允许用户关闭 dry-run，但必须强提醒 + Manual Gate。
- 批量视频允许用户关闭 dry-run，但必须强提醒 + 二次确认 + Manual Gate。
- 外部发布、删除、覆盖文件仍应 blocked 或强管控。
- 单张生图可以进入 manual_real_run 准备状态，但真实执行仍需 Manual Gate。
- Demo 展示和失败复盘保持 read_only，不需要 dry-run 切换，也不进入 real-run。

## 5. 多候选生图定义

多候选生图是指同一个任务生成多个创意方向或多个候选方案，让用户先选择方向。

示例：同一个小米 SU7 未来城市广告图任务，可以生成：

- 候选 1：黄昏高架速度感构图。
- 候选 2：未来城市霓虹商业风。
- 候选 3：低机位车身反射特写。
- 候选 4：城市天际线远景海报。

多候选生图和批量生图的区别：

- 多候选生图：同一个需求，多个方向，用于选择。
- 批量生图：多个任务 / 多个商品 / 多个 prompt 批量生产。

风险判断：

- 多候选生图比单张生图消耗更多。
- 但通常比批量生图风险低。
- 推荐 dry_run + Manual Gate。
- 用户可以关闭 dry-run，但建议先预览。

多候选生图适合用于真实业务中的创意方向确认。它的重点不是“批量交付”，而是帮助用户在执行前比较不同方向。

## 6. Dry-run 关闭规则

### 6.1 低风险任务

低风险任务可以关闭 dry-run。

规则：

- 进入 manual_real_run 准备状态。
- 仍需 Manual Gate。
- 不需要强提醒，只需普通提示。
- 不允许因为低风险就跳过任务摘要、模型、输出数量和输出位置确认。

### 6.2 中风险任务

中风险任务可以关闭 dry-run，但必须强提醒。

规则：

- 必须展示数量。
- 必须展示模型 / Provider。
- 必须展示输出位置。
- 必须展示可能消耗。
- 必须经过 Manual Gate。
- 不允许无确认批量 real-run。

### 6.3 高风险任务

高风险任务可以关闭 dry-run，但必须强提醒。

规则：

- 批量视频等任务需要二次确认。
- 必须经过 Manual Gate。
- 必须说明成本、失败代价、输出规模或敏感性。
- 如果涉及未知 provider、外部发布、删除、覆盖，应 blocked。

### 6.4 Blocked 任务

blocked 任务不允许关闭 dry-run 后直接执行。

规则：

- 不允许 direct real-run。
- 不允许通过普通确认按钮放行。
- 必须拆成新 Phase 或人工流程。
- 必须显示 blocked reason。

用户可以决定是否 dry-run，但不能绕过 Manual Gate。对于 blocked 任务，用户也不能通过关闭 dry-run 获得直接执行权限。

## 7. 强提醒规则

强提醒是用户关闭中高风险任务 dry-run 时必须看到的风险说明。它用于确保用户知道 dry-run OFF 只是进入真实执行准备状态，不会立即执行，也不会绕过 Manual Gate。

强提醒应至少包含：

- 当前任务风险等级。
- 为什么有风险。
- 是否可能消耗较多额度。
- 是否是批量任务。
- 是否会生成多个文件。
- 是否涉及视频 / 高成本 provider。
- 是否存在输出覆盖风险。
- 用户关闭 dry-run 后仍需 Manual Gate。

示例文案：

```text
你已关闭 dry-run。当前任务属于中/高风险任务，可能消耗额度或生成多个结果。
系统建议先预览任务拆解。若继续进入 real-run，仍需经过 Manual Gate 人工确认。
```

强提醒不等于禁止执行。它的作用是让用户在进入 Manual Gate 前理解风险和推荐路径。

## 8. 二次确认规则

二次确认用于 high 风险任务，特别是成本高、输出多、失败代价高或风险判断不确定的任务。

需要二次确认的情况：

- 批量视频。
- 高成本 provider。
- 大批量生成。
- 输出数量超过阈值。
- 可能覆盖已有文件。
- 涉及敏感素材。
- 用户主动关闭 high risk 任务的 dry-run。
- 任务风险判断不确定。

二次确认原则：

- 不默认确认。
- 不允许隐藏风险说明。
- 不允许一键绕过 Manual Gate。
- 必须明确用户是在确认高风险行为。
- 必须展示风险原因和后续仍需 Manual Gate。

二次确认不是 Manual Gate 的替代品。二次确认用于确认用户理解高风险，Manual Gate 用于确认真实执行前的具体任务摘要、模型、输出数量、输出位置和风险提示。

## 9. Blocked 任务清单

以下任务默认 blocked：

- 外部发布。
- 删除文件。
- 覆盖重要目录。
- 修改 provider key。
- 修改 token / secret。
- 修改权限配置。
- 提交生产环境。
- 发送消息到外部群。
- 自动下单 / 支付 / 购买。
- 未知 provider 真实执行。
- 任何不可逆或外部影响任务。

blocked 的处理方式：

- 不执行。
- 显示 blocked reason。
- 建议拆成独立 Phase。
- 必须由人工处理或单独设计安全流程。
- 不允许通过 dry-run OFF、快捷按钮或普通 Manual Gate 直接执行。

blocked 的核心是防止 Hermes 在外部影响、破坏性操作和权限变更上越权。它是风险矩阵中最硬的边界。

## 10. 给未来 LLM / Adapter 使用的结构化字段

以下字段只是未来文档建议，不在 Phase 10E-2 实现代码。

```json
{
  "taskType": "single_image_generation",
  "riskLevel": "low",
  "recommendedMode": "manual_real_run",
  "dryRunUserToggleAllowed": true,
  "manualGateRequired": true,
  "strongWarningRequired": false,
  "secondConfirmationRequired": false,
  "blocked": false,
  "blockedReason": "",
  "reason": "单张生图成本较低，允许用户关闭 dry-run，但真实执行仍需人工确认。"
}
```

字段说明：

- `taskType`：任务类型。
- `riskLevel`：`low` / `medium` / `high` / `blocked`。
- `recommendedMode`：`read_only` / `dry_run` / `manual_real_run` / `blocked`。
- `dryRunUserToggleAllowed`：是否允许用户关闭 dry-run。
- `manualGateRequired`：是否必须人工确认。
- `strongWarningRequired`：是否需要强提醒。
- `secondConfirmationRequired`：是否需要二次确认。
- `blocked`：是否禁止执行。
- `blockedReason`：阻止原因。
- `reason`：推荐理由。

LLM 可以参与判断 `taskType` 和 `riskLevel`，但最终必须经过规则矩阵和安全校验。LLM 不应直接决定真实执行，也不应绕过 Manual Gate。

## 11. 与弹性架构的关系

Hermes 不应该是只能处理预设情况的死板模板系统。真实业务任务是多变的，因此 Hermes 需要用 LLM 理解输入变化，但不能让 LLM 直接决定执行。

正确结构是：

```text
自然语言需求
  -> LLM 语义理解
  -> 结构化任务草案
  -> 风险矩阵评估
  -> 系统推荐执行模式
  -> 用户调整 dry-run
  -> Manual Gate
  -> 后续执行或 blocked
```

核心思想：

- LLM 负责理解变化。
- 风险矩阵负责判断边界。
- Manual Gate 负责最终确认。
- workflow 负责真实执行。
- safe filter / fallback 负责安全兜底。

这套结构让 Hermes 能处理真实业务中的变化输入，同时保留稳定的执行边界。系统可以给出建议，用户可以调整 dry-run，但任何真实执行都必须回到 Manual Gate 和 workflow 控制之下。

## 12. 后续阶段建议

### 12.1 10E-3：Console 执行模式展示

后续可在 UI 中展示当前任务类型、风险等级、推荐模式、dry-run 状态和 Manual Gate 要求。

10E-3 仍不应真实执行，不应调用 provider，不应新增 real-run 入口。

### 12.2 10E-4：Manual Gate 预览卡片

后续可定义 real-run 前的确认卡片，展示任务摘要、模型、输出数量、风险提示和确认要求。

Manual Gate 卡片可以先做 disabled / read-only preview，用于验证信息结构和安全提示，不连接真实执行。

### 12.3 10E-5：10E 回归验证与封存

10E-5 应检查文档、UI、风险规则和 safe boundary 是否一致。

重点检查：

- 是否仍未改变 task schema。
- 是否仍未改变 workflow 执行链路。
- 是否仍未改变 provider registry。
- 是否仍未改变 dry-run / real-run 边界。
- 是否仍未绕过 workflowDataAdapter。
- 是否仍未处理 `data/golden_memory.json`。
- 是否没有新增真实执行能力。

10E-2 只定义风险规则。10E-3 才考虑 UI 展示。本阶段不实现任何执行能力。

## 13. 10E-2 收口检查

本阶段完成时应确认：

- 未改变 task schema。
- 未改变 workflow 执行链路。
- 未改变 provider registry。
- 未改变 dry-run / real-run 边界。
- 未绕过 workflowDataAdapter。
- 未影响 `ARCHITECTURE_INVARIANTS.md` 中任何条款。
- 未提交 `data/golden_memory.json`。
- 未提交无关 `??` 文件。
- 未修改 Console 代码。
- 未新增真实执行能力。
- 未新增自动 retry、自动 replan 或自动修复。

