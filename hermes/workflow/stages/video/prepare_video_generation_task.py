from __future__ import annotations

import json
from typing import Any

from hermes.workflow.workflow_context import WorkflowContext


class PrepareVideoGenerationTaskStage:
    def run(self, context: WorkflowContext, stage: dict[str, Any]) -> dict[str, Any]:
        stage_dir = context.stage_dir(str(stage["stage_id"]))
        task = {
            "task_type": "single_task",
            "skill": "video.generate",
            "mode": "dry-run",
            "provider": "mock_video",
            "model": "mock-video-v1",
            "inputs": {
                "reference_video": context.inputs.get("reference_video"),
                "storyboards": "stages/04_generate_storyboards/storyboards",
                "video_prompt": "stages/05_generate_video_prompt/video_prompt.txt",
                "duration": context.inputs.get("duration"),
                "aspect_ratio": context.inputs.get("aspect_ratio"),
            },
            "video": {
                "provider": "mock_video",
                "model": "mock-video-v1",
                "mode": "dry-run",
                "prompt": context.inputs.get("user_goal"),
                "duration_sec": context.inputs.get("duration"),
                "aspect_ratio": context.inputs.get("aspect_ratio"),
                "resolution": "1080x1920",
                "fps": 24,
                "input_images": context.inputs.get("product_images", []),
                "input_videos": [],
                "first_frame": None,
                "last_frame": None,
                "reference_video": context.inputs.get("reference_video"),
                "seed": None,
                "extra": {},
            },
            "outputs": {"video_output_dir": "outputs/video"},
        }
        task_path = stage_dir / "video_generation_task.json"
        task_path.write_text(json.dumps(task, ensure_ascii=False, indent=2), encoding="utf-8")
        return {
            "inputs": {
                "reference_video": context.inputs.get("reference_video"),
                "storyboard_generation_task": "stages/04_generate_storyboards/storyboard_generation_task.json",
                "video_prompt": "stages/05_generate_video_prompt/video_prompt.txt",
            },
            "outputs": {"video_generation_task": context.rel_path(task_path)},
        }
