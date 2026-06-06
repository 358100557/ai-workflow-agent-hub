# Hermes Console Demo Storyline｜Phase 10C-2

## 1. Demo 定位

Hermes Console 是 Hermes Agent 的可视化预览界面。当前阶段是 Preview Release / Read-only Console，用来展示任务理解、执行预览、结果展示和安全状态，不用于直接触发真实执行。

Phase 10B 解决的是“数据如何安全读进来”：Console 通过 read-only API、Static JSON、Mock fallback 读取数据，并在进入 UI 前完成标准化和安全过滤。

Phase 10C 解决的是“别人如何看懂系统在做什么”：把自然语言任务、Hermes 分析、Apply Preview、执行状态和生成结果组织成一条可讲、可录、可复盘的任务流。

当前 Demo 需要强调：

- 这是可视化预览工作台，不是生产执行入口。
- 真实执行仍由后端 workflow、dry-run / real-run 边界和人工确认控制。
- Console 不绕过 workflowDataAdapter，不展示 raw task / raw result。
- 当前阶段的价值是让 Agent 工作流变得可理解、可追踪、可控。
- 本 Demo 使用“小米 SU7 未来城市广告图生成任务”作为脱敏样本，演示 AIGC 广告图任务流程，非真实商业项目。

## 2. 目标观众

这套 Demo 主要给以下人看：

- 面试官 / 招聘方：关注系统化能力、Agent 架构、工程边界和安全意识。
- 非技术老板 / 业务负责人：关注是否能提效、是否可控、是否能承接真实业务流程。
- 产品经理：关注任务从输入到预览再到结果的流程是否清楚。
- 设计 / AIGC 团队同事：关注是否能支持参考图、风格描述、广告图和视频创作工作流。
- 未来协作开发者：关注模块边界、数据链路、安全过滤和后续扩展点是否清楚。
- 作品集访客：关注这个项目是什么、为什么值得看、现在做到哪一步。

## 3. 一句话介绍

版本 A｜偏产品：

Hermes Console 是一个面向 AIGC 批量生产场景的 Agent 可视化工作台，用自然语言创建任务，并把任务理解、执行预览、人工确认和结果状态串成一条可追踪流程。

版本 B｜偏工程：

Hermes Console 是 Hermes Agent 的前端控制台，通过 read-only API、workflowDataAdapter、safe filter 和 fallback 链路，安全展示 task / preview / result 的执行状态。

版本 C｜偏业务：

它解决广告图和视频批量生产中需求分散、状态不清、结果难追踪的问题，让任务从输入、理解、预览到结果都有可视化记录。

## 4. 页面区域讲解

1. 左侧导航

左侧是 Console 的任务入口和分类入口。当前包含新任务、图片、视频（即将支持）、创作历史和设置。Demo 时可以说明：图片链路先完成，视频链路未来接入，但不会在当前阶段假装已经完整上线。

2. 最近任务

最近任务用于展示历史任务、快速切换任务和查看任务状态。它不是执行入口，只是帮助观众理解“任务是可追踪的”，每个任务都有状态、标题、缩略图和数据来源。

3. 顶部任务信息

顶部展示当前任务标题、任务摘要、任务状态、数据源、缓存状态、fallback 状态和加载时间。这里适合强调：Console 不只展示好看的界面，也展示数据来自哪里、是否命中缓存、是否进入 fallback。

4. 中间任务流

中间任务流是 Demo 的主线：

- 用户任务：展示自然语言需求、模型、比例和参考图。
- 只读数据：展示 API / Static JSON / Mock fallback、缓存和加载状态。
- Hermes 分析：展示系统如何理解意图、参考图、主体、构图、色调和风格。
- 执行预览：展示 Apply Preview，也就是先把计划做什么讲清楚。
- 执行中：当前只读阶段只展示状态，不触发真实执行。
- 生成结果：展示经过安全过滤和标准化后的结果输出。

5. 底部自然语言输入区

底部是任务输入区。用户可以输入自然语言需求，上传或拖拽参考图，选择模型和比例，再提交任务。当前提交用于前端预览和 mock 任务流演示，不调用 provider，也不进入 real-run。

