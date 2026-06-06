# Hermes Phase 12-5 Demo Script

## Demo Sample

默认演示任务：

> 生成一张高端原创新能源轿跑户外广告图，夕阳城市或自然景观场景，商业海报质感，9:16 竖版。

样本是中性原创广告任务，不使用真实品牌名、真实 LOGO，也不暗示真实客户合作关系。

## 60-90 秒录屏路径

1. 打开 Hermes Console，先展示左侧 Recent Tasks 中的 `单张 real-run`、`1 张`、`已确认` 标签。
2. 展示顶部任务标题和自然语言任务，说明输入是中性新能源车广告图需求。
3. 滚动到业务链路区域，按顺序讲解：自然语言任务、执行预览、Manual Gate、单张 real-run、安全结果回写、Console 展示。
4. 展示 Apply Preview 候选方案，说明真实执行前先确认方向。
5. 展示 Manual Gate 区域，说明该任务已确认，未确认任务不可进入 real-run。
6. 展示单张 real-run 状态流：waiting_manual_gate、confirmed、running、success、failed。
7. 展示生成结果区域：output_count=1、safe image output、safe result 摘要和安全适配摘要。
8. 最后展开或指向 Failure Review 入口，说明失败时只展示安全复盘摘要，不自动 retry / replan。

## 讲解词草稿

这段 Demo 展示 Hermes Console 从自然语言任务到单张真实生图结果展示的最小闭环。用户输入的是一个中性的新能源轿跑户外广告图需求，Hermes 先把需求整理成可读的任务结构和执行预览。真实执行不会绕过人工确认，Manual Gate 确认后才进入单张 real-run，而且 output_count 被固定为 1。

生成完成后，Console 不展示底层执行细节，只展示 normalized safe view model 中的安全结果：一张 safe image、结果摘要和安全适配摘要。Recent Tasks 里也保留了 real-run 成功态、1 张输出和已确认标识。失败路径保留 Failure Review 入口，但不会自动重试、不会自动 replan，也不会扩展到批量或视频。

## 建议截图点位

1. 首屏任务概览：标题、自然语言任务、Recent Tasks 的 real-run 成功标签。
2. 业务链路区：`自然语言任务 -> 执行预览 -> Manual Gate -> 单张 real-run -> 安全结果回写 -> Console 展示`。
3. Manual Gate 与状态流：confirmed、output_count=1、状态流完整可见。
4. 生成结果区：safe image output、safe result 摘要、安全适配摘要和 Failure Review 入口。

## 安全边界

- Console 不直连外部生成服务。
- 不新增批量 real-run。
- 不新增视频 real-run。
- 不绕过 Manual Gate。
- 不展示敏感字段、底层命令、运行日志或内部路径。
- 本阶段只做录屏路径与展示文案打磨，不修改真实执行链路。
