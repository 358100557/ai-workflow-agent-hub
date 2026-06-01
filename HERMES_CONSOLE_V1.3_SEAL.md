# Hermes Console V1.3 Stable Seal

## 封存版本名

hermes_console_v1.3_workflow_create_failed_panel_video_adapter_rules_stable

## 封存路径

E:\AI_AGENT_WORKSPACE\_archive\hermes_console_v1.3_workflow_create_failed_panel_video_adapter_rules_stable

## 当前版本定位

Hermes Console V1.3 是 Hermes 从 workflow inspector 升级到 workflow 创建入口、失败诊断面板、stage 状态增强、video provider adapter 预留和架构规则固化的稳定版本。

## V1.3 新增能力

### 1. Workflow 创建入口

- 新增 POST /api/workflows/create
- Console 可创建 workflow task preview
- 当前为 preview only JSON
- 支持 prompt / template / mode / video provider / model / duration / aspect ratio / resolution / fps
- Preview JSON 中包含 video provider 配置

### 2. Failed Workflow Panel

- 新增 GET /api/workflows/{workflow_id}/failures
- 支持 workflow_demo_failed_001 失败样例
- 可显示 failed stage
- 可显示 error type
- 可显示 error message
- 可辅助定位失败原因

### 3. Stage 状态增强

- Stage 显示 index
- Stage 显示 summary
- Stage 显示 duration_ms
- Stage 显示 retry_count
- 支持 Stage Detail 查看
- 保留 V1.2 原有 task detail / result / adapter_result / logs 能力

### 4. Video Provider Adapter 预留

- 新增 GET /api/providers/video
- 新增 POST /api/providers/video/preview
- 新增或确认 BaseVideoProvider interface
- 新增或确认 mock_video_provider
- 新增或确认 provider_registry
- mock_video provider 可用
- unknown provider 有清晰错误

### 5. 架构规则固化

- 新增 ARCHITECTURE_RULES.md
- 新增 HERMES_PROVIDER_ADAPTER_RULES.md
- 新增 scripts/check_architecture_rules.py
- 明确 workflow 主流程不能写死 provider
- 明确外部 API 接入必须走 provider adapter + registry
- 明确标准 request / result / error / artifact / logs
- 明确真实 API 前必须先 mock / dry-run
- 明确 API key 不允许写入代码
- 明确稳定版本必须封存并可回滚

## 新增 API

- GET /api/providers/video
- POST /api/providers/video/preview
- POST /api/workflows/create
- GET /api/workflows/{workflow_id}/package-index
- GET /api/workflows/{workflow_id}/failures

## 验证结果

- python -m py_compile hermes\hermes_api.py hermes\adapters\video\base.py hermes\adapters\video\mock_video_provider.py hermes\adapters\video\provider_registry.py hermes\workflow\stages\video\prepare_video_generation_task.py hermes\workflow\stages\video\dry_run_video_generation.py scripts\check_architecture_rules.py: PASS
- node --check hermes_console\app.js: PASS
- python scripts\check_architecture_rules.py: PASS
- GET /api/workflows/workflow_demo_video_001: PASS
- GET /api/workflows/workflow_demo_failed_001/failures: PASS
- GET /api/workflows/workflow_demo_video_001/package-index: PASS
- POST /api/workflows/create: PASS
- GET /api/providers/video: PASS
- POST /api/providers/video/preview: PASS
- provider registry / mock provider validate/build/submit/poll/normalize: PASS
- unknown provider clear error: PASS
- python -m hermes.cli run-task examples\workflows\video_pipeline_basic.workflow_task.json: PASS
- python hermes_watch.py --once: PASS
- backend start validation on 8789: PASS
- frontend start validation on 8799 with ?api=http://127.0.0.1:8789: PASS

## 架构规则检查结果

```text
[PASS] No provider-specific API calls found in workflow core.
[PASS] No API key risk keywords found in scanned workflow/core/API files.
```

## V1.2 兼容性

- 未破坏 V1.2 workflow inspector
- 未破坏 task detail
- 未破坏 result
- 未破坏 adapter_result
- 未破坏 logs
- 未破坏 single_task 回归
- 当前 dry-run 视频 stage 仍不调用真实 provider，只通过 mock_video adapter 返回标准结果

## 当前限制

- Workflow 创建目前是 preview only JSON
- 暂未写入真实 workflow_task 文件
- 暂未接真实 Gemini
- 暂未接真实 RunningHub / Kling / Seedance / 即梦 / LibTV
- 暂未接真实视频生成
- 暂未实现复杂 DAG
- 暂未实现 stage retry 真实执行
- 暂未实现 provider capabilities 驱动 UI 动态渲染
- 暂未实现正式任务队列和长期 worker

## 禁止事项

后续开发必须继续遵守：

- 禁止 workflow 主流程直接调用具体平台 API
- 禁止把 provider 特殊参数散落在 workflow 主流程
- 禁止把 API key / secret / token 写入代码
- 禁止跳过 mock / dry-run 直接接真实 API
- 禁止没有失败诊断就接入复杂平台
- 禁止没有回归验证就封存新版本

## 下一步建议

Hermes Console V1.4 可选方向：

1. 将 Create Workflow Task 从 preview only 升级为可写入草稿文件
2. 增加 provider capabilities schema，让 Console 根据 provider 能力动态显示参数
3. 做 RunningHub 或 Gemini 的真实 video provider adapter，但必须先 mock / dry-run，再 real-run
4. 增加 failed stage retry 入口
5. 增加一键 regression check 脚本
6. 增加 task package 标准目录结构

建议优先级：

V1.4：
Create Workflow Task 写入草稿文件 + provider capabilities schema

V1.5：
接入第一个真实 video provider，但只通过 adapter 接入，不改 workflow 主流程