6. 只读 / 安全状态

当前 Console 是 read-only preview：

- 不触发真实执行。
- 不调用 provider。
- 不调用 Feishu。
- 不接 POST / PUT / DELETE。
- 不泄露 token、payload、stdout、stderr、内部路径等敏感字段。
- UI 只展示 normalized safe view model。

## 5. 标准 2 分钟 Demo 讲解路径

第 0-15 秒｜介绍 Hermes 是什么

打开 Console 后先说：这是我搭建的 Hermes Agent Console，用于管理 AIGC 创作任务。当前是 read-only preview 版本，重点是展示任务如何被理解、预览和追踪，而不是直接触发生产执行。

第 15-35 秒｜展示任务输入

指到底部输入区：用户可以直接写自然语言需求，例如“小米 SU7 未来城市广告海报，16:9 横版，黄昏高架道路，高端科技感”，也可以上传参考图，选择模型和画面比例。风格、主体、构图这些要求都可以写进 prompt。

第 35-60 秒｜展示 Hermes 分析

切到任务流中的 Hermes 分析：系统会把自然语言和参考图整理成结构化理解，包括意图摘要、参考图理解、锁定元素、画面主体、色调和风格。这一步的价值是让用户知道 Agent “理解成了什么”。

第 60-90 秒｜展示 Apply Preview

展示执行预览：Hermes 不会直接执行，而是先生成 Apply Preview。这里展示将要执行的候选方案、关键动作和预期结果。用户可以先修改任务，也可以在真实业务链路中进入确认门。这个 Manual Gate 让 Agent 更可控。

第 90-110 秒｜展示结果与状态

展示结果区和顶部状态：生成结果、任务状态、数据源、缓存、fallback 都在界面上可见。当前 UI 展示的是 safe outputs，不暴露 raw payload、token、stdout、stderr 或内部路径。

第 110-120 秒｜总结价值

最后总结：Hermes Console 的价值不是追求全自动，而是把 AIGC 批量生产流程做成可控、可追踪、可扩展的 Agent 工作台，适合未来接入真实广告图和视频生产链路。

## 6. 录屏口播脚本草案

### 开场

这是 Hermes Console，我把它设计成一个面向 AIGC 生产任务的 Agent 可视化工作台。当前版本是 read-only preview，也就是它主要负责展示任务理解、执行预览、结果状态和安全边界，不会直接触发真实执行。

### 任务输入

在底部这里，用户可以用自然语言描述要做的内容，比如这次 Demo 使用的小米 SU7 未来城市广告海报。这里也支持上传参考图、选择模型和画面比例。对于创意任务来说，很多需求不是表单能完全表达的，所以 Hermes 保留了自然语言入口。

### Hermes 分析

提交后，中间这条任务流会展示 Hermes 对任务的理解。它会把用户需求整理成意图摘要、参考图理解和锁定元素，比如主体是什么、构图怎么保留、色调和风格是什么。这样用户可以先看到 Agent 到底理解对了没有。

### Apply Preview

下一步是 Apply Preview。这里我没有让 Agent 直接执行，而是先生成一个执行预览。它的作用是把“接下来准备做什么”提前展示出来，让用户可以修改任务或进入确认。这个 Manual Gate 是我认为 Agent 产品里很重要的一层控制。

### 结果展示

确认后的结果会在后面的结果区展示，同时顶部和只读数据区会显示任务状态、数据源、缓存和 fallback 信息。这样不只是能看到结果，也能知道这个结果来自哪条数据链路。

### 安全边界

当前 Console 只读，不调用 provider，不触发 real-run，也不展示 raw task、raw result、token、payload、stdout 或 stderr。所有进入 UI 的内容都会先经过 workflowDataAdapter 和 safe filter，只展示安全的 view model。

### 结尾

所以这个 Demo 想表达的是：Hermes 不是一个黑盒自动执行工具，而是一个可预览、可确认、可追踪的 Agent 工作流。后续它可以继续接入真实广告图、视频和批量生产链路，但核心边界仍然是先预览，再确认，再执行。

