from __future__ import annotations

import json
import shutil
from pathlib import Path
from typing import Any

from hermes.cli import run_task_file
from hermes.feishu_task_builder import build_task_from_feishu_text, save_feishu_task
from hermes.notify.feishu_reply import format_feishu_failed_message, format_feishu_success_message


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
DONE_DIR = WORKSPACE_ROOT / "tasks" / "feishu_done"
FAILED_DIR = WORKSPACE_ROOT / "tasks" / "feishu_failed"


def _copy_to(directory: Path, source_path: str) -> str:
    directory.mkdir(parents=True, exist_ok=True)
    destination = directory / Path(source_path).name
    shutil.copy2(source_path, destination)
    return str(destination)


def _write_failed_record(error: Exception, task_file: str | None = None, stage: str = "unknown") -> str:
    FAILED_DIR.mkdir(parents=True, exist_ok=True)
    path = FAILED_DIR / f"feishu_failed_{Path(task_file).stem if task_file else 'no_task'}.json"
    payload = {"stage": stage, "error": str(error), "task_file": task_file or ""}
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return str(path)


def handle_feishu_text_message(text: str, event_meta: dict[str, Any] | None = None) -> dict[str, Any]:
    task_file = ""
    stage = "build_task"
    try:
        task = build_task_from_feishu_text(text, metadata=event_meta)
        stage = "save_task"
        task_file = save_feishu_task(task)
        stage = "run_task"
        result = run_task_file(task_file, notify_override=False)
        _copy_to(DONE_DIR, task_file)
        reply = format_feishu_success_message(
            task_id=str(result["task_id"]),
            output_dir=str(result["output_dir"]),
            task_file=task_file,
        )
        return {"ok": True, "task_file": task_file, "result": result, "reply": reply}
    except Exception as exc:
        if task_file:
            _copy_to(FAILED_DIR, task_file)
        _write_failed_record(exc, task_file=task_file or None, stage=stage)
        reply = format_feishu_failed_message(stage=stage, error=str(exc), task_file=task_file or None)
        return {"ok": False, "task_file": task_file, "stage": stage, "error": str(exc), "reply": reply}

