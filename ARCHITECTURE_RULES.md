# Hermes Architecture Rules V1.0

## 核心原则

Hermes 当前处于骨架搭建期，后续会接入大量不同平台、模型和 API。
因此从现在开始，所有 Hermes / Agent / workflow / Skill / API 对接开发都必须遵守以下规则。

## 1. Workflow 主流程不能写死平台

禁止在 workflow 主流程中直接调用具体平台 API。

禁止示例：

- workflow 中直接调用 RunningHub API
- workflow 中直接调用 Gemini API
- workflow 中直接调用 Kling API
- workflow 中直接调用 Seedance API
- workflow 中直接调用即梦 API
- workflow 中直接调用 LibTV API

也禁止在 workflow 主流程中写大量平台判断：

```python
if provider == "runninghub":
    ...
elif provider == "gemini":
    ...
elif provider == "kling":
    ...
```

正确结构：

```text
Workflow
Standard Request
Provider Registry
Provider Adapter
Standard Result
```

## 2. 所有外部模型和平台必须走 Adapter + Registry

视频模型、图片模型、LLM、语音模型、发布平台、素材处理工具，都必须通过 adapter 接入。

每个 provider 独立 adapter。

例如视频模型：

- mock_video_provider.py
- runninghub_video_provider.py
- gemini_video_provider.py
- kling_video_provider.py
- seedance_video_provider.py
- jimeng_video_provider.py
- libtv_video_provider.py

workflow 主流程只认识标准 request / result，不认识具体平台 API 细节。

## 3. 必须有标准 Request / Result / Error

所有 provider 必须把平台差异 normalize 成 Hermes 标准结构。

至少包含：

- standard request
- standard result
- standard error
- artifact metadata
- raw_response 归档

禁止让不同 provider 返回完全不同的结构给 workflow 或 Console。

## 4. 真实 API 前必须先 mock / dry-run

新增任何 provider 时，必须先完成：

- mock provider 或 dry-run 模式
- payload preview
- fake submit
- fake poll
- fake success result
- fake failure result

确认 Hermes 结构正确后，才能接真实 API。

## 5. API key 不允许写入代码

禁止把任何 API key / secret / token 写入代码。

允许方式：

- .env
- config.local.json
- provider_config.local.json
- 环境变量

必须提供 example 配置文件，但不能包含真实密钥。

例如：

```text
provider_config.example.json 可以提交
provider_config.local.json 不提交
```

## 6. 失败必须可诊断

每个 workflow / task / stage 失败时，必须能看到：

- failed stage
- error type
- error message
- input summary
- output summary
- raw response
- adapter result
- logs
- retry count

不允许只返回一个模糊的 task failed。

## 7. 每个稳定节点必须可封存、可回滚

每个稳定版本必须有：

- 版本名
- 封存路径或 git tag
- 能力说明
- 验证命令
- 已知限制
- 下一步建议

## 8. 每次修改必须保留回归验证

至少保留：

- JS 语法检查
- API 基础检查
- mock provider 检查
- single_task 回归
- workflow inspector 回归
- failed demo 检查

## Cross-Review Rules

- Cross-review is forbidden to auto-trigger by default.
- Cross-review is optional and disabled unless explicitly enabled.
- Cross-review must not be part of every normal development task.
- Cross-review must not be automatically inserted into every workflow.
- Cross-review must not be automatically triggered by high risk, release sealing, real API integration, provider changes, or workflow core changes.
- High-risk signals may only remind the user to decide whether to enable Cross-Review.
- Cross-review can only be enabled by explicit user request or explicit API/CLI flag review_enabled=true.
- Low-risk UI copy, styling, small bug fixes, or documentation updates do not require Cross-Review.
- Reviewer providers must use reviewer adapter + registry.
- Claude / Gemini / DeepSeek / Kimi / Qwen must not be hardcoded in workflow core.
- Real reviewer APIs must not be called unless explicitly enabled in a future version.
