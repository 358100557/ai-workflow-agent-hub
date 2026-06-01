from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Any


def now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def write_stage_result(
    workflow_dir: Path,
    stage_id: str,
    stage_type: str,
    status: str,
    started_at: str,
    finished_at: str,
    inputs: dict[str, Any] | None = None,
    outputs: dict[str, Any] | None = None,
    error: dict[str, Any] | None = None,
) -> dict[str, Any]:
    result = {
        "stage_id": stage_id,
        "stage_type": stage_type,
        "status": status,
        "started_at": started_at,
        "finished_at": finished_at,
        "inputs": inputs or {},
        "outputs": outputs or {},
        "error": error,
    }
    path = workflow_dir / "stages" / stage_id / "stage_result.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    return result
