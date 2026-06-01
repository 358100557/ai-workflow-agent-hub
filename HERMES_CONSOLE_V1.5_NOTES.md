# Hermes Console V1.5 Notes

## 本版本目标

Provider Capabilities Schema，让 Hermes 能知道每个 video provider 的能力、限制、可用状态和参数约束。

## 新增能力

- video provider capabilities schema
- mock_video 完整 capabilities
- reserved provider 占位
- GET /api/providers/video 返回 capabilities
- POST /api/providers/video/preview 基于 capabilities 校验
- POST /api/workflows/create 基于 capabilities 校验
- Console 显示 provider capabilities
- reserved provider 禁止创建 task package
- task package 写入 capabilities_snapshot

## 标准 Video Provider Capabilities

当前 schema 位于：

- hermes/adapters/video/base.py
- hermes/adapters/video/mock_video_provider.py
- hermes/adapters/video/provider_registry.py

核心字段：

- provider
- display_name
- provider_type
- status
- models
- supported_task_modes
- supported_aspect_ratios
- supported_resolutions
- duration
- fps
- features
- limits
- reserved

## 当前限制

- 暂未接真实视频 provider
- 暂未调用真实外部 API
- 暂未接真实 Claude / Gemini / DeepSeek reviewer
- 交叉验证默认不启动
- capabilities 当前主要服务 video provider
- image / llm / reviewer capabilities 后续再扩展

## 后续建议

V1.6 可选方向：

1. 接第一个真实 video provider adapter，但必须先 dry-run，再 real-run
2. 或扩展 Reviewer Provider Skeleton，但默认不启动交叉验证
3. 或扩展 image provider capabilities

建议优先：

先接一个真实 video provider 的 dry-run adapter，验证 capabilities + task package + adapter_result 全链路。
