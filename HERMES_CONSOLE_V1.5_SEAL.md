# Hermes Console V1.5 Stable Seal

## 封存版本名

hermes_console_v1.5_provider_capabilities_schema_stable

## 封存路径

E:\AI_AGENT_WORKSPACE\_archive\hermes_console_v1.5_provider_capabilities_schema_stable

## 当前版本定位

Hermes Console V1.5 是 Provider Capabilities Schema 稳定版本。

本版本让 Hermes 不只是知道有哪些 video provider，还能知道每个 provider 的能力、限制、可用状态和参数约束。

V1.5 为后续接入真实视频 provider 打基础，但本版本不接真实 API，不调用真实视频生成，不写入 API key。

## V1.5 新增能力

### 1. Video Provider Capabilities Schema

已建立 video provider capabilities schema。

记录内容包括：

- provider
- display_name
- provider_type
- status
- reserved
- description
- models
- supported_task_modes
- supported_aspect_ratios
- supported_resolutions
- duration
- fps
- features
- limits

### 2. mock_video 完整 capabilities

mock_video 当前为 available。

支持能力包括：

- 9:16
- 16:9
- 1:1
- 4:5
- 最大时长 10s
- first_frame
- reference_video
- seed
- prompt
- negative_prompt
- polling

### 3. reserved provider 占位

以下 provider 当前为 reserved：

- runninghub_video
- gemini_video
- kling_video
- seedance_video
- jimeng_video
- libtv_video

reserved provider 当前不可 preview，不可 create task package。

### 4. GET /api/providers/video 返回 capabilities

GET /api/providers/video 已返回完整 provider capabilities。

包含：

- default_provider
- provider_type
- providers
- mock_video capabilities
- reserved providers capabilities

### 5. capabilities 校验

以下接口已基于 capabilities 做校验：

- POST /api/providers/video/preview
- POST /api/workflows/create

已验证：

- mock_video 合法请求 preview 成功
- mock_video 合法请求 create 成功
- duration 超限返回 400
- reserved provider 返回 400
- reserved provider create 被拒绝

### 6. task package 写入 capabilities_snapshot

新创建 task package 的 provider_request.json 中已写入 capabilities_snapshot。

目的：
即使未来 provider capabilities 改变，旧 task package 仍保留创建当时的能力快照。

### 7. Console Provider Capabilities 展示

Console 已显示 Provider Capabilities 区域。

已验证：

- mock_video capabilities 可显示
- reserved provider 显示 reserved / coming soon
- reserved provider 禁用 Create Task Package
- V1.4 Create Task Package 保留
- V1.3 Failed Workflow Panel 保留
- Cross-Review 区域保留但默认 disabled

## 新增文件

- scripts/test_provider_capabilities.py
- HERMES_CONSOLE_V1.5_NOTES.md

## 修改文件

- hermes/hermes_api.py
- hermes/adapters/video/base.py
- hermes/adapters/video/mock_video_provider.py
- hermes/adapters/video/provider_registry.py
- hermes_console/app.js
- hermes_console/index.html
- hermes_console/style.css

## 新增或增强 API

### GET /api/providers/video

增强为返回完整 capabilities。

### POST /api/providers/video/preview

增强为基于 capabilities 校验。

### POST /api/workflows/create

增强为基于 capabilities 校验，并在创建 task package 时写入 capabilities_snapshot。

## 验证结果