## 7. Demo 关键卖点

- 自然语言创建任务：适合广告图、视频、风格化创作等开放式需求。
- 参考图辅助理解：支持上传或拖拽参考图，帮助 Hermes 锁定主体、构图和视觉风格。
- 任务流程可视化：从用户任务、Hermes 分析、Apply Preview、执行状态到结果展示形成完整链路。
- Apply Preview / Manual Gate：真实执行前先展示计划，让用户可修改、可确认、可追责。
- Read-only Console：当前阶段只展示，不触发 real-run，不调用 provider。
- API / Static JSON / Mock fallback：API 不可用时仍能展示稳定 Demo，方便录屏和作品集展示。
- safe filter：过滤敏感字段，只展示 normalized safe view model。
- 可扩展 Provider / Skill 架构：未来可以接入更多生成服务和业务技能，但不破坏 provider registry 与 workflow 边界。

## 8. 安全边界说明

当前阶段明确不做：

- 不直接触发 real-run。
- 不直接调用 provider。
- 不调用 Feishu。
- 不接 POST / PUT / DELETE。
- 不绕过 workflowDataAdapter。
- 不展示 raw task / raw result。
- 不展示 token / credentials / payload / stdout / stderr。
- 不改变 task schema。
- 不改变 workflow 执行链路。
- 不改变 provider registry。
- 不改变 dry-run / real-run 边界。
- 不处理 `data/golden_memory.json`。

这些边界不是功能缺失，而是为了让 Agent 在真实业务中更可控。尤其在 AIGC 批量生产场景里，用户需要先看到 Agent 的理解和计划，再决定是否进入真实执行。

## 9. Failure Review 展示入口

Failure Review 用于展示失败摘要、回退链路、安全日志状态和下一步人工建议。它帮助观众理解：当任务失败、预览为空、输出异常或数据源发生 fallback 时，Console 会展示一份可读的安全复盘摘要。

当前阶段只展示，不自动修复；不自动 retry；不自动 replan；不进入 real-run。真实修复、重新规划或生产执行能力需要在后续独立 Phase 中设计，并继续遵守 Apply Preview、Manual Gate 和 real-run 边界。

这个区域只展示 safe summary，不展示 raw error、stack、token、payload 或 provider 调用信息。它的价值不是让 Agent 自行绕过失败，而是让失败在真实业务里更可控、更可复盘。

## 10. Preview Release 回归验证

Phase 10C-5 对 Preview Release 做收口验证：小米 SU7 Demo 样本、最近任务、任务流、Hermes 分析、Apply Preview、生成结果、Failure Review、数据源状态、fallbackChain 和 safe outputs 均保持一致。

验证结论：

- Console 仍为 read-only preview，不触发真实执行。
- API 不可用时仍可回退到 Static JSON 或 Mock，并只展示安全摘要。
- Failure Review 只展示失败复盘信息和人工建议，不提供自动修复、自动重试、重新规划或生产执行入口。
- UI 不展示 raw error、stack、token、payload、stdout、stderr、内部路径或 provider 调用信息。
- 当前 Demo 样本仍为脱敏的小米 SU7 未来城市广告图生成任务，非真实商业项目。

## 11. 真实业务字段适配

Phase 10D-2 在不改变 UI Baseline 和执行链路的前提下，为小米 SU7 Demo 样本补充可展示的业务字段。当前可读字段包括：业务目标、投放场景、类目、输出画幅比例、参考图数量、模型选择、候选方案和执行摘要。

这些字段只用于 Console 展示和录屏讲解，进入 UI 前仍由 workflowDataAdapter 归一化为 normalized safe view model。UI 不直接读取 raw payload、provider 信息、token、stdout、stderr、cli、command、内部路径或绝对路径。

本阶段不会新增执行按钮，不 retry，不 replan，不 real-run，也不改变 workflow / provider / task schema。Phase 10D-3 已在此基础上增强真实 outputs 的只读展示，继续按脱敏规则处理。

