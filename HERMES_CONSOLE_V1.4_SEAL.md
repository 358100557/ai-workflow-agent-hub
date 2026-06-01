# Hermes Console V1.4 Stable Seal

## 封存版本名

hermes_console_v1.4_task_package_standard_stable

## 封存路径

E:\AI_AGENT_WORKSPACE\_archive\hermes_console_v1.4_task_package_standard_stable

## 当前版本定位

Hermes Console V1.4 是 Hermes 从 workflow preview 创建升级到标准 task package 创建链路的稳定版本。

本版本让 Console 创建的 workflow 不再只是 JSON preview，而是可以写入标准 task package，并支持 Console 读取新建 workflow、读取 package_index、显示 created/pending stages。

## V1.4 新增能力

### 1. Preview JSON 保留

- POST /api/workflows/create preview_only=true 可用
- 只返回 JSON preview
- 不写入文件
- 保持 V1.3 行为兼容

### 2. Create Task Package

- POST /api/workflows/create preview_only=false 可用
- 可创建标准 task package
- 可返回 workflow_id
- 可返回 package_path
- 可返回创建的文件列表
- 重复 workflow_id 返回 409 清晰错误

### 3. 标准 Task Package 结构

新建 workflow package 包含：

- workflow_task.json
- package_index.json
- execution_plan.json
- skill_task.json
- provider_request.json
- provider_payload.json
- adapter_result.json
- result.json
- logs.txt

### 4. Console 可读取新建 workflow

- 创建成功后可刷新 workflow 列表
- 可加载新 workflow detail
- 新 workflow stages 显示 create_workflow_task=success
- 新 workflow stages 显示 video_provider_preview=pending
- package_index 可读取

### 5. Workflow API 增强

- GET /api/workflows 现在可读取 hermes_workspace/workflows 和 workspace/tasks
- GET /api/workflows/{workflow_id} 支持读取新 package workflow
- GET /api/workflows/{workflow_id}/package-index 支持读取新 package 根目录 package_index.json

### 6. V1.3 功能兼容

- V1.3 Failed Workflow Panel 未破坏
- V1.3 provider adapter / registry 未破坏
- workflow_demo_video_001 可读取
- workflow_demo_failed_001/failures 可读取
- GET /api/providers/video 可用
- POST /api/providers/video/preview 可用

## 标准 Task Package 结构

```text
workspace/tasks/{workflow_id}/
  workflow_task.json
  package_index.json
  execution_plan.json
  skill_task.json
  provider_request.json
  provider_payload.json
  adapter_result.json
  result.json
  logs.txt
```

## 关键文件说明

### package_index.json
作为 task package 的索引文件，记录 workflow_id、package_path、status、files、summary。

### provider_request.json
记录 Hermes 标准 video request，当前 provider=mock_video。

### provider_payload.json
记录 mock_video dry-run / preview payload，不包含真实外部 API 调用。

### adapter_result.json
记录 adapter 标准化结果，当前状态为 created。

### result.json
记录 Hermes 最终结果状态，当前状态为 created。

### logs.txt
记录 workflow package 创建日志。

## 新增或增强 API

- GET /api/workflows
- POST /api/workflows/create preview_only=true
- POST /api/workflows/create preview_only=false
- GET /api/workflows/{workflow_id}
- GET /api/workflows/{workflow_id}/package-index
- GET /api/workflows/workflow_demo_failed_001/failures
- GET /api/providers/video
- POST /api/providers/video/preview

## 验证结果

- python -m py_compile hermes\hermes_api.py scripts\test_create_workflow_package.py: PASS
- node --check hermes_console\app.js: PASS
- python scripts\check_architecture_rules.py: PASS
- python scripts\test_create_workflow_package.py: PASS
- GET /api/workflows: PASS
- POST /api/workflows/create preview_only=true: PASS
- POST /api/workflows/create preview_only=false: PASS
- GET /api/workflows/{new_workflow_id}: PASS
- GET /api/workflows/{new_workflow_id}/package-index: PASS
- GET /api/workflows/workflow_demo_video_001: PASS
- GET /api/workflows/workflow_demo_failed_001/failures: PASS
- GET /api/providers/video: PASS
- POST /api/providers/video/preview: PASS
- backend 8789 + frontend 8799 HTTP check: PASS
- python -m hermes.cli run-task examples\workflows\video_pipeline_basic.workflow_task.json: PASS
- python hermes_watch.py --once: PASS

## 架构规则检查结果

```text
[PASS] No provider-specific API calls found in workflow core.
[PASS] No API key risk keywords found in scanned workflow/core/API files.
```

## 安全检查

- V1.4 未新增真实外部 API 调用
- 未写入任何 API key / secret / token
- workflow 主流程未写死具体 provider API
- provider_request.json 中 provider=mock_video
- result.json 状态为 created

## V1.3 兼容性

- 未破坏 V1.3 Failed Workflow Panel
- 未破坏 V1.3 Stage Detail
- 未破坏 V1.3 provider adapter / registry
- 未破坏 V1.3 workflow preview
- 未破坏 V1.3 架构规则检查

## 当前限制

- 暂未执行真实 workflow
- 暂未接真实 video provider
- 暂未真实生成 execution_plan
- 暂未真实生成 skill_task
- provider_payload 仍为 mock / dry-run preview
- result 状态为 created
- stage retry 尚未实现
- provider capabilities schema 尚未实现
- workflow_task.json 当前已生成
- task package 当前仍是草稿创建链路，尚未接长期 worker

## 禁止事项

后续开发必须继续遵守：

- 禁止 workflow 主流程直接调用具体平台 API
- 禁止把 provider 特殊参数散落在 workflow 主流程
- 禁止把 API key / secret / token 写入代码
- 禁止跳过 mock / dry-run 直接接真实 API
- 禁止没有失败诊断就接入复杂平台
- 禁止没有回归验证就封存新版本
- 禁止破坏标准 task package 结构

## 下一步建议

Hermes Console V1.5 建议方向：

Provider Capabilities Schema

目标：
让 Hermes 不只是知道有哪些 provider，还知道每个 provider 能做什么、不能做什么、需要哪些参数、参数限制是什么。

V1.5 可包含：
- provider capabilities schema
- GET /api/providers/video 返回 capabilities
- Console 根据 capabilities 显示 / 禁用参数
- 支持 reserved / available / disabled provider 状态
- 支持 max_duration_sec / supported_aspect_ratios / supported_resolutions / supported_models
- 支持 supports_first_frame / supports_last_frame / supports_reference_video / supports_seed / supports_negative_prompt
- 继续保持 mock / dry-run，不接真实 API

V1.6 再考虑：
接入第一个真实 video provider adapter，但必须先 dry-run，再 real-run。
