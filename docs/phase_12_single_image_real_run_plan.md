# Phase 12 Single Image Real-run Plan｜单张真实执行链路侦查

## 1. 阶段定位

Phase 12 的目标是让 Hermes 从 read-only 展示进入最小真实执行闭环。Phase 12-1 只做只读侦查和前置条件计划，不执行真实生图，不调用 provider，不消耗额度，不改变 workflow、provider、Feishu、task schema 或 Console UI。

本阶段延续 Phase 10E 的边界：

- dry-run OFF 不等于执行授权。
- real-run 必须经过 Manual Gate。
- UI 不直接调用 provider。
- Console 继续只展示 normalized safe view model。
- result / adapter_result 必须可追踪，但 raw adapter/provider 信息不得进入主 UI。

## 2. 当前真实生图链路侦查

只读侦查到的当前主线链路如下：

```text
Hermes task
  -> hermes/task_runner.py
  -> HermesPlanner
  -> PlanExecutor
  -> image_generation_executor
  -> batch_image_tool_adapter
  -> local batch_image_tool CLI
  -> provider adapter
  -> result.json / adapter_result.json
```

关键文件：

- `hermes/task_runner.py`：Hermes CLI 任务入口，支持 dry-run / real-run 参数，并委托 `PlanExecutor`。
- `hermes/executor/plan_executor.py`：执行 `ExecutionPlan`，dry-run 下写 mock result，real-run 且 image step 下调用 `image_generation_executor`。
- `hermes/executors/image_generation_executor.py`：生成 Hermes execution plan、skill task、adapter result 和 result。
- `hermes/adapters/batch_image_tool_adapter.py`：把 Hermes execution plan 转为 batch image skill task，并调用 batch image tool 的 dry-run 或 real-run CLI。
- `projects/batch_image_tool/cli/run_batch_image_skill.py`：本地 batch image tool CLI 入口。该目录在当前仓库中被 gitignore 忽略，只能作为本地后端依赖线索，不应被 Console 直接调用。
- `projects/batch_image_tool/core/execution_adapter.py`：真实 provider 调用发生的位置，内部已有小批量 guardrail，但它允许小批量，不满足 Phase 12 单张强约束。
- `projects/batch_image_tool/providers/provider_factory.py`：provider factory，当前可见 APIMart、OpenAI Compatible、Banana2，Jimeng 为预留接口。

侦查结论：

- 已有真实执行能力：有。`real_run=True` 时，Hermes 可通过 image executor 转入 batch image tool real-run。
- 已有 dry-run 能力：有。dry-run 路径不会调用 provider。
- 已有单张执行能力：有候选。batch tool 中存在 `count=1`、`allow_real_execution=true`、`allow_small_batch=false` 的单张配置形态。
- result / adapter_result：已有写回文件，但 Console 展示闭环尚不稳定。历史 Hermes real-run result 中 `outputs` 为空，adapter_result 中包含 CLI summary 字段，不能直接进入 UI。
- 当前最适合 Phase 12 的链路：Hermes 主线 executor/adapter 链路，而不是 UI 直接 provider 调用，也不是直接把 batch CLI 暴露给前端。

## 3. 候选方案对比

| 候选方案 | 开发成本 | 安全性 | 复用已有能力 | result 回写 | 单张限制 | token 风险 | Phase 12 适配性 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 直接 provider 调用 | 低 | 低 | 少 | 需新增 | 需新增 | 高 | 不推荐 |
| UI 直接调用 batch CLI | 中 | 低 | 中 | 需新增 | 需新增 | 高 | 不推荐 |
| Hermes task_runner + PlanExecutor | 中 | 高 | 高 | 已有基础 | 需补强 | 低 | 推荐 |
| image_generation_executor + batch_image_tool_adapter | 中 | 高 | 高 | 已有基础 | 需补强 | 低 | 推荐 |
| batch_image_tool 单张模式 | 低 | 中 | 高 | batch tool 内已有 | 需 Hermes 层强约束 | 中 | 仅作为后端依赖 |
| Jimeng / reserved provider | 高 | 不确定 | 少 | 不确定 | 不确定 | 不确定 | 暂不推荐 |

