# Phase 21 Portfolio Evidence Pack

## 1. Project Summary

Hermes 是一个接入真实飞书协作入口的 AIGC 工作流 Agent 原型。用户可通过手机飞书提交自然语言任务，系统生成受控预览，经人工确认后真实生图，并将结果图片直接回传到飞书群。

当前版本定位为 MVP / Lite 原型，适合展示 AI 工作流 PM、Agent Harness、Human-in-the-loop 治理和 AIGC 任务协议化能力；不表述为完整生产系统。

## 2. End-to-End Workflow

核心链路：

Feishu Entry -> Task Draft -> Scenario Protocol -> Apply Preview -> Manual Gate -> Approved Real-run -> Provider Adapter -> Artifact Store -> Feishu Text Callback -> Feishu Inline Image Callback

对外解释：

- 用户在手机飞书里用自然语言提出 AIGC 图像任务。
- Hermes 接收消息后先生成 task draft，而不是直接执行。
- 系统用 scenario protocol 描述任务场景，再生成 apply preview。
- Manual Gate 阻断未确认任务，任务停在 waiting_approval。
- 人工确认 approved 后，系统才触发一次真实单图生成。
- 生成结果被持久化为可追踪 artifact。
- 系统先支持文字结果 callback，再支持飞书内联图片直接显示。

## 3. Architecture Overview

面试版架构说明：

- Feishu Entry：真实协作入口，承接手机端自然语言任务。
- Task Draft：把入口消息转成 Hermes 内部任务草稿。
- Scenario Protocol：用 scenario_group / scenario_domain / scenario_family / scenario_type 表达任务类型，避免写死单一样本。
- Apply Preview：把任务转成执行前预览，只展示必要确认信息。
- Manual Gate：人工确认边界，阻止 waiting_approval 自动执行。
- Approved Real-run：只有 approved 后才允许进入真实单图生成。
- Provider Adapter：真实 Provider 调用通过既有适配层，不在 workflow 中硬编码。
- Artifact Store：真实图片从临时位置持久化到项目输出结构，并由 result / adapter_result 引用。
- Feishu Callback：先完成文字结果回传，再完成内联图片回传。

## 4. Implemented Capabilities

- 飞书真实入口接入。
- 手机自然语言任务接收。
- task draft 生成。
- apply preview 生成。
- Manual Gate 人工确认。
- waiting_approval 阻断。
- approved 后真实单图生成。
- Provider Adapter 调用。
- 真实 artifact 持久化。
- result / adapter_result 引用真实 artifact。
- Feishu 成功 / 失败文字 callback。
- Feishu 内联图片 callback。
- duplicate callback guard。
- duplicate image callback guard。
- placeholder / mock safe image 拦截。
- credentials 保护，不把敏感配置写进输出摘要。
- project output 下真实图片不提交 git。

## 5. Safety & Governance

对外可读安全边界：

- 未确认任务不会自动执行。
- waiting_approval 不调用 Provider。
- callback 不会触发 real-run。
- callback 不重复发送。
- 图片 callback 不上传 placeholder。
- 不把本地绝对路径发到飞书消息文本。
- 不暴露 credentials 或 webhook 配置。
- 真实图片 artifact 保存在 project output，且不提交 git。
- Phase 21D-1 公网链接托管未实现，仅作为安全 fallback。
- 飞书内联图片回传已实现，是当前可见结果交付的主要展示方式。

## 6. Evidence Checklist

必选截图：

- 飞书手机端发送自然语言任务截图。
- 飞书文字任务完成 callback 截图。
- 飞书内联图片直接显示截图。
- 生成出的新能源车商业广告图原图。
- Phase 21D-Final PASS 终端截图。
- 对外面试版架构图。

可选截图：

- Phase 21A real-run PASS。
- Phase 21A-Fix artifact persisted PASS。
- Phase 21B callback PASS。
- Phase 21D-2 inline image callback PASS。
- Console 或 result / adapter_result artifact 证据截图。

不应展示的信息：

- API credential、webhook 配置、完整请求头。
- 本地绝对路径。
- Provider 原始敏感响应。
- 真实业务客户素材。
- 未经脱敏的运行日志。

## 7. Key Commits

