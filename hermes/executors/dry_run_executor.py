from __future__ import annotations

import json
from pathlib import Path
from typing import Any


WORKSPACE_ROOT = Path(__file__).resolve().parents[2]


def _resolve_workspace_path(path: str | Path) -> Path:
    resolved = Path(path)
    if resolved.is_absolute():
        return resolved
    return WORKSPACE_ROOT / resolved


def run(
    task: dict[str, Any],
    real_run: bool = False,
    provider: str = "apimart",
) -> dict[str, Any]:
    task_id = str(task.get("task_id") or "").strip()
    task_type = str(task.get("task_type") or "image_generation").strip()
    count = int(task.get("count") or 1)
    aspect_ratio = str(task.get("aspect_ratio") or "4:5").strip()
    output_dir = str(task.get("output_dir") or f"output/hermes/{task_id}").strip()

    if not task_id:
        raise ValueError("task.task_id 不能为空。")

    resolved_output_dir = _resolve_workspace_path(output_dir)
    resolved_output_dir.mkdir(parents=True, exist_ok=True)

    result = {
        "task_id": task_id,
        "status": "success",
        "executor": "dry_run_executor",
        "real_run": bool(real_run),
        "provider": provider,
        "message": "Dry run completed. No real image generation was performed.",
        "outputs": [],
        "summary": {
            "task_type": task_type,
            "count": count,
            "aspect_ratio": aspect_ratio,
            "output_dir": output_dir,
        },
    }

    result_path = resolved_output_dir / "result.json"
    result_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    result["result_path"] = str(result_path)
    return result