推荐原则是继续复用 Hermes 已跟踪主线文件中的 executor/adapter 边界。batch image tool 可以作为本地 CLI 后端，但 Phase 12 不应把它暴露成 Console 按钮或前端协议。

## 4. 推荐方案

推荐 12-3 的单张 real-run 路径为：

```text
Manual Gate confirmed
  -> backend preflight
  -> task_runner / PlanExecutor
  -> image_generation_executor
  -> batch_image_tool_adapter
  -> batch image tool single-item CLI
  -> provider adapter
  -> safe result writeback
```

推荐理由：

- 复用现有 Hermes workflow / planner / executor / adapter 边界。
- 不让 UI 直接调用 provider。
- 不让 Console 处理 token、api_key、raw payload 或 provider response。
- `ExecutionPlan`、`result.json`、`adapter_result.json` 已有追踪基础。
- provider 选择留在 adapter / registry / config 机制内。
- 失败可继续进入 Failure Review，而不是让 UI 自行处理异常。
- 后续只需要在 backend preflight 与 safe writeback 层补强，不需要改变 task schema。

不推荐的方案：

- UI 直接调用 provider：违反前端不绕过 backend task/workflow 协议的架构边界。
- UI 直接调用 batch CLI：会把 command、stdout/stderr、provider 配置和本地路径风险带到前端。
- 直接用 batch tool 小批量 guardrail：它不是 Hermes 的单张 real-run 安全边界，不能防止未来误触发批量或视频任务。

## 5. 单张 real-run 最小输入

后续 12-3 的单张 real-run 最小输入应包含：

- `taskId`：任务 ID，必须存在且可追踪。
- `taskType`：必须是 `image_generation`。
- `prompt`：最终生成 prompt，不能为空。
- `model` / `provider`：必须明确，推荐从 adapter / provider config 读取默认模型，但执行前要落入可审计摘要。
- `ratio`：必须是支持的比例，例如 `16:9`。
- `outputCount`：必须固定为 `1`。
- `outputDir`：必须是允许的输出目录。
- `dryRun` / `realRun` flag：只描述执行模式，不代表最终授权。
- `manualGateConfirmed`：必须为确认态。
- `selectedCandidateId` 或等价候选标识：用于证明 Apply Preview 后选择的是哪一个候选。

阻断规则：

- `outputCount` 不等于 `1` 必须 blocked。
- 批量数量大于 `1` 必须 blocked。
- 视频任务必须 blocked。
- 多 prompt / 多候选同时执行必须 blocked。
- 缺 prompt、model、outputDir、manualGateConfirmed 任一项必须 blocked。
- dry-run OFF 不能直接触发执行，仍需 Manual Gate confirmed。

## 6. 前置条件检查清单

12-3 执行前必须新增或确认以下 backend preflight。12-1 不实现这些检查，只定义要求：

- task schema 不变，使用已有任务字段或后端派生字段。
- `taskType === "image_generation"`。
- `outputCount === 1`。
- `providerCount === 1`。
- `model` 非空。
- `prompt` 非空。
- `outputDir` 非空且位于允许输出区域。
- `manualGateConfirmed === true`。
- `selectedCandidateId` 已存在或能追踪 Apply Preview。
- `batch mode` disabled。
- video step blocked。
- external publish blocked。
- overwrite / delete blocked。
- provider 是已知 image provider，Jimeng 等预留接口 blocked。
- 执行前再次运行 health check / preflight。
- preflight 失败只写安全失败摘要，不调用 provider。

## 7. result / adapter_result 回写计划

当前侦查结果：

- Hermes `result.json` 已有字段：`task_id`、`status`、`executor`、`real_run`、`provider`、`mode`、`message`、`execution_plan_path`、`skill_task_path`、`adapter_result_path`、`adapter_cli_returncode`、`adapter_cli_success`、`outputs`、`summary`。
- Hermes `adapter_result.json` 已有字段：`adapter`、`adapter_version`、`mode`、`provider`、`execution_plan_path`、`skill_task_path`、`cli_result`、`message`。
- batch tool result 内部有 `output_paths`、`success_count`、`failed_count`、`task_preview` 等字段。
- Console 当前通过 `workflowDataAdapter` 读取 `result.safe_outputs`、`result.safeOutputs`、`result.outputs`、`safe_outputs`、`safeOutputs`、`outputs`、`expected_outputs`。
- Console safe output 白名单包括 `images`、`image`、`image_path`、`image_url`、`preview_image`、`thumbnail`、`files`、`artifacts`。

