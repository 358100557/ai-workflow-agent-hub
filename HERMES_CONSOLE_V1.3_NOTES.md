# Hermes Console V1.3 Notes

## 新增能力
- Workflow 创建入口：Console 可生成 workflow_task JSON preview，当前默认使用 video_pipeline_basic + mock_video。
- Failed Workflow 错误面板：可读取 failed workflow 的 failed_stage、error type、error message 和 stage_result 路径。
- Stage 状态增强：stage 显示 index、name、status、input summary、output summary、duration_ms、retry_count，并可点击查看 stage detail。
- Video Provider Adapter 预留：新增通用 video provider base interface、mock provider 和 provider registry。

## 视频模型通用适配原则
未来接入真实视频模型时，每个 provider 独立一个 adapter：

- runninghub_video_provider.py
- gemini_video_provider.py
- kling_video_provider.py
- seedance_video_provider.py
- jimeng_video_provider.py
- libtv_video_provider.py

每个 provider 只负责：

1. 校验自己需要的参数。
2. 把 Hermes 标准 request 转成自己的 API payload。
3. 提交任务。
4. 查询任务状态。
5. 把原始返回结果 normalize 成 Hermes 标准 result。

Hermes workflow 主流程只认识标准 request / result，不认识具体平台 API 细节。

## 明确禁止事项
- 禁止 workflow 主流程直接调用具体视频 API。
- 禁止把 provider 特殊参数散落在 workflow 主流程。
- 禁止把 API key 写入代码。
- 禁止本次调用真实视频生成 API。

## 后续真实视频 Provider 接入方式
新增真实 provider 时：

1. 新增 provider adapter 文件。
2. 在 registry 注册。
3. 在配置中声明 provider / model。
4. Console 下拉中开启 provider。
5. 不改 workflow 主流程。
