from __future__ import annotations

import sys
from pathlib import Path


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from hermes.task_parser import parse_request
from hermes.task_writer import write_task_package
from integrations.feishu_bot.client import send_task_update


def _read_raw_request(argv: list[str]) -> str:
    if argv:
        return " ".join(argv).strip()
    return input("请输入任务需求：").strip()


def main() -> int:
    raw_request = _read_raw_request(sys.argv[1:])
    if not raw_request:
        print("任务需求不能为空。")
        return 2

    task = parse_request(raw_request)
    paths = write_task_package(task)

    print(f"task_id: {task.task_id}")
    print(f"task_type: {task.task_type}")
    print(f"count: {task.count}")
    print(f"aspect_ratio: {task.aspect_ratio}")
    print(f"task_json_path: {paths['task_json_path']}")
    print(f"final_prompt_path: {paths['final_prompt_path']}")
    print(f"reference_manifest_path: {paths['reference_manifest_path']}")

    try:
        send_task_update(
            task_id=task.task_id,
            status="created",
            message="Hermes 已创建新任务。",
            extra={
                "task_type": task.task_type,
                "count": task.count,
                "aspect_ratio": task.aspect_ratio,
                "task_json_path": paths["task_json_path"],
                "reference_manifest_path": paths["reference_manifest_path"],
            },
        )
    except Exception as exc:
        print(f"warning: 飞书通知发送失败，不影响任务创建: {exc}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

