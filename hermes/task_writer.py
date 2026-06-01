from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from hermes.context.task_context_store import TaskContextStore
from hermes.task_schema import HermesTask, task_to_dict


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}


def _resolve_workspace_path(path: str | Path) -> Path:
    resolved = Path(path)
    if resolved.is_absolute():
        return resolved
    return WORKSPACE_ROOT / resolved


def _build_reference_manifest(reference_dir: str | None) -> dict[str, Any]:
    if not reference_dir:
        return {"reference_dir": None, "files": []}

    resolved_dir = _resolve_workspace_path(reference_dir)
    if not resolved_dir.is_dir():
        return {"reference_dir": None, "files": []}

    files = []
    for path in sorted(resolved_dir.iterdir()):
        if path.is_file() and path.suffix.lower() in IMAGE_EXTENSIONS:
            files.append(
                {
                    "filename": path.name,
                    "path": str(path),
                    "role": "reference",
                }
            )

    return {
        "reference_dir": reference_dir,
        "files": files,
    }


def write_task_package(task: HermesTask) -> dict[str, str]:
    task_dir = _resolve_workspace_path(task.task_dir)
    task_dir.mkdir(parents=True, exist_ok=True)

    task_json_path = task_dir / "task.json"
    final_prompt_path = task_dir / "final_prompt.txt"
    reference_manifest_path = task_dir / "reference_manifest.json"

    task_json_path.write_text(
        json.dumps(task_to_dict(task), ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    final_prompt_path.write_text(task.final_prompt, encoding="utf-8")
    reference_manifest_path.write_text(
        json.dumps(_build_reference_manifest(task.reference_dir), ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    TaskContextStore().safe_ensure_context_for_legacy_task(
        task_to_dict(task),
        source="cli",
        task_path=task_json_path,
        task_dir=task_dir,
        output_dir=task.output_dir,
        dry_run=True,
    )

    return {
        "task_json_path": str(task_json_path),
        "final_prompt_path": str(final_prompt_path),
        "reference_manifest_path": str(reference_manifest_path),
    }
