from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Any


def load_task(task_json_path: str) -> dict[str, Any]:
    path = Path(task_json_path)
    if not path.exists():
        raise FileNotFoundError(f"找不到 task.json: {path}")
    if not path.is_file():
        raise ValueError(f"task_json_path 不是文件: {path}")

    try:
        task = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise ValueError(f"task.json 解析失败: {path}: {exc}") from exc

    if not isinstance(task, dict):
        raise ValueError(f"task.json 顶层必须是 JSON object: {path}")

    return task


def save_task(task: dict[str, Any], task_json_path: str) -> None:
    path = Path(task_json_path)
    path.write_text(json.dumps(task, ensure_ascii=False, indent=2), encoding="utf-8")


def update_task_status(task: dict[str, Any], status: str, message: str = "") -> dict[str, Any]:
    task["status"] = status
    metadata = task.setdefault("metadata", {})
    if not isinstance(metadata, dict):
        metadata = {}
        task["metadata"] = metadata
    metadata["last_message"] = message
    metadata["updated_at"] = datetime.now().isoformat(timespec="seconds")
    return task

