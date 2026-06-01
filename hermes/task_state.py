from __future__ import annotations

import json
import secrets
from datetime import datetime
from pathlib import Path
from typing import Any


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_WORKSPACE = WORKSPACE_ROOT / "hermes_workspace"
STATUSES = {"created", "running", "success", "failed"}


def now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def generate_v09_task_id() -> str:
    return f"task_{datetime.now().strftime('%Y%m%d_%H%M%S')}_{secrets.token_hex(2)}"


def resolve_workspace_path(path: str | Path) -> Path:
    resolved = Path(path)
    if resolved.is_absolute():
        return resolved
    return WORKSPACE_ROOT / resolved


def ensure_workspace(workspace_dir: str | Path = DEFAULT_WORKSPACE) -> dict[str, Path]:
    root = resolve_workspace_path(workspace_dir)
    paths = {
        "root": root,
        "inbox": root / "inbox",
        "running": root / "running",
        "done": root / "done",
        "failed": root / "failed",
        "logs": root / "logs",
        "outputs": root / "outputs",
    }
    for path in paths.values():
        path.mkdir(parents=True, exist_ok=True)
    return paths


def load_task_json(path: str | Path) -> dict[str, Any]:
    task_path = resolve_workspace_path(path)
    if not task_path.is_file():
        raise FileNotFoundError(f"Task file not found: {task_path}")
    try:
        payload = json.loads(task_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise ValueError(f"Task JSON parse failed: {task_path}: {exc}") from exc
    if not isinstance(payload, dict):
        raise ValueError(f"Task JSON must be an object: {task_path}")
    return payload


def save_task_json(task: dict[str, Any], path: str | Path) -> None:
    task_path = resolve_workspace_path(path)
    task_path.parent.mkdir(parents=True, exist_ok=True)
    task_path.write_text(json.dumps(task, ensure_ascii=False, indent=2), encoding="utf-8")


def ensure_task_identity(task: dict[str, Any]) -> dict[str, Any]:
    task_id = str(task.get("task_id") or "").strip()
    if not task_id or task_id == "auto":
        task_id = generate_v09_task_id()
    task["task_id"] = task_id
    timestamp = now_iso()
    if not str(task.get("created_at") or "").strip():
        task["created_at"] = timestamp
    if not str(task.get("updated_at") or "").strip():
        task["updated_at"] = timestamp
    if not str(task.get("status") or "").strip():
        task["status"] = "created"
    return task


def update_task_status(task: dict[str, Any], status: str, error: str | None = None) -> dict[str, Any]:
    if status not in STATUSES:
        raise ValueError(f"Unsupported task status: {status}")
    task["status"] = status
    task["updated_at"] = now_iso()
    if error is not None:
        task["error"] = error
    elif status != "failed":
        task.pop("error", None)
    return task


def append_task_log(log_dir: str | Path, task_id: str, message: str) -> Path:
    resolved_log_dir = resolve_workspace_path(log_dir)
    resolved_log_dir.mkdir(parents=True, exist_ok=True)
    log_path = resolved_log_dir / f"{task_id}.log"
    with log_path.open("a", encoding="utf-8") as handle:
        handle.write(f"[{now_iso()}] {message}\n")
    return log_path


def make_v06_compatible_task(
    task: dict[str, Any],
    workspace_paths: dict[str, Path],
    force_real_run: bool = False,
) -> dict[str, Any]:
    task = ensure_task_identity(dict(task))
    task_id = str(task["task_id"])
    prompt = str(task.get("user_request") or task.get("prompt") or task.get("raw_request") or "").strip()
    task_type = str(task.get("task_type") or task.get("type") or "auto").strip() or "auto"
    real_run = bool(task.get("real_run")) or bool(force_real_run)
    output_dir = str(task.get("output_dir") or "").strip()
    if not output_dir or output_dir == "auto":
        output_dir = str(workspace_paths["outputs"] / task_id)

    metadata = task.get("metadata") if isinstance(task.get("metadata"), dict) else {}
    metadata = {
        **metadata,
        "created_from": metadata.get("created_from", "hermes_v0.9_workspace"),
        "v09_workspace": str(workspace_paths["root"]),
    }

    task.update(
        {
            "version": str(task.get("version") or "0.6"),
            "task_type": task_type,
            "type": str(task.get("type") or task_type),
            "user_request": prompt,
            "prompt": prompt,
            "source_images": task.get("source_images") if isinstance(task.get("source_images"), list) else [],
            "reference_images": task.get("reference_images") if isinstance(task.get("reference_images"), list) else [],
            "assets": task.get("assets") if isinstance(task.get("assets"), list) else [],
            "output_dir": output_dir,
            "run_mode": "real_run" if real_run else "dry_run",
            "real_run": real_run,
            "notify_feishu": bool(task.get("notify_feishu", False)),
            "metadata": metadata,
        }
    )
    return task
