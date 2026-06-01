from __future__ import annotations

import json
import secrets
from datetime import datetime
from pathlib import Path
from typing import Any

from hermes.context.task_context_store import TaskContextStore


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]


def _timestamp() -> str:
    return datetime.now().strftime("%Y%m%d_%H%M%S")


def _resolve_workspace_path(path: str | Path) -> Path:
    resolved = Path(path)
    if resolved.is_absolute():
        return resolved
    return WORKSPACE_ROOT / resolved


def build_task_from_feishu_text(text: str, metadata: dict[str, Any] | None = None) -> dict[str, Any]:
    user_request = str(text or "").strip()
    if not user_request:
        raise ValueError("飞书文本不能为空。")

    merged_metadata = {
        "created_from": "feishu_text",
        "source": "feishu",
        "priority": "normal",
        "forced_dry_run_by_v0_7": True,
    }
    if metadata:
        merged_metadata.update(metadata)
    merged_metadata["forced_dry_run_by_v0_7"] = True

    return {
        "version": "0.6",
        "task_id": "auto",
        "task_type": "auto",
        "user_request": user_request,
        "source_images": [],
        "reference_images": [],
        "assets": [],
        "output_dir": "auto",
        "run_mode": "dry_run",
        "notify_feishu": True,
        "metadata": merged_metadata,
    }


def save_feishu_task(task: dict[str, Any], inbox_dir: str | Path = "tasks/feishu_inbox") -> str:
    task = dict(task)
    task_id = str(task.get("task_id") or "").strip()
    if not task_id or task_id == "auto":
        task_id = f"hermes_{_timestamp()}_{secrets.token_hex(2)}"
        task["task_id"] = task_id
    output_dir = str(task.get("output_dir") or "").strip()
    if not output_dir or output_dir == "auto":
        output_dir = f"outputs/hermes_runs/{task_id}"
        task["output_dir"] = output_dir

    resolved_inbox = _resolve_workspace_path(inbox_dir)
    resolved_inbox.mkdir(parents=True, exist_ok=True)
    path = resolved_inbox / f"feishu_task_{_timestamp()}_{secrets.token_hex(2)}.json"
    path.write_text(json.dumps(task, ensure_ascii=False, indent=2), encoding="utf-8")
    resolved_output_dir = _resolve_workspace_path(output_dir)
    resolved_output_dir.mkdir(parents=True, exist_ok=True)
    (resolved_output_dir / "task.json").write_text(json.dumps(task, ensure_ascii=False, indent=2), encoding="utf-8")
    TaskContextStore().safe_ensure_context_for_legacy_task(
        task,
        source="feishu",
        task_path=path,
        task_dir=resolved_output_dir,
        output_dir=resolved_output_dir,
        dry_run=True,
    )
    return str(path)
