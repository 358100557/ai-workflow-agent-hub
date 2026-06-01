from __future__ import annotations

import json
import shutil
from pathlib import Path
from typing import Any

from hermes.workflow.workflow_context import WorkflowContext


PACKAGE_ARTIFACTS = [
    ("reference_analysis_md", "stages/02_analyze_reference_video/reference_analysis.md"),
    ("reference_analysis_json", "stages/02_analyze_reference_video/reference_analysis.json"),
    ("keyframes_index", "stages/03_extract_keyframes/keyframes_index.json"),
    ("storyboard_generation_task", "stages/04_generate_storyboards/storyboard_generation_task.json"),
    ("video_prompt_txt", "stages/05_generate_video_prompt/video_prompt.txt"),
    ("video_prompt_json", "stages/05_generate_video_prompt/video_prompt.json"),
    ("video_generation_task", "stages/06_prepare_video_generation_task/video_generation_task.json"),
    ("execution_plan", "stages/07_dry_run_video_generation/execution_plan.json"),
    ("adapter_result", "stages/07_dry_run_video_generation/adapter_result.json"),
]


class PackageOutputsStage:
    def run(self, context: WorkflowContext, stage: dict[str, Any]) -> dict[str, Any]:
        stage_dir = context.stage_dir(str(stage["stage_id"]))
        final_package = stage_dir / "final_package"
        final_package.mkdir(parents=True, exist_ok=True)

        entries: list[dict[str, Any]] = []
        outputs: dict[str, Any] = {"final_package": context.rel_path(final_package)}
        for key, source_rel in PACKAGE_ARTIFACTS:
            source = context.abs_path(source_rel)
            destination = final_package / source.name
            if source.is_file():
                shutil.copy2(source, destination)
                entries.append(
                    {
                        "key": key,
                        "status": "included",
                        "source": source_rel,
                        "package_path": context.rel_path(destination),
                    }
                )
                outputs[key] = context.rel_path(destination)
            else:
                entries.append({"key": key, "status": "missing", "source": source_rel, "package_path": None})

        package_index = {
            "workflow_id": context.workflow_id,
            "workflow_type": context.workflow_type,
            "mode": context.mode,
            "artifacts": entries,
        }
        package_index_path = final_package / "package_index.json"
        package_index_path.write_text(json.dumps(package_index, ensure_ascii=False, indent=2), encoding="utf-8")
        outputs["package_index"] = context.rel_path(package_index_path)

        return {"inputs": {}, "outputs": outputs}
