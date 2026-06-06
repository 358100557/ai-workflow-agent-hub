# Hermes Console: Controlled AI Image Generation Agent Demo

## Project Name

Hermes Console: 受控式 AI 图片生成 Agent Demo

## Project Background

广告图生成任务通常从一句自然语言需求开始，但真正进入生产流程时，需要把需求拆解成可理解、可预览、可确认、可追踪的执行链路。Hermes Console 的 Demo 目标，是展示一个从自然语言广告图需求进入结构化执行、人工确认、单张真实生成结果展示的最小闭环。

本案例使用中性样本：

> 原创新能源轿跑户外广告图生成

样本不使用真实品牌、真实车型、真实 Logo 或真实客户关系。

## My Role

- 设计 Agent 工作流主线：自然语言任务、执行预览、人工确认、单张生成、结果回写、复盘入口。
- 规划 Console 原型的信息层级和演示路径。
- 设计 Manual Gate 的安全边界，确保真实生成前保留人工确认节点。
- 设计 safe result 展示原则，避免敏感字段进入 UI。
- 完成 Demo 验证和录屏路径整理。

## Core Flow

```text
自然语言任务
  -> 执行预览
  -> Manual Gate
  -> 单张 real-run
  -> safe result 回写
  -> Console 展示
```

这条链路强调“可控生成”，而不是让前端直接连接外部生成服务。

## Technical Keywords

- Agent Workflow
- Manual Gate
- Apply Preview
- Provider Adapter
- Safe Result
- Console Demo
- Failure Review

## Project Value

- 降低重复沟通成本：自然语言需求被整理为可读任务结构和预览方案。
- 提升生成任务可控性：真实生成前保留人工确认节点。
- 降低误执行风险：当前 Demo 只展示单张输出，避免批量和视频路径。
- 提升复盘能力：成功结果和失败入口都能在 Console 中被追踪。
- 保持展示安全：Console 只展示 safe result 和安全摘要，不暴露底层执行细节。

## Safety Boundaries

- `output_count=1`，只展示单张真实生成结果。
- 必须 Manual Gate confirmed 后才进入真实生成准备状态。
- Console 不直接连接外部生成服务。
- 敏感凭据、底层运行日志、内部路径和原始请求细节不进入 UI。
- 不新增批量生成。
- 不新增视频生成。
- 不暗示真实客户合作。

## Demo Sample

演示任务：

> 生成一张高端原创新能源轿跑户外广告图，夕阳城市或自然景观场景，商业海报质感，9:16 竖版。

适合展示的场景：

- 广告图生成流程管理
- 电商主图或活动图生成流程管理
- 游戏素材或概念图生成流程管理
- 需要人工确认节点的 AI 内容生产工作流

## Portfolio Summary

Hermes Console 展示了一个受控式 AI 图片生成 Agent 的产品原型：它把自然语言任务转成可确认的执行链路，并用 Manual Gate、safe result 和 Failure Review 保留安全边界。这个 Demo 的重点不是展示模型能力本身，而是展示 AI 生成任务如何被流程化、可控化和可复盘化。
