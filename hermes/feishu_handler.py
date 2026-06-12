from __future__ import annotations

import json
import shutil
from pathlib import Path
from typing import Any

from hermes.feishu_task_builder import build_task_from_feishu_text, save_feishu_task
from hermes.notify.feishu_reply import format_feishu_failed_summary_message, format_feishu_waiting_approval_message


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
WAITING_DIR = WORKSPACE_ROOT / "tasks" / "feishu_waiting_approval"
FAILED_DIR = WORKSPACE_ROOT / "tasks" / "feishu_failed"


def _copy_to(directory: Path, source_path: str) -> str:
    directory.mkdir(parents=True, exist_ok=True)
    destination = directory / Path(source_path).name
    shutil.copy2(source_path, destination)
    return str(destination)


def _safe_error_summary(error: Exception) -> str:
    return f"{error.__class__.__name__}: redacted"


def _write_failed_record(error: Exception, task_file: str | None = None, stage: str = "unknown") -> str:
    FAILED_DIR.mkdir(parents=True, exist_ok=True)
    path = FAILED_DIR / f"feishu_failed_{Path(task_file).stem if task_file else 'no_task'}.json"
    payload = {"stage": stage, "error": _safe_error_summary(error), "task_file": task_file or ""}
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return str(path)


def handle_feishu_text_message(text: str, event_meta: dict[str, Any] | None = None) -> dict[str, Any]:
    task_file = ""
    stage = "build_task"
    try:
        task = build_task_from_feishu_text(text, metadata=event_meta)
        stage = "save_task"
        task_file = save_feishu_task(task)
        saved_task = json.loads(Path(task_file).read_text(encoding="utf-8"))
        _copy_to(WAITING_DIR, task_file)
        reply = format_feishu_waiting_approval_message(saved_task)
        return {
            "ok": True,
            "task_id": str(saved_task["task_id"]),
            "task_file": task_file,
            "status": "waiting_approval",
            "requires_approval": True,
            "real_run_allowed": False,
            "reply": reply,
        }
    except Exception as exc:
        if task_file:
            _copy_to(FAILED_DIR, task_file)
        _write_failed_record(exc, task_file=task_file or None, stage=stage)
        reply = format_feishu_failed_summary_message("unknown_task", "validation_failed")
        return {"ok": False, "task_file": task_file, "stage": stage, "error": "task_creation_failed", "reply": reply}