推荐回写计划：

- `result.json` 存业务结果摘要和 Console 可展示安全输出。
- `adapter_result.json` 存 adapter 输出摘要和 CLI/provider 执行摘要，但不作为 UI 直接展示来源。
- 对真实图片输出，推荐写入：

```json
{
  "safe_summary": "生成结果已完成，可在 Console 中查看。",
  "safe_outputs": {
    "images": [
      "relative/path/to/generated-image.png"
    ]
  }
}
```

- 图片路径优先使用 repo/workspace 可服务的相对路径或安全 URL，不写内部绝对路径。
- `outputs.images` 可保留同样的安全相对图片路径，供现有 adapter fallback 读取。
- `adapter_result.json` 可以记录 returncode / success / provider alias / adapter version，但 raw command、stdout、stderr、payload、request、response 不进入 Console。
- 失败时写入安全 `errorSummary` / Failure Review 摘要：阶段、失败类型、业务影响、可读原因、人工建议和 blocked actions。
- 失败摘要不得包含 raw provider response、stack、stdout/stderr、token、api_key、Authorization、internal path 或 absolute path。

当前风险：

- 现有历史 Hermes real-run result 可显示 adapter 成功，但 `outputs` 为空。
- 现有 adapter_result 包含 CLI 字段，不能直接进入 UI。
- 因此不建议在 safe writeback 完成前把 12-3 作为可展示闭环发布。

## 8. token / provider 安全边界

侦查结果：

- 本地 batch image tool 存在 `.env` 配置机制，代码通过环境变量读取 provider key。
- 根目录存在 `config.json` / `config.json.example` 机制。
- 当前只确认配置机制存在，未读取、输出或复制任何真实 key / token / secret 值。
- `.env` 与 `projects/` 在当前 gitignore 中被忽略。

安全边界：

- key 只能由 backend/provider adapter 在运行时读取。
- key 不得写入 `result.json`。
- key 不得写入 `adapter_result.json`。
- key 不得进入 Console API response。
- key 不得进入 docs。
- key 不得提交 git。
- key 不得通过 stdout/stderr、raw command、request、response 或 payload 泄露到 UI。
- 如果后续发现配置方式不安全，应停止并报告，不在执行阶段顺手修复。

## 9. 单张限制 guardrail

后续 12-3 必须在真正执行前执行以下 guardrail：

- `outputCount` 必须等于 `1`。
- `taskType` 必须是 `image_generation`。
- batch mode 必须 disabled。
- video task 必须 blocked。
- multiple prompts 必须 blocked。
- provider count 必须等于 `1`。
- model 必须明确。
- prompt 必须存在。
- output directory 必须明确且可写。
- Manual Gate 必须 confirmed。
- dry-run OFF 不等于执行，仍需 confirmed。
- 执行前再做一次 preflight，不允许沿用旧 UI 状态。
- 任何覆盖已有输出文件的行为必须 blocked。
- 任何外部发布、删除、覆盖、视频生成或批量任务必须 blocked。

batch image tool 自身的小批量 guardrail 只能作为底层补充，不能替代 Hermes 的单张限制。

## 10. UI 文案原则

Phase 12 后续 UI 文案应使用自然产品语言，不使用测试感文案，不暴露工程策略对象，也不显示风险等级。

推荐未来 UI 文案：

- 模型：GPT Image 2.0
- 比例：16:9
- 预计输出：1 张
- 确认生成
- 生成中
- 生成结果

UI 不应出现 provider payload、raw command、stdout/stderr、api_key、token、Authorization、internal path、absolute path，也不应新增 Retry / Re-run / Execute / Real Run 等执行入口。真实确认入口只能在 Manual Gate 可确认态完成后出现，并由后端 workflow 控制。

## Phase 12-3A Single Image Real-run

12-3A 接入单张真实生图 real-run 闭环。该入口只能在 Manual Gate 已确认后出现，并且必须由本地后端 route 触发现有 executor / adapter 链路；Console 不直接调用 provider，不拼接 provider payload，也不读取 token 或 api_key。

