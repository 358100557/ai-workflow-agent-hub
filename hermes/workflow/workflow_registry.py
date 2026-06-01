from __future__ import annotations

from pathlib import Path
from typing import Any


PROJECT_ROOT = Path(__file__).resolve().parents[2]

WORKFLOW_REGISTRY: dict[str, dict[str, Any]] = {
    "video_pipeline_basic": {
        "template": "hermes/templates/workflows/video_pipeline_basic.json",
        "description": "Reference-video-driven product video workflow dry-run",
        "enabled": True,
    },
    "social_media_daily": {
        "template": "hermes/templates/workflows/social_media_daily.placeholder.json",
        "description": "Placeholder for future social media workflow",
        "enabled": False,
    },
}


def get_workflow_definition(workflow_type: str) -> dict[str, Any]:
    definition = WORKFLOW_REGISTRY.get(workflow_type)
    if definition is None:
        raise ValueError(f"Workflow type is not registered: {workflow_type}")
    if not bool(definition.get("enabled")):
        raise ValueError(f"Workflow type is disabled: {workflow_type}")
    template_path = PROJECT_ROOT / str(definition["template"])
    if not template_path.is_file():
        raise FileNotFoundError(f"Workflow template not found: {template_path}")
    return {**definition, "template_path": template_path}