## 12. Phase 10D-3｜真实 outputs 展示增强

Phase 10D-3 的目标是让观众不仅看到 Apply Preview 有多个候选方案，也能看到每个候选的安全输出状态。小米 SU7 Demo Sample 中，每个候选卡片都包含：

- 缩略图：来自安全可展示图片字段，只允许 data image、相对图片路径或 http(s) 图片链接；绝对路径、内部路径和上级目录路径会被过滤。
- 安全摘要 / safe summary：说明该候选的业务方向，例如黄昏高架速度感、未来城市霓虹、低机位车身反射或城市天际线远景。
- safe outputs：仅展示经过 `sanitizeOutputs` 和 `normalizeTaskOutputs` 处理后的安全图片输出，不展示 raw result 或内部产物。
- 状态 badge：已选择、缓存命中或最新读取、fallback 使用或未使用 fallback、只读模式。
- 加载元信息：loadedAt、cacheHit、fallback、fallbackChain、errorSummary，均为摘要字段。

输出结果区也使用同一套 normalized safe view model。`result.outputSummary.safeOutputs` 用于结果卡片展示，`loadedAt / cacheHit / fallbackChain / errorSummary` 用于说明数据来自哪条只读链路。若 read-only API 不可用，Console 会展示 fallback 摘要；若没有错误，则 errorSummary 显示为“无错误摘要”。

本阶段仍保持 read-only：Apply Preview 候选卡片只能展开大图查看，不触发真实 API，不调用 provider，不进入 real-run，不提供生产操作入口。UI 不展示 raw payload、token、api_key、stdout、stderr、cli、command、internal_path、absolute_path、env 或 credential。所有输出必须先进入 workflowDataAdapter 的 safe filter / normalizeResult / sanitizeOutputs / normalizeTaskOutputs，再进入界面。

## 13. 真实业务链路叙事

Phase 10D-4 增强的是“这条业务链路如何被看懂”，不是新增执行能力。Console 页面新增轻量业务链路摘要，用来解释小米 SU7 Demo Sample 如何从自然语言需求进入 Hermes 的可控工作流。

1. 输入需求：
用户用自然语言描述一张小米 SU7 未来城市广告图需求，包括主体、场景、画幅、光效和视觉风格。该需求是脱敏演示样本，不代表真实商业项目，也不使用小米官方素材。

2. Hermes 理解：
系统将自然语言整理为业务目标、主体、场景、画幅、光效、风格方向和约束信息。UI 只展示 normalized safe view model，不展示 raw task、raw payload 或内部路径。

3. Apply Preview：
系统把任务转成多个候选方案，让用户先确认方向。候选卡片展示摘要、缩略图、关键动作和 safe outputs；当前只读 Console 不触发真实生成，不调用 provider，也不进入 real-run。

4. Outputs：
生成结果区域仅展示脱敏 safe outputs，用于演示结果追踪能力。它不会展示 provider 调用信息、payload、token、stdout、stderr 或内部路径。

5. Failure Review：
失败复盘展示安全摘要、fallbackChain 和下一步人工建议；不自动修复、不 retry、不 replan、不真实执行。它的作用是让异常和回退可复盘，而不是绕过人工确认。

6. 价值：
这条链路展示 Hermes 如何将 AIGC 创作任务从散乱需求整理成可分析、可预览、可追踪、可复盘的工作流。当前能力边界仍是 read-only 展示，真实执行需要后续独立 Phase 设计 Manual Gate 与 real-run 边界。

## 14. 真实业务失败复盘展示

Phase 10D-5 增强的是 Failure Review 的业务复盘表达。它不只是显示错误，而是展示业务链路中的安全复盘摘要，让用户理解当前是否失败、失败发生在哪个阶段、失败类型是什么、对业务链路有什么影响，以及下一步应该由人工检查什么。

当前 Failure Review 可展示：