本阶段已落地的边界：

- Manual Gate 必须是 `confirmed`，且 `mode` 必须是 `ready_to_execute`。
- `scope` 必须是 `single_image`。
- `output_count` 必须固定为 `1`。
- 批量、视频、多 prompt、多 provider、请求体覆盖 output count 或携带 blocked key 时必须拒绝。
- provider 调用只能经过 `PlanExecutor -> image_generation_executor -> batch_image_tool_adapter -> local batch_image_tool CLI -> provider adapter`。
- 结果只写入 safe `result` / `adapter_result` 摘要，并由 `workflowDataAdapter` 继续输出 normalized safe view model。
- Console 只展示 safe outputs，例如生成图片的安全可访问 URL，不展示 raw provider response、token、payload、stdout、stderr、command 或内部路径。
- 失败时写入 Failure Review safe summary，包含失败阶段、安全摘要、可能原因、人工动作和 blocked actions。
- 不自动 retry，不自动 replan，不继续生成第二张图片。

本阶段不支持批量，不支持视频，不支持外部发布，不允许绕过 Manual Gate。后续 Phase 12-4 继续增强真实结果展示与 safe outputs 的产品化呈现。

## Phase 12-2 Manual Gate Confirmable State

12-2 将 Manual Gate 从预览态升级为可确认态。用户点击“确认生成”后，只写入 safe confirmation state，用于后续 12-3 real-run 前置条件，不代表真实生成已经开始。

确认状态边界：

- 只写入 `manual_gate` metadata。
- `status` 写为 `confirmed`，`mode` 写为 `ready_to_execute`。
- `scope` 必须是 `single_image`。
- `output_count` 必须是 `1`。
- `confirmed_by` 使用 `local_user` 等安全标签。
- UI 只展示 normalized safe view model 中的确认状态。

本阶段仍不做：

- 不调用 provider。
- 不执行 CLI。
- 不写 `result.json`。
- 不写 `adapter_result.json`。
- 不消耗额度。
- 不触发 batch / video。
- 不显示风险等级。

批量 / 视频仍 blocked。缺少 prompt、model、ratio 或 Manual Gate 前置条件不满足时，不能写入 confirmed。

UI 文案保持产品语言：使用“确认生成”“已确认，等待执行”“预计输出：1 张”等表达，不使用测试感文案，也不声称当前已经支持真实生成。

## 11. 后续 Phase 12 建议

建议按以下阶段推进：

- 12-2：Manual Gate 可确认态。只把预览态升级为可确认状态，写明确认记录，不调用 provider。
- 12-3：单张真实生图 real-run 接入。只允许 `outputCount=1`，通过 backend preflight 后进入 Hermes executor/adapter 链路。
- 12-4：result / adapter_result 回写与 Console 展示。把真实输出转换为 `safe_outputs.images` 或等价安全字段，确保 Console 不展示 raw adapter/provider 信息。
- 12-5：真实失败回写与 Failure Review。把 provider 失败、超时、输出缺失等转为安全失败摘要和人工建议。
- 12-6：单张真实链路回归验证与封存。验证不触发批量、视频、外部发布、覆盖、secret 泄露或无确认执行。

进入 12-3 前的硬条件：

- Manual Gate 可确认态已经完成。
- backend preflight 已覆盖单张限制。
- safe writeback 计划已具体化。
- provider 配置机制确认安全。
- 失败回写路径确认不会泄露 raw response 或敏感字段。

## 12. 当前结论

当前可用真实生图链路可以确认：Hermes 主线已有 `PlanExecutor -> image_generation_executor -> batch_image_tool_adapter`，本地 batch image tool 也有单张配置形态和真实 provider adapter。

但当前不建议直接进入 12-3 real-run 实现。原因是 Hermes 历史 real-run result 尚未稳定写入 Console 可展示的 safe outputs，adapter_result 也包含不适合 UI 展示的 CLI 摘要字段。

建议进入 12-2：Manual Gate 可确认态。12-2 不应调用 provider，也不应执行真实生图。完成 Manual Gate confirmed 语义后，再进入 12-3 的单张 backend preflight 和真实执行接入；12-4 必须完成安全输出回写，才能形成 Console 展示闭环。
