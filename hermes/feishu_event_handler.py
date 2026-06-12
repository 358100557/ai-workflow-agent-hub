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
UNSUPPORTED_REPLY = "当前 Hermes V0.8 只支持文本消息，暂不支持图片或附件。"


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


def _message_payload(event: dict[str, Any]) -> dict[str, Any]:
    if isinstance(event.get("event"), dict) and isinstance(event["event"].get("message"), dict):
        return event["event"]["message"]
    if isinstance(event.get("message"), dict):
        return event["message"]
    return event


def _sender_payload(event: dict[str, Any]) -> dict[str, Any]:
    if isinstance(event.get("event"), dict) and isinstance(event["event"].get("sender"), dict):
        return event["event"]["sender"]
    return event.get("sender", {}) if isinstance(event.get("sender"), dict) else {}


def _parse_text_content(content: Any) -> str:
    if isinstance(content, dict):
        return str(content.get("text") or "").strip()
    content_text = str(content or "").strip()
    if not content_text:
        return ""
    try:
        payload = json.loads(content_text)
    except json.JSONDecodeError:
        return content_text
    if isinstance(payload, dict):
        return str(payload.get("text") or "").strip()
    return content_text


def extract_text_from_feishu_event(event: dict[str, Any]) -> str | None:
    message = _message_payload(event)
    message_type = str(message.get("message_type") or message.get("msg_type") or "").strip()
    if message_type and message_type != "text":
        return None
    if "content" in message:
        return _parse_text_content(message.get("content")) or None
    for key in ("text", "text_without_at_bot", "content_text"):
        if str(message.get(key) or "").strip():
            return str(message[key]).strip()
    return None


def extract_event_meta(event: dict[str, Any]) -> dict[str, Any]:
    message = _message_payload(event)
    sender = _sender_payload(event)
    sender_id = sender.get("sender_id", {}) if isinstance(sender.get("sender_id"), dict) else {}
    return {
        "created_from": "feishu_bot_event",
        "source": "feishu",
        "priority": "normal",
        "forced_dry_run_by_v0_8": True,
        "chat_id": str(message.get("chat_id") or "").strip(),
        "open_id": str(sender_id.get("open_id") or sender.get("open_id") or "").strip(),
        "message_id": str(message.get("message_id") or "").strip(),
    }


def handle_feishu_text_message(text: str, event_meta: dict[str, Any] | None = None) -> dict[str, Any]:
    task_file = ""
    stage = "build_task"
    try:
        metadata = {
            "created_from": "feishu_bot_event",
            "source": "feishu",
            "priority": "normal",
            "forced_dry_run_by_v0_8": True,
        }
        if event_meta:
            metadata.update(event_meta)
        metadata["created_from"] = "feishu_bot_event"
        metadata["forced_dry_run_by_v0_8"] = True
        task = build_task_from_feishu_text(text, metadata=metadata)
        task["run_mode"] = "dry_run"
        task["metadata"]["forced_dry_run_by_v0_8"] = True

        stage = "save_task"
        task_file = save_feishu_task(task)
        saved_task = json.loads(Path(task_file).read_text(encoding="utf-8"))
        _copy_to(WAITING_DIR, task_file)
        reply_text = format_feishu_waiting_approval_message(saved_task)
        return {
            "ok": True,
            "task_id": str(saved_task["task_id"]),
            "task_file": task_file,
            "status": "waiting_approval",
            "requires_approval": True,
            "real_run_allowed": False,
            "reply_text": reply_text,
            "event_meta": event_meta or {},
        }
    except Exception as exc:
        if task_file:
            _copy_to(FAILED_DIR, task_file)
        _write_failed_record(exc, task_file=task_file or None, stage=stage)
        reply_text = format_feishu_failed_summary_message("unknown_task", "validation_failed")
        return {
            "ok": False,
            "stage": stage,
            "error": "task_creation_failed",
            "task_file": task_file,
            "reply_text": reply_text,
            "event_meta": event_meta or {},
        }


def handle_feishu_event(event: dict[str, Any]) -> dict[str, Any]:
    text = extract_text_from_feishu_event(event)
    meta = extract_event_meta(event)
    if not text:
        return {
            "ok": False,
            "unsupported": True,
            "reply_text": UNSUPPORTED_REPLY,
            "event_meta": meta,
        }
    return handle_feishu_text_message(text, event_meta=meta)