- `python -m py_compile hermes\hermes_api.py hermes\adapters\video\base.py hermes\adapters\video\mock_video_provider.py hermes\adapters\video\provider_registry.py scripts\test_create_workflow_package.py scripts\test_provider_capabilities.py`: PASS
- `node --check hermes_console\app.js`: PASS
- `python scripts\check_architecture_rules.py`: PASS
- `python scripts\test_provider_capabilities.py`: PASS
- `python scripts\test_create_workflow_package.py`: PASS
- `python scripts\test_cross_review_skeleton.py`: PASS
- `GET /api/providers/video`: PASS, 7 providers returned
- `POST /api/providers/video/preview` mock_video 合法请求: PASS
- `POST /api/providers/video/preview` duration 超限: PASS, 400
- `POST /api/providers/video/preview` reserved provider: PASS, 400
- `POST /api/workflows/create` preview_only=true mock_video 合法请求: PASS
- `POST /api/workflows/create` preview_only=false mock_video 合法请求: PASS
- `POST /api/workflows/create` reserved provider 被拒绝: PASS, 400
- `GET /api/workflows`: PASS
- `GET /api/workflows/{new_workflow_id}`: PASS
- `GET /api/workflows/{new_workflow_id}/package-index`: PASS
- `GET /api/workflows/workflow_demo_failed_001/failures`: PASS
- `python -m hermes.cli run-task examples\workflows\video_pipeline_basic.workflow_task.json`: PASS
- `python hermes_watch.py --once`: PASS
- 后端 `/health` HTTP 检查: PASS, `{"ok":true,"service":"hermes_api","version":"1.5.0"}`
- 前端 `http://127.0.0.1:8799` HTTP 检查: PASS, page contains `Provider Capabilities`

## 架构规则检查结果

实际输出：

```text
[PASS] No provider-specific API calls found in workflow core.
[PASS] No API key risk keywords found in scanned workflow/core/API files.
```

## 安全检查

- 未新增真实外部 API 调用
- 未写入任何 API key / secret / token
- workflow 主流程未写死具体 provider
- reserved provider 不可真实调用
- provider capabilities 中不包含 API key
- capabilities_snapshot 中不包含 API key

## Cross-Review 兼容性

- Cross-Review 默认 disabled
- Cross-Review 默认禁止自动触发
- V1.5 provider capabilities 测试未自动触发 Cross-Review
- POST /api/workflows/create 未触发 Cross-Review
- run-task 未触发 Cross-Review
- hermes_watch.py --once 未触发 Cross-Review
- workspace/reviews 未因 V1.5 自动新增 review package

说明：`scripts/test_cross_review_skeleton.py` 会按测试目的显式创建 mock review package；这不是 V1.5 provider capabilities 自动触发。

## V1.4 兼容性

- 未破坏 V1.4 task package 创建链路
- Preview JSON 可用
- Create Task Package 可用
- package_index 可读取
- provider_request.json 可读取
- result.json 可读取

## V1.3 兼容性

- 未破坏 V1.3 Failed Workflow Panel
- 未破坏 workflow inspector
- 未破坏 provider adapter / registry 基础结构

## 当前限制

- 暂未接真实视频 provider
- 暂未调用真实外部 API
- 暂未接真实 Gemini / RunningHub / Kling / Seedance / Jimeng / LibTV
- 暂未真实生成视频
- capabilities 当前主要服务 video provider
- image / llm / reviewer capabilities 后续再扩展
- Cross-Review 存在但默认禁止自动触发，本版本不启用 Cross-Review

## 禁止事项

后续开发必须继续遵守：

- 禁止 workflow 主流程直接调用具体平台 API
- 禁止把 provider 特殊参数散落在 workflow 主流程
- 禁止把 API key / secret / token 写入代码
- 禁止跳过 mock / dry-run 直接接真实 API
- 禁止 reserved provider 真实调用
- 禁止没有 capabilities 校验就创建真实 provider task package
- 禁止 Cross-Review 自动触发
- 禁止破坏标准 task package 结构

## 下一步建议

Hermes V1.6 建议方向：

第一个真实 Video Provider dry-run adapter。

候选：

- runninghub_video
- gemini_video
- kling_video
- seedance_video
- jimeng_video
- libtv_video

建议优先级：
选择当前最容易验证、最贴近现有工作流、文档最清晰的一个 provider。

V1.6 只做：

- provider adapter 文件
- provider config example
- dry-run payload preview
- 不真实提交
- 不扣费
- 不调用真实生成
- adapter_result 标准化
- raw_response 占位
- task package 写入完整
- capabilities 校验继续生效

真实 real-run 放到后续版本。
