from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from hermes.workflow.workflow_runner import WorkflowRunner


LEGACY_SINGLE_TASK_TYPES = {
    "",
    "single_task",
    "auto",
    "image_generation",
    "image_edit",
    "image_expand",
    "image_variation",
    "batch_image_generation",
}


def _load_task(task_path: str | Path) -> dict[str, Any]:
    path = Path(task_path)
    if not path.is_file():
        raise FileNotFoundError(f"Task file not found: {path}")
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError(f"Task JSON must be an object: {path}")
    return payload


def run_existing_single_task(task_path: str | Path, notify_override: bool | None = None) -> dict[str, Any]:
    from hermes.cli import run_task_file

    return run_task_file(str(task_path), notify_override=notify_override)


def run_task(
    task_path: str | Path,
    notify_override: bool | None = None,
    force_real_run: bool = False,
) -> dict[str, Any]:
    task = _load_task(task_path)
    task_type = str(task.get("task_type") or "").strip() or "single_task"

    if task_type == "workflow_task":
        runner = WorkflowRunner()
        return runner.run(task_path)

    if task_type in LEGACY_SINGLE_TASK_TYPES:
        return run_existing_single_task(task_path, notify_override=notify_override)

    raise ValueError(f"Unsupported task_type: {task_type}")
