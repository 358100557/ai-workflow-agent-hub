# 飞书 Bot 设置

这个文档记录当前飞书 Bot 发送消息链路的稳定状态，以及项目内通用通知模块的使用方式。

## 当前已经完成

- 飞书 Bot 加入 `AI任务` 群
- `config.json` 已配置 `app_id` / `app_secret` / `chat_id`
- `scripts/feishu_list_chats.py` 可获取 `chat_id`
- `scripts/feishu_send_test.py` 可发送测试消息
- `integrations/feishu_bot/client.py` 已封装通用发送能力

## 使用方法

直接发送文本：

```python
from integrations.feishu_bot.client import send_feishu_text

send_feishu_text("hello")
```

发送统一任务通知：

```python
from integrations.feishu_bot.client import send_task_update

send_task_update(
    task_id="demo_001",
    status="success",
    message="xxx",
    extra={"k": "v"},
)
```

也可以运行 demo 脚本手动验证：

```powershell
python scripts\feishu_send_test.py
python scripts\feishu_notify_demo.py
```

## 常见问题

- 缺少 `im:chat:read` / `im:chat:readonly` 会导致获取群信息失败
- 发送接口必须带 `receive_id_type=chat_id`
- `chat_id` 以 `oc_` 开头
- 配置文件必须位于根目录 `config.json`

## 当前稳定状态说明

此时飞书 Bot 的基础发送链路已经打通，可以稳定用于：

- 获取群列表
- 确认目标群 `chat_id`
- 向目标群发送测试文本消息
- 通过 `integrations.feishu_bot.client` 给 Dashboard、本地 agent、批量生图/视频任务复用通知能力

