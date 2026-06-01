from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from hermes.workflow.workflow_context import WorkflowContext


class ValidateInputsStage:
    def run(self, context: WorkflowContext, stage: dict[str, Any]) -> dict[str, Any]:
        inputs = context.inputs
        missing_inputs: list[str] = []

        reference_video = str(inputs.get("reference_video") or "").strip()
        product_images = inputs.get("product_images")
        user_goal = str(inputs.get("user_goal") or "").strip()
        duration = inputs.get("duration")
        aspect_ratio = str(inputs.get("aspect_ratio") or "").strip()

        if not reference_video:
            missing_inputs.append("reference_video")
        elif not context.abs_path(reference_video).is_file():
            missing_inputs.append("reference_video")

        if not isinstance(product_images, list) or not product_images:
            missing_inputs.append("product_images")
            product_images = []
        else:
            for index, image_path in enumerate(product_images):
                if not context.abs_path(str(image_path)).is_file():
                    missing_inputs.append(f"product_images[{index}]")

        if not user_goal:
            missing_inputs.append("user_goal")
        if duration in (None, ""):
            missing_inputs.append("duration")
        if not aspect_ratio:
            missing_inputs.append("aspect_ratio")

        if missing_inputs:
            raise ValueError(
                {
                    "message": "workflow inputs validation failed",
                    "missing_inputs": missing_inputs,
                }
            )

        validation_path = context.stage_dir(str(stage["stage_id"])) / "validated_inputs.json"
        payload = {
            "reference_video": reference_video,
            "product_images": product_images,
            "user_goal": user_goal,
            "duration": duration,
            "aspect_ratio": aspect_ratio,
        }
        validation_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        return {
            "inputs": {
                "reference_video": reference_video,
                "product_images": product_images,
                "user_goal": user_goal,
                "duration": duration,
                "aspect_ratio": aspect_ratio,
            },
            "outputs": {"validated_inputs": context.rel_path(validation_path)},
        }
