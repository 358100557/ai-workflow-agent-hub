# Phase 10E Release Summary

## 1. Phase 10E 定位

Phase 10E 用于定义 Hermes Console 从 read-only preview 走向未来真实执行前的安全边界。它只完成执行模式、任务风险矩阵、极轻量 UI 表达和 Manual Gate 预览摘要，不接入真实执行。

当前 Console 仍然是只读预览工作台：不调用 provider，不进入 real-run，不接 POST / PUT / DELETE，不改变 workflow、provider registry、Feishu 或 task schema。

## 2. 10E-1 到 10E-4 完成清单

1. 10E-1：新增执行模式策略，定义 `read_only`、`dry_run`、`manual_real_run` 和 `blocked`。
2. 10E-2：新增任务风险矩阵，定义 low / medium / high / blocked 与任务类型之间的关系。
3. 10E-3：新增执行状态极轻量文案，不新增执行策略大卡片、不新增右侧信息栏。
4. 10E-4：新增 Manual Gate 预览摘要，使用克制折叠形态，默认只展示一行确认摘要。

## 3. 执行模式规则摘要

- `read_only`：只展示数据，不执行任务。
- `dry_run`：用于计划、预览和 mock result，不真实调用生成服务。
- `manual_real_run`：表示可以进入真实执行准备状态，但必须经过 Manual Gate。
- `blocked`：用于危险、外部影响、破坏性或边界不清的任务，禁止直接执行。

dry-run 可由用户手动开关，但 dry-run OFF 不等于立即执行。任何 real-run 都必须经过 Manual Gate，并由后端 workflow 控制。

## 4. 任务风险矩阵摘要

- 单张生图：可进入 manual_real_run 准备状态，但仍需 Manual Gate。
- Prompt 优化：可 dry_run 或 read_only。
- 批量生图：建议 dry_run + Manual Gate，关闭 dry-run 时需要强提醒。
- 多候选生图：建议先预览，用于创意方向确认。
- 视频生成：可关闭 dry-run，但必须强提醒并经过 Manual Gate。
- 批量视频：可关闭 dry-run，但必须强提醒、二次确认并经过 Manual Gate。
- 外部发布、删除、覆盖文件、未知危险操作：保持 blocked 或独立人工流程。
- Demo 展示与失败复盘：保持 read_only。

LLM 可以参与理解任务类型和上下文，但不能直接决定真实执行，也不能绕过风险矩阵和 Manual Gate。

## 5. UI 表达原则

工程策略隐藏在体验背后。Console 主界面只保留极轻量状态表达，继续服务单主线任务流：用户任务、业务链路、只读数据、Hermes 分析、Apply Preview、Manual Gate 预览摘要、Outputs、Failure Review。

当前 UI 不显示风险等级，不新增执行模式大卡片，不新增右侧独立信息栏，不新增弹窗或工程说明面板。

## 6. Manual Gate 预览摘要

Manual Gate 预览摘要位于 Apply Preview 之后、Outputs 之前。它默认只展示一行确认摘要，可展开查看任务类型、模型、比例、预计输出、执行方式和确认要求。

该区域不是可执行入口。“进入确认（预览态）”为禁用态，只用于说明未来确认流程位置。当前不会触发 provider，不会触发 real-run，也不会发起 POST / PUT / DELETE。

## 7. 当前不做的事情

- 不实现真实 dry-run 开关。
- 不实现 real-run。
- 不调用 provider。
- 不调用 Feishu。
- 不新增 Retry / Re-run / Execute / Real Run / Apply to Production 入口。
- 不自动 retry。
- 不自动 replan。
- 不自动修复。
- 不新增可执行 Manual Gate。
- 不改变 workflow、provider、Feishu 或 task schema。
- 不处理 `data/golden_memory.json`。
- 不进入作品集 Packaging。
- 不进入 Phase 12。

## 8. 安全边界

UI 只展示 normalized safe view model，不展示 raw task、raw result、raw API response、raw execution policy、raw payload、api_key、token、Authorization、credential、env、stdout、stderr、cli、internal path 或 absolute path。

Apply Preview 仍然只作为执行预览和人工确认材料，不调用 LLM，不调用 provider，不触发 real-run，不调用真实外部 API。

## 9. 回归验证结果

- 文档验证：执行模式策略、任务风险矩阵、demo storyline 与 10E-3 / 10E-4 UI 边界一致。
- 语法验证：`hermes_console/app.js` 与 `hermes_console/workflowDataAdapter.js` 通过语法检查。
- HTTP smoke：read-only server 的页面、静态资源、recent tasks 与小米 SU7 样本任务均可通过 GET 读取。
- DOM smoke：页面可渲染主任务流；Manual Gate 预览摘要位于 Apply Preview 之后、Outputs 之前；按钮为禁用预览态。
- 危险关键词检查：代码中只发现 GET；敏感词出现在 blocked keys、安全过滤或文档安全边界语境；渲染 DOM 未出现风险等级和执行入口标签。
- Git 范围检查：未修改 workflow、provider、Feishu、task schema、readOnlyApiServer.js 或 `data/golden_memory.json`。

## 10. 收口结论

Phase 10E 可以收口。当前成果完成了从执行模式规则、风险矩阵、极轻量 UI 表达，到 Manual Gate 预览摘要的一致性封存。

10E 没有新增真实执行能力，也没有改变 dry-run / real-run 边界。后续如进入真实执行，必须在独立阶段重新声明影响范围、人工确认协议、回归验证和安全封存标准。

## 11. 下一步 Phase 12

Phase 12 可考虑单张真实执行链路接入，但前提是单独设计并验证：

- Manual Gate 从预览态升级为真实执行前确认。
- 单张生图 real-run 的后端 workflow 控制。
- provider adapter / registry 边界。
- 结果产物、failure review 和审计记录。
- 强制回归验证与可回滚策略。
