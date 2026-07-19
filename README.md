# AI Workflow Agent

## 可控 AI 工作流中枢

面向多业务场景的 AI 工作流 Agent，将自然语言需求转化为可预览、可执行、可追踪、可复用的标准化任务链路。

[查看新版线上项目页](https://rowling-ai-portfolio-rowling-ai-portfolio-d3acf35111f.webapps.tcloudbase.com/?case=hermes)

## 项目定位

AI Workflow Agent 是一套可扩展的 Agent 工作流底座。它把自然语言需求转换为 Schema 驱动的任务协议，通过结构化 Preview、Manual Gate、Dry-run / Real-run、Provider Adapter、状态与产物管理，形成从任务提交到结果交付的受控闭环。

飞书生图是该底座完成的第一条真实验证链路，而不是项目的全部边界。工作流核心与具体入口、模型和业务场景保持解耦，可继续扩展到游戏美术、自媒体内容生产、视频剪辑等业务线。

仓库中保留的 `hermes` 文件名、历史路由和内部兼容标识不代表对外项目名称发生变化。

## 核心链路

```text
飞书入口 / Console 入口
        ↓
自然语言任务提交
        ↓
Schema 驱动任务协议
        ↓
结构化 Preview
        ↓
Manual Gate
        ↓
Dry-run / Real-run
        ↓
Provider Adapter → 真实模型与工具调用
        ↓
Task 状态 / Artifact / Execution Trace
        ↓
生成结果回传与同步
```

## 已实现能力

- 飞书真实任务入口
- Console 任务入口
- 自然语言任务提交
- 结构化 Preview
- Manual Gate
- Dry-run / Real-run
- Provider Adapter
- 真实模型与工具调用
- 生成结果回传与同步
- Task 状态管理
- Artifact 结果管理
- Execution Trace
- Schema 驱动任务协议
- 独立 Skill 封装
- 游戏美术标准化生产 DAG
- 真实游戏美术资产生成

## 已实现业务场景

### 一、AI 图像生成闭环

- 飞书与 Console 双入口
- Preview 与 Manual Gate
- 真实模型调用
- 结果回传与执行追踪

飞书真实任务进入后不会直接触发生成，而是先形成结构化任务和 Preview，经过人工确认后才进入受控 Real-run。生成结果以 Artifact 形式持久化，并同步到任务状态、执行记录和结果回传链路。

### 二、游戏美术标准化生产 DAG

- 将游戏美术需求拆分为标准化任务节点
- 使用 DAG 组织素材阶段和执行顺序
- 支持参数化输入与阶段化验收
- 工作流与具体模型、入口保持解耦

该链路把一次性 Prompt 调用升级为可复用的生产流程，使素材准备、生成、验收和后续处理可以按节点组织与追踪。

### 三、真实游戏美术资产生成

- 已通过 Agent 工作流生成真实游戏美术素材
- 覆盖场景、角色、道具或环境资产
- 产物经过阶段验收和实际使用验证
- 证明 Agent 能够产出真实业务资产，而不只是生成任务计划

公开仓库不包含私密凭据、客户数据或本地运行产物；真实业务验证结果通过安全化的任务、状态、Artifact 和 Trace 机制管理。

## 真实 Demo

### 飞书真实闭环 Demo

展示真实飞书任务入口如何完成自然语言任务接收、结构化 Preview、Manual Gate、受控 Real-run、真实结果持久化，以及文字与图片结果回传。相关闭环证据见 [`docs/phase_21_portfolio_evidence_pack.md`](docs/phase_21_portfolio_evidence_pack.md)。

### Console 真实闭环 Demo

展示 Console 中的自然语言任务、执行预览、Manual Gate、任务状态流转、真实生成结果、安全结果摘要与执行追踪。演示入口与说明见 [`hermes_console/`](hermes_console/) 和 [`docs/hermes_v2_1_demo_route.md`](docs/hermes_v2_1_demo_route.md)。

## 安全与执行边界

- 未通过 Manual Gate 的任务不能进入 Real-run。
- Preview 只生成结构化执行预览，不调用模型、Provider 或外部 API。
- 工作流主链路不硬编码具体模型或第三方平台，真实调用统一通过 Provider Adapter 接入。
- Dry-run 与 Real-run 保持独立；Real-run 需要显式开关或人工确认。
- Task 状态变化、结果 Artifact 和失败信息均保留可追踪记录。
- 对外仓库不提交 API Key、Token、真实用户数据、私密配置、运行日志或本地缓存。

## 项目结构

- `hermes/`：任务协议、工作流、安全控制、Provider Adapter 与结果处理
- `hermes_console/`：Console 任务入口、Preview、Manual Gate、状态与结果展示
- `integrations/`：飞书等外部入口与回传集成
- `scenario_protocols/`：面向不同业务场景的 Schema 驱动协议
- `schemas/`：标准化任务与结果结构
- `scripts/`、`tests/`：工作流验证、回归检查与安全检查
- `docs/`：架构约束、业务验证与 Demo 说明

## 当前推进

- 游戏资产接入可运行 Demo
- 微信小游戏实际链路
- Asset Store
- 生成结果自定义路径与命名

## 后续增强

- 短期与长期上下文记忆
- 轻量 RAG
- 自媒体内容生产 DAG
- 视频剪辑业务线
- 模型质量与成本管理
- 外部账号发布治理

## 线上项目页

https://rowling-ai-portfolio-rowling-ai-portfolio-d3acf35111f.webapps.tcloudbase.com/?case=hermes
