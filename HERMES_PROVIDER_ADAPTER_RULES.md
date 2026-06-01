# Hermes Provider Adapter Rules V1.0

## Provider Adapter 职责

每个 provider adapter 只负责：

1. validate_request
2. build_payload
3. submit
4. poll
5. normalize_result

## Workflow 不负责

Workflow 不负责：

- 具体 API 鉴权
- 具体 API payload 拼装
- 具体 API 轮询
- 具体 API 返回格式解析
- 具体平台错误码解析

这些都必须放在 provider adapter 内。

## Registry 职责

Provider Registry 只负责：

- 根据 provider name 找到 adapter
- 返回 provider capabilities
- 处理 unknown provider
- 不做业务执行逻辑

## Capabilities

后续每个 provider 应该逐步提供 capabilities，例如：

- supports_text_to_video
- supports_image_to_video
- supports_first_frame
- supports_last_frame
- supports_reference_video
- supports_seed
- supports_negative_prompt
- max_duration_sec
- supported_aspect_ratios
- supported_resolutions
- requires_upload
- supports_webhook
- supports_polling

Console 未来应根据 capabilities 显示或禁用参数。

## Reviewer Provider Rules

- reviewer provider is also a provider.
- reviewer providers must use adapter + registry.
- reviewer providers must return standard review result.
- reserved reviewer providers must not make real calls.
- API keys must not be written into code.
- review packages must be independent from workflow task packages.
- reviewer providers must not be automatically inserted into the workflow main path.
