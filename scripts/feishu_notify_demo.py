from __future__ import annotations

import sys
from pathlib import Path


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from integrations.feishu_bot.client import send_task_update


def main() -> int:
    try:
        send_task_update(
            task_id="demo_001",
            status="success",
            message="飞书通知模块已接入，可供本地 agent 调用。",
            extra={
                "source": "scripts/feishu_notify_demo.py",
                "next_step": "Dashboard / 本地 agent 可直接复用",
            },
        )
    except Exception as exc:
        print(f"发送 demo 通知失败: {exc}")
        return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
