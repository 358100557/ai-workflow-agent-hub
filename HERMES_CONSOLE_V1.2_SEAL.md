# Hermes Console V1.2 Stable Seal

## 封存版本名
hermes_console_v1.2_workflow_inspector_stable

## 当前能力
- Console 页面可打开
- Hermes Core API 可连接
- Workflow Stages 区域可显示
- workflow_demo_video_001 API 返回 8 个 stages
- package_index 可读取
- task detail 可读取
- result.json 可读取
- adapter_result.json 可读取
- logs 接口可读取
- Create Task 中文 prompt 通过
- single_task 回归通过 hermes_watch.py --once
- execution_plan.json / skill_task.json / result.json / adapter_result.json 生成通过

## 已验证命令

后端：
```powershell
cd E:\AI_AGENT_WORKSPACE
python -m hermes.hermes_api
```

前端：
```powershell
cd E:\AI_AGENT_WORKSPACE\hermes_console
python -m http.server 8799
```

single_task 回归：
```powershell
cd E:\AI_AGENT_WORKSPACE
python hermes_watch.py --once
```

workflow inspector 验证：
```powershell
cd E:\AI_AGENT_WORKSPACE
python -m hermes.cli run-task examples\workflows\video_pipeline_basic.workflow_task.json
```

访问：
```text
http://127.0.0.1:8799
```

## 当前注意事项
- 当前环境无 Playwright / 浏览器自动化工具，因此未做真实浏览器点击自动化
- 已使用 HTTP + JS 语法 + API 集成验证替代
- 8788 端口可能被旧后端进程占用，如无法停止，可用 8799 启动前端并通过 ?api=http://127.0.0.1:8789 指向后端 API
- workflow 创建器仍未实现，目前只保留禁用按钮
- DAG / stage retry 尚未实现
- 暂未接入真实 LLM / Gemini 拉片分析
- 暂未接入真实视频生成

## 下一版本建议
Hermes Console V1.3：
- workflow 创建入口
- failed workflow 错误面板
- stage 状态更清晰展示
- 失败 stage 可直接查看 result / adapter_result / logs
- Create Task 可绑定 workflow 模板
