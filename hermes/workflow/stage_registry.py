from __future__ import annotations

from typing import Any

from hermes.workflow.stages.common.package_outputs import PackageOutputsStage
from hermes.workflow.stages.common.validate_inputs import ValidateInputsStage
from hermes.workflow.stages.video.analyze_reference_video import AnalyzeReferenceVideoStage
from hermes.workflow.stages.video.dry_run_video_generation import DryRunVideoGenerationStage
from hermes.workflow.stages.video.extract_keyframes import ExtractKeyframesStage
from hermes.workflow.stages.video.generate_storyboards import GenerateStoryboardsStage
from hermes.workflow.stages.video.generate_video_prompt import GenerateVideoPromptStage
from hermes.workflow.stages.video.prepare_video_generation_task import PrepareVideoGenerationTaskStage


STAGE_REGISTRY: dict[str, type[Any]] = {
    "validate_inputs": ValidateInputsStage,
    "package_outputs": PackageOutputsStage,
    "analyze_reference_video": AnalyzeReferenceVideoStage,
    "extract_keyframes": ExtractKeyframesStage,
    "generate_storyboards": GenerateStoryboardsStage,
    "generate_video_prompt": GenerateVideoPromptStage,
    "prepare_video_generation_task": PrepareVideoGenerationTaskStage,
    "dry_run_video_generation": DryRunVideoGenerationStage,
}


def get_stage_class(stage_type: str) -> type[Any] | None:
    return STAGE_REGISTRY.get(stage_type)
