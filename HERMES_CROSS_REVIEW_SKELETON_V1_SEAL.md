# Hermes Cross-Review Skeleton V1.0 Stable Seal

## 封存版本名

hermes_cross_review_skeleton_v1_default_forbidden_stable

## 封存路径

E:\AI_AGENT_WORKSPACE\_archive\hermes_cross_review_skeleton_v1_default_forbidden_stable

## 当前版本定位

Hermes Cross-Review Skeleton V1.0 是 Hermes 的轻量、独立、默认禁止自动触发的可选交叉验证骨架。

本版本只建立 reviewer provider 的基础架构，不接真实 Claude / Gemini / DeepSeek / Kimi / Qwen，不调用真实外部 API，不做多 reviewer 并行，不接入普通 workflow 主链路。

Cross-Review 是保险柜式能力：

- 能力存在
- 默认关闭
- 默认禁止自动触发
- 只有用户明确提出或显式 review_enabled=true 时才启用

## 核心原则

- Cross-Review 默认 disabled
- Cross-Review 默认禁止自动触发
- 高风险也不自动触发
- 关键封存也不自动触发
- 真实 API 接入也不自动触发
- 创建 workflow task package 不触发 review
- run-task 不触发 review
- hermes_watch.py --once 不触发 review
- Cross-Review 不接入每个 workflow 主链路
- Cross-Review 只作为独立旁路审查模块存在

## 新增能力

### 1. Reviewer Adapter 骨架

已新增或确认：

hermes/adapters/reviewers/

包含：

- __init__.py
- base.py
- mock_reviewer_provider.py
- reviewer_registry.py

### 2. Mock Reviewer

- mock_reviewer 可用
- 不调用外部 API
- 不读取 API key
- 返回标准 review result

### 3. Reserved Reviewers

已预留：

- claude_reviewer
- gemini_reviewer
- deepseek_reviewer
- kimi_reviewer
- qwen_reviewer
- doubao_reviewer
- chatgpt_reviewer

当前全部为 reserved，不允许真实调用。

### 4. Review Package

review package 独立存放：

workspace/reviews/{review_id}/

包含：

- review_request.json
- review_payload.json
- review_result.json
- merged_review.json
- logs.txt

实际测试生成示例：

workspace/reviews/review_enabled_test_20260529_151855_566102

本次封存前最新验证也生成了测试包：

workspace/reviews/review_enabled_test_20260529_160522_931345

### 5. 新增 API

- GET /api/reviewers
- POST /api/reviews/preview
- POST /api/reviews/create
- GET /api/reviews/{review_id}
- GET /api/reviews/{review_id}/merged

### 6. Console Cross-Review 区域

- Console 已新增默认折叠的 Cross-Review 区域
- Review Enabled 默认未勾选
- 页面加载不自动执行 review
- 页面加载不自动创建 review package
- 只有用户主动点击并启用 review_enabled=true 才创建 review package

## 触发规则

Cross-Review 只能通过以下方式触发：

1. 用户在 Console 手动勾选 Review Enabled 并点击 Create Review Package
2. API 显式传入 review_enabled=true
3. CLI / 脚本显式传入 review_enabled=true
4. 用户明确提出启用 Cross-Review / 做交叉验证 / 让 reviewer 复核

以下情况不得自动触发：

- high risk
- release sealing
- real API integration
- provider adapter changes
- workflow core changes
- task package creation
- POST /api/workflows/create
- run-task
- hermes_watch.py
- normal development

## 验证结果

- `python -m py_compile hermes\hermes_api.py hermes\adapters\reviewers\base.py hermes\adapters\reviewers\mock_reviewer_provider.py hermes\adapters\reviewers\reviewer_registry.py scripts\test_cross_review_skeleton.py scripts\test_create_workflow_package.py`: PASS
- `node --check hermes_console\app.js`: PASS
- `python scripts\check_architecture_rules.py`: PASS
- `python scripts\test_cross_review_skeleton.py`: PASS
- `python scripts\test_create_workflow_package.py`: PASS
- `python -m hermes.cli run-task examples\workflows\video_pipeline_basic.workflow_task.json`: PASS
- `python hermes_watch.py --once`: PASS
- 后端 `/health` HTTP 检查: PASS, `{"ok":true,"service":"hermes_api","version":"1.4.0"}`
- 前端 `http://127.0.0.1:8799` HTTP 检查: PASS, page contains `Cross-Review / Architecture Review`

## 架构规则检查结果

实际输出：

```text
[PASS] No provider-specific API calls found in workflow core.
[PASS] No API key risk keywords found in scanned workflow/core/API files.
```

## 安全检查

- 未新增真实外部 API 调用
- 未写入任何 API key / secret / token
- workflow 主流程未写死 Claude / Gemini / DeepSeek 等 reviewer
- reserved reviewer 不可真实调用
- mock_reviewer 不读取 API key
- Cross-Review 不自动触发

## V1.4 兼容性

- 未破坏 V1.4 task package 创建链路
- 创建 workflow task package 不触发 review
- workspace/tasks 结构不受影响
- workspace/reviews 独立存在

## V1.3 兼容性

- 未破坏 V1.3 Failed Workflow Panel
- 未破坏 provider adapter / registry
- 未破坏 workflow inspector

## 当前限制

- 只支持 mock_reviewer
- Claude / Gemini / DeepSeek / Kimi / Qwen 均为 reserved
- 不接真实 reviewer API
- 不做多 reviewer 并行
- 不做复杂 merge 策略
- 不自动生成 Codex 修正指令
- 不自动阻塞 workflow 执行
- 不接入普通 workflow 主链路

## 禁止事项

后续开发必须继续遵守：

- 禁止 Cross-Review 自动触发
- 禁止 risk_level=high 自动触发 review
- 禁止 release sealing 自动触发 review
- 禁止真实 API 接入时自动触发 review
- 禁止 workflow 主流程直接调用 Claude / Gemini / DeepSeek
- 禁止把 reviewer 特殊参数散落在 workflow 主流程
- 禁止把 API key / secret / token 写入代码
- 禁止没有用户确认就创建 review package
- 禁止把 review package 混入 workspace/tasks

## 下一步建议

下一步建议回到 Hermes 主线：

Hermes Console V1.5：Provider Capabilities Schema

目标：
让 Hermes 能知道每个 video provider 的能力、限制、可用状态和参数约束。

V1.5 可包含：

- video provider capabilities schema
- mock_video 完整 capabilities
- reserved provider 占位
- GET /api/providers/video 返回 capabilities
- POST /api/providers/video/preview 基于 capabilities 校验
- POST /api/workflows/create 基于 capabilities 校验
- Console 显示 provider capabilities
- reserved provider 禁止创建 task package
- task package 写入 capabilities_snapshot

注意：
Provider Capabilities Schema 不需要启用 Cross-Review，除非用户明确提出。