- `db4ad41` Phase 21A add approved single-image real-run bridge for Feishu tasks
- `95d5463` Phase 21A fix persist real provider image artifact
- `ccbc370` Phase 21B add lite Feishu result callback for approved image tasks
- `0db65b0` Phase 21D-1 add result link callback lite for Feishu tasks
- `c29e340` Phase 21D-2 add inline Feishu image callback lite
- `eaa6260` Phase 21D final seal visible result delivery workflow

## 8. Bug-driven Governance Method

Hermes 的系统治理不是一开始堆复杂架构，而是从真实工作流里的问题倒推必要控制层。

飞书消息可能误触发执行，所以加入 Manual Gate。waiting_approval 可能被绕过，所以引入 safe_to_execute 和 auto_execute_blocked。callback 可能重复发送，所以增加 duplicate callback guard。真实图一开始只落在临时目录，所以补 artifact persistence。result 曾经可能指向占位图，所以修复 result reference。链接回传可能泄露本地路径，所以补 result link safety。文字 callback 不够直观，所以追加 inline image callback。Windows 中文输出可能导致 bridge 失败，所以做 UTF-8 输出兼容。

这套方法的重点不是过度工程化，而是在每个真实失败点出现后，补一层刚好够用、可验证、可回滚的治理。

## 9. Interview Talk Track

我做了一个叫 Hermes 的 AIGC 工作流 Agent 原型，目标是把飞书里的自然语言任务安全地接入真实生图流程。用户可以在手机飞书里发一句任务，系统不会直接执行，而是先生成 task draft 和 apply preview，再通过 Manual Gate 等待人工确认。确认后才允许调用真实 Provider 生成一张图，并把真实图片 artifact 持久化，最后通过飞书文字和内联图片 callback 把结果交付回群里。

这个项目的重点不是单次生图，而是治理链路：我处理了 waiting_approval 被绕过、callback 重复发送、真实 artifact 丢在临时目录、result 指向占位图、本地路径泄露、Windows 中文输出异常等问题。它证明我能把 AI 能力接入真实协作入口，并用 Human-in-the-loop、任务协议和安全边界把执行风险管住。

## 10. README Reusable Copy

### Project Overview

Hermes is a Lite AIGC workflow agent prototype connected to a real Feishu collaboration entry. It turns natural language requests into governed image generation tasks with preview, approval, execution, artifact persistence, and visible result delivery.

### What It Does

用户可通过手机飞书提交自然语言图像任务。Hermes 接收后生成 task draft 和 apply preview，经 Manual Gate 人工确认后触发单图 real-run，并将结果通过飞书文字 callback 和内联图片 callback 回传。

### Workflow

Feishu Entry -> Task Draft -> Scenario Protocol -> Apply Preview -> Manual Gate -> Approved Real-run -> Artifact Store -> Feishu Callback

### Key Capabilities

- Real Feishu entry.
- Natural language task intake.
- Scenario-aware task protocol.
- Apply preview before execution.
- Manual Gate approval.
- Approved single-image real-run.
- Real artifact persistence.
- Text result callback.
- Inline image callback.
- Duplicate callback protection.

### Safety & Governance

Hermes blocks unapproved execution, prevents callback-triggered real-run, rejects placeholder image delivery, guards duplicate sends, and keeps sensitive configuration out of user-facing messages.

### Current Status

Phase 21 seals an end-to-end visible result delivery MVP. It is suitable for portfolio demonstration and interview discussion, but it is not a full production system.

### Future Enhancements

Future work includes button-based Feishu approval, public asset hosting, Good Case / Template Memory, error taxonomy, richer team approval, and batch or video workflows.

## 11. Future Enhancements

以下均为未实现 / 规划中：

- 飞书按钮式人工确认。
- Good Case / Template Memory。
- Template Matching。
- Execution Error Taxonomy。
- Result Hosting / Public Asset URL。
- 批量素材工作流。
- 视频分镜 / 视频生成链路。
- 多 Provider fallback。
- 成本统计。
- 团队审批 / 权限治理。

## 12. Current Status

Phase 21 已完成可展示闭环：

- 真实 Feishu 入口接入 Hermes。
- 手机自然语言任务进入受控任务协议。
- Manual Gate 阻止未确认任务执行。
- approved 后完成一次真实单图生成。
- 真实 artifact 已持久化并可追踪。
- Feishu 文字 callback 成立。
- Feishu 内联图片直接显示成立。

仍需克制表达：

- 不声称已完成完整生产系统。
- 不声称已实现公网图片链接托管。
- 不声称已支持批量、视频、多 Provider fallback 或团队审批。
