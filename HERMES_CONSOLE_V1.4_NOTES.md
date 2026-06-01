# Hermes Console V1.4 Notes

## 本版本目标

Create Workflow Task 从 preview only 升级为可写入标准 task package。

## 新增能力

- 支持 Preview JSON
- 支持 Create Task Package
- 自动生成 workflow_task.json
- 自动生成 package_index.json
- 自动生成 pending execution_plan / skill_task
- 自动生成 provider_request / provider_payload
- 自动生成 adapter_result / result
- 自动生成 logs.txt
- Console 可读取新建 workflow
- GET /api/workflows 可列出 workspace/tasks 中的新 workflow
- GET /api/workflows/{workflow_id} 可读取新 workflow
- GET /api/workflows/{workflow_id}/package-index 可读取新 package_index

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

## 当前限制

- 暂未执行真实 workflow
- 暂未接真实 video provider
- 暂未真实生成 execution_plan
- 暂未真实生成 skill_task
- provider_payload 仍为 mock / dry-run preview
- result 状态为 created
- stage retry 尚未实现
- provider capabilities schema 尚未实现

## 后续建议

V1.5：
Provider capabilities schema，让 Console 根据 provider 能力动态显示参数。

V1.6：
接入第一个真实 video provider，但必须先 dry-run，再 real-run。
