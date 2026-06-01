from __future__ import annotations

import json
import secrets
from datetime import datetime
from pathlib import Path
from typing import Any


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
PROTOCOL_VERSION = "0.6"
RUN_MODES = {"dry_run", "real_run"}


def _now_compact() -> str:
    return datetime.now().strftime("%Y%m%d_%H%M%S")


def _now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def _resolve_workspace_path(path: str | Path) -> Path:
    resolved = Path(path)
    if resolved.is_absolute():
        return resolved
    return WORKSPACE_ROOT / resolved


def generate_task_id() -> str:
    return f"hermes_{_now_compact()}_{secrets.token_hex(2)}"


def load_task(path: str | Path) -> dict[str, Any]:
    task_path = Path(path)
    if not task_path.is_file():
        raise FileNotFoundError(f"找不到 task.json: {task_path}")
    try:
        payload = json.loads(task_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise ValueError(f"task.json 解析失败: {task_path}: {exc}") from exc
    if not isinstance(payload, dict):
        raise ValueError(f"task.json 顶层必须是 JSON object: {task_path}")
    return payload


def normalize_task(raw_task: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(raw_task, dict):
        raise ValueError("raw_task 必须是 dict。")

    task = dict(raw_task)
    task["version"] = str(task.get("version") or PROTOCOL_VERSION)

    task_id = str(task.get("task_id") or "").strip()
    if not task_id or task_id == "auto":
        task_id = generate_task_id()
    task["task_id"] = task_id

    task["task_type"] = str(task.get("task_type") or "auto").strip() or "auto"
    if "user_request" in task:
        task["user_request"] = str(task.get("user_request") or "")
    elif "raw_request" in task:
        task["user_request"] = str(task.get("raw_request") or "")
    else:
        task["user_request"] = ""

    for key in ("source_images", "reference_images", "assets"):
        if key not in task:
            task[key] = []

    output_dir = str(task.get("output_dir") or "").strip()
    if not output_dir or output_dir == "auto":
        output_dir = f"outputs/hermes_runs/{task_id}"
    task["output_dir"] = output_dir

    task["run_mode"] = str(task.get("run_mode") or "dry_run").strip() or "dry_run"

    if "notify_feishu" not in task:
        task["notify_feishu"] = True

    if "metadata" not in task:
        task["metadata"] = {}

    if isinstance(task["metadata"], dict):
        metadata = dict(task["metadata"])
        metadata.setdefault("normalized_at", _now_iso())
        task["metadata"] = metadata
    return task


def _path_warnings(paths: list[Any], field_name: str) -> list[str]:
    warnings: list[str] = []
    for index, item in enumerate(paths):
        path_value = item.get("path") if isinstance(item, dict) else item
        path_text = str(path_value or "").strip()
        if not path_text:
            continue
        if not _resolve_workspace_path(path_text).exists():
            warnings.append(f"{field_name}[{index}] 路径不存在: {path_text}")
    return warnings


def validate_task(task: dict[str, Any]) -> dict[str, Any]:
    errors: list[str] = []
    warnings: list[str] = []

    if str(task.get("version") or "").strip() != PROTOCOL_VERSION:
        warnings.append(f"version 不是 {PROTOCOL_VERSION}，将按兼容模式处理。")

    if not str(task.get("user_request") or "").strip():
        errors.append("user_request 不能为空。")

    run_mode = str(task.get("run_mode") or "").strip()
    if run_mode not in RUN_MODES:
        errors.append("run_mode 只能是 dry_run 或 real_run。")

    for key in ("source_images", "reference_images", "assets"):
        if not isinstance(task.get(key), list):
            errors.append(f"{key} 必须是数组。")
        else:
            warnings.extend(_path_warnings(task[key], key))

    if not isinstance(task.get("metadata"), dict):
        errors.append("metadata 必须是 object。")

    notify_feishu = task.get("notify_feishu")
    if not isinstance(notify_feishu, bool):
        task["notify_feishu"] = bool(notify_feishu)
        warnings.append("notify_feishu 不是 bool，已自动转换。")

    task_type = str(task.get("task_type") or "auto").strip()
    if task_type == "auto":
        warnings.append("task_type 是 auto，将由 Hermes 执行入口按当前能力路由。")
    if task_type in {"image_edit", "image_expand"} and not task.get("source_images"):
        warnings.append(f"{task_type} 类型可能缺少 source_images。")
    if run_mode == "real_run" and not task.get("reference_images"):
        warnings.append("real_run 模式下 reference_images 为空，请确认这是预期行为。")

    output_dir = str(task.get("output_dir") or "").strip()
    if output_dir and _resolve_workspace_path(output_dir).exists():
        warnings.append(f"output_dir 已存在: {output_dir}")

    return {"ok": not errors, "errors": errors, "warnings": warnings}


def save_normalized_task(task: dict[str, Any], output_dir: str | Path) -> str:
    resolved_output_dir = _resolve_workspace_path(output_dir)
    resolved_output_dir.mkdir(parents=True, exist_ok=True)
    path = resolved_output_dir / "task.normalized.json"
    path.write_text(json.dumps(task, ensure_ascii=False, indent=2), encoding="utf-8")
    return str(path)
