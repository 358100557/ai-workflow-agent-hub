# Hermes Cross-Review Skeleton V1.0 Notes

## 本版本目标

建立轻量、独立、默认禁止自动触发的可选交叉验证骨架。

## 核心原则

- 默认 disabled
- 默认禁止自动触发
- 用户明确启用才执行
- 高风险也不自动触发
- 关键封存也不自动触发
- 真实 API 接入也不自动触发
- 不影响普通开发流程
- 不接真实 Claude / Gemini / DeepSeek
- 不调用真实外部 API
- 不做多 reviewer 并行
- 不做自动触发
- 不接进每个 workflow 主链路
- reviewer 也必须走 adapter + registry

## 新增能力

- BaseReviewerProvider
- MockReviewerProvider
- Reviewer Registry
- Standard Review Request
- Standard Review Result
- Review Package
- Merged Review 轻量占位
- GET /api/reviewers
- POST /api/reviews/preview
- POST /api/reviews/create
- GET /api/reviews/{review_id}
- GET /api/reviews/{review_id}/merged
- Console Cross-Review 折叠区，默认 disabled

## 当前限制

- 只支持 mock_reviewer
- Claude / Gemini / DeepSeek / Kimi / Qwen 均为 reserved
- 不接真实 API
- 不做自动多模型审查
- 不强制进入 workflow 创建链路
- 不做复杂 merge 策略
- merged_review 当前只是单 reviewer 占位合并

## 触发规则

Cross-Review 只能通过以下方式触发：

1. 用户在 Console 手动勾选 Review Enabled 并点击 Create Review Package
2. API 显式传入 review_enabled=true
3. CLI / 脚本显式传入 review_enabled=true
4. 用户明确提出启用 Cross-Review

以下情况不得自动触发：

- high risk
- release sealing
- real API integration
- provider adapter changes
- workflow core changes
- task package creation
- run-task
- hermes_watch.py
- normal development

## 后续建议

未来可选：

- 接入第一个真实 reviewer provider，但必须先 dry-run
- 支持多 reviewer 并行审查
- 支持 review result 合并策略
- 支持针对高风险任务，在用户确认后手动启用 review

这些都不是本次目标。
