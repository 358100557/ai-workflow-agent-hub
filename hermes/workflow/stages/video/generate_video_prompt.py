from __future__ import annotations

import json
from typing import Any

from hermes.workflow.workflow_context import WorkflowContext


class GenerateVideoPromptStage:
    def run(self, context: WorkflowContext, stage: dict[str, Any]) -> dict[str, Any]:
        stage_dir = context.stage_dir(str(stage["stage_id"]))
        prompt_sections = {
            "aspect_ratio": context.inputs.get("aspect_ratio"),
            "duration": context.inputs.get("duration"),
            "reference_shot_language": "Use the reference video's camera language from the dry-run analysis.",
            "reference_transitions": "Preserve transition rhythm from the reference video where appropriate.",
            "storyboard_content": "Use the dry-run storyboard generation task as the intended frame plan.",
            "product_consistency": "Keep the product visually consistent with the supplied product images.",
            "motion_continuity": "Maintain smooth action continuity between storyboard beats.",
            "advertising_goal": context.inputs.get("user_goal"),
            "mode": "dry_run",
        }
        prompt_text = "\n".join(
            [
                f"Aspect ratio: {prompt_sections['aspect_ratio']}",
                f"Duration: {prompt_sections['duration']} seconds",
                f"Reference shot language: {prompt_sections['reference_shot_language']}",
                f"Reference transitions: {prompt_sections['reference_transitions']}",
                f"Storyboard content: {prompt_sections['storyboard_content']}",
                f"Product consistency: {prompt_sections['product_consistency']}",
                f"Motion continuity: {prompt_sections['motion_continuity']}",
                f"Final ad goal: {prompt_sections['advertising_goal']}",
            ]
        )
        txt_path = stage_dir / "video_prompt.txt"
        json_path = stage_dir / "video_prompt.json"
        txt_path.write_text(prompt_text, encoding="utf-8")
        json_path.write_text(json.dumps(prompt_sections, ensure_ascii=False, indent=2), encoding="utf-8")
        return {
            "inputs": {
                "reference_analysis": "stages/02_analyze_reference_video/reference_analysis.json",
                "storyboard_generation_task": "stages/04_generate_storyboards/storyboard_generation_task.json",
                "user_goal": context.inputs.get("user_goal"),
            },
            "outputs": {
                "video_prompt_txt": context.rel_path(txt_path),
                "video_prompt_json": context.rel_path(json_path),
            },
        }
