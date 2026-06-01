from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from hermes.workflow.stage_result import now_iso


def create_workflow_state(workflow_id: str, workflow_type: str, stages: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "workflow_id": workflow_id,
        "workflow_type": workflow_type,
        "status": "created",
        "current_stage": None,
        "stages": {str(stage["stage_id"]): "pending" for stage in stages},
        "updated_at": now_iso(),
    }


def save_workflow_state(workflow_dir: Path, state: dict[str, Any]) -> str:
    state["updated_at"] = now_iso()
    path = workflow_dir / "workflow_state.json"
    path.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    return str(path)
