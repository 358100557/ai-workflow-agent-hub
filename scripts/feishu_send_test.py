from __future__ import annotations

import sys
from pathlib import Path


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from integrations.feishu_bot.client import send_feishu_text


TEST_MESSAGE = "飞书 Bot 连通成功：本地 agent 已经可以向 AI任务 群发送消息。"


def main() -> int:
    try:
        send_feishu_text(TEST_MESSAGE)
    except Exception as exc:
        print(f"发送测试消息失败: {exc}")
        return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
