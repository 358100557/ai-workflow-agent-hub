from __future__ import annotations

import json
from typing import Any

from hermes.workflow.workflow_context import WorkflowContext


class GenerateStoryboardsStage:
    def run(self, context: WorkflowContext, stage: dict[str, Any]) -> dict[str, Any]:
        stage_dir = context.stage_dir(str(stage["stage_id"]))
        storyboards_dir = stage_dir / "storyboards"
        storyboards_dir.mkdir(parents=True, exist_ok=True)

        task = {
            "task_type": "storyboard_generation",
            "mode": "dry_run",
            "instruction": "Generate new advertising storyboards using extracted frames as composition and shot references.",
            "composition_reference": "stages/03_extract_keyframes/keyframes_index.json",
            "product_reference_images": context.inputs.get("product_images", []),
            "reference_analysis": "stages/02_analyze_reference_video/reference_analysis.json",
            "requirements": [
                "Use extracted keyframes as composition and camera references.",
                "Use product images as the product subject reference.",
                "Preserve the reference video's shot language, transitions, and rhythm.",
                "Create new ad storyboard frames for the user goal.",
            ],
            "user_goal": context.inputs.get("user_goal"),
            "output_dir": context.rel_path(storyboards_dir),
        }
        task_path = stage_dir / "storyboard_generation_task.json"
        task_path.write_text(json.dumps(task, ensure_ascii=False, indent=2), encoding="utf-8")
        return {
            "inputs": {
                "reference_analysis": "stages/02_analyze_reference_video/reference_analysis.json",
                "keyframes_index": "stages/03_extract_keyframes/keyframes_index.json",
                "product_images": context.inputs.get("product_images", []),
            },
            "outputs": {
                "storyboard_generation_task": context.rel_path(task_path),
                "storyboards_dir": context.rel_path(storyboards_dir),
            },
        }