- 复盘状态：例如暂无失败、有回退记录或需要人工检查。
- 发生阶段：例如任务理解、执行预览、输出校验或只读数据加载。
- 失败类型：例如暂无失败、预览缺失、安全输出缺失或数据源回退。
- 严重程度：info / warning / error，仅作为展示 badge，不触发行为。
- 业务影响：说明当前任务能否完整展示，或是否需要人工检查 outputs 映射。
- 可能原因：仅展示安全摘要，不展示 raw error、stack、payload 或内部路径。
- 人工处理建议：检查任务描述、候选方案、safe outputs、数据源状态或样本字段。
- 已阻止动作：明确说明不会自动 retry、不会自动 replan、不会触发 real-run，也不会调用生成服务。

当前阶段只展示，不自动修复；不 retry；不 replan；不 real-run。真实修复能力、重新规划能力或生产执行能力必须留到后续独立 Phase 中设计，并继续遵守 Apply Preview、Manual Gate 和 real-run 边界。

此区域仍只展示 normalized safe view model，不展示 raw task、raw result、raw API response、raw failure payload、token、credential、stdout、stderr、cli、command、provider 调用信息或内部路径。小米 SU7 样本仍为脱敏演示样本，非真实商业项目，也不使用小米官方素材。

## 15. Execution Status Microcopy｜执行状态极轻量展示

Phase 10E-3 不新增执行策略大卡片，不新增右侧信息栏，也不改变 Console 的单主线任务流结构。

执行模式、dry-run、Manual Gate 等工程策略只通过极轻量状态文案体现，例如“预览中”“需确认”“仅预览，确认前不会执行”。风险判断保留在系统策略和文档中，不作为当前主 UI 的可见字段。主界面仍优先服务真实任务流程：输入需求、Hermes 分析、Apply Preview、Outputs 和 Failure Review。

详细执行规则保留在 `docs/phase_10e_execution_mode_policy.md` 和 `docs/phase_10e_task_risk_matrix.md` 中。当前 Console 仍不真实执行，不调用 provider，不触发 real-run，不提供真实 dry-run 开关。

## Manual Gate 预览摘要

Phase 10E-4 在 Apply Preview 之后新增 Manual Gate 的预览摘要。它不是可执行入口，只用于告诉用户真实执行前需要确认哪些关键信息。

当前摘要只展示任务类型、模型、比例、预计输出、确认要求等轻量信息，并明确“仅预览，当前不会执行”。它不显示风险等级，风险判断留在系统策略和 `docs/phase_10e_task_risk_matrix.md` 中。

本阶段不新增真实执行能力，不调用 provider，不触发 real-run，也不提供真实 Manual Gate 执行。未来 Phase 12 才会考虑把 Manual Gate 从预览态升级为真实执行前确认。

## 16. 未来扩展方向

Phase 10C-3｜Demo Sample Task / 样本任务优化

优化 Demo 样本任务，让任务内容、参考图、预览和结果更贴近真实广告图或视频生产场景。

Phase 10C-4｜Failure Review 展示入口

补充失败场景的展示入口，让分析失败、预览失败、fallback 等状态更容易被讲清楚。

Phase 10C-5｜Preview Release 回归验证

对 Preview Release 做回归验证，确认 read-only、安全过滤、fallback、UI 状态展示和录屏路径稳定。

Phase 10D｜真实业务链路展示增强

在不破坏 dry-run / real-run 和 Manual Gate 边界的前提下，增强真实业务链路展示。

Packaging｜作品集 / Demo 封装

整理录屏、截图、文档和说明文字，让 Hermes Console 可以作为作品集或面试 Demo 被快速理解。

## 17. 录屏注意事项

- 不要说“已经全自动生产广告素材”，应表述为“支持未来接入真实业务链路”。
- 不要把 Apply Preview 说成真实生成结果，它是执行预览和确认前的计划展示。
- 不要强调按钮数量，重点讲任务流和安全边界。
- 如果 API 不可用，可以说明 fallback 让 Demo 仍然可展示，但真实数据链路仍优先走 read-only API。
- 录屏时按“是什么 -> 怎么输入 -> Hermes 怎么理解 -> 为什么先预览 -> 结果怎么追踪 -> 安全边界”这个顺序讲。
