from __future__ import annotations

import json
from typing import Any

from hermes.workflow.workflow_context import WorkflowContext


class AnalyzeReferenceVideoStage:
    def run(self, context: WorkflowContext, stage: dict[str, Any]) -> dict[str, Any]:
        stage_dir = context.stage_dir(str(stage["stage_id"]))
        analysis = {
            "reference_video_path": context.inputs.get("reference_video"),
            "duration": context.inputs.get("duration"),
            "aspect_ratio": context.inputs.get("aspect_ratio"),
            "user_goal": context.inputs.get("user_goal"),
            "analysis_mode": "dry_run",
            "shots": [],
            "transitions": [],
            "camera_motion": [],
            "rhythm": "pending_real_analysis",
            "notes": "Hermes Core V1.1 dry-run placeholder. No real video analysis model was called.",
        }
        json_path = stage_dir / "reference_analysis.json"
        md_path = stage_dir / "reference_analysis.md"
        json_path.write_text(json.dumps(analysis, ensure_ascii=False, indent=2), encoding="utf-8")
        md_path.write_text(
            "\n".join(
                [
                    "# Reference Video Analysis",
                    "",
                    f"- Mode: {analysis['analysis_mode']}",
                    f"- Reference video: {analysis['reference_video_path']}",
                    f"- Duration: {analysis['duration']}",
                    f"- Aspect ratio: {analysis['aspect_ratio']}",
                    f"- User goal: {analysis['user_goal']}",
                    f"- Rhythm: {analysis['rhythm']}",
                    "",
                    analysis["notes"],
                ]
            ),
            encoding="utf-8",
        )
        return {
            "inputs": {
                "reference_video": context.inputs.get("reference_video"),
                "duration": context.inputs.get("duration"),
                "aspect_ratio": context.inputs.get("aspect_ratio"),
                "user_goal": context.inputs.get("user_goal"),
            },
            "outputs": {
                "reference_analysis_json": context.rel_path(json_path),
                "reference_analysis_md": context.rel_path(md_path),
            },
        }
