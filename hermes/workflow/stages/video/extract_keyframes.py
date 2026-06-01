from __future__ import annotations

import json
import shutil
import subprocess
from typing import Any

from hermes.workflow.workflow_context import WorkflowContext


class ExtractKeyframesStage:
    def run(self, context: WorkflowContext, stage: dict[str, Any]) -> dict[str, Any]:
        stage_dir = context.stage_dir(str(stage["stage_id"]))
        keyframes_dir = stage_dir / "keyframes"
        keyframes_dir.mkdir(parents=True, exist_ok=True)

        reference_video = str(context.inputs.get("reference_video") or "")
        reference_path = context.abs_path(reference_video)
        if not reference_path.is_file():
            raise ValueError({"message": "reference_video not found", "missing_inputs": ["reference_video"]})

        try:
            duration = float(context.inputs.get("duration") or 0)
        except (TypeError, ValueError):
            duration = 0
        timestamps = [0.0, max(duration / 2, 0.0), max(duration - 0.5, 0.0)]
        ffmpeg_path = shutil.which("ffmpeg")
        frames: list[dict[str, Any]] = []
        mode = "dry_run_keyframe_plan"

        if ffmpeg_path:
            extracted = True
            for index, timestamp in enumerate(timestamps, start=1):
                frame_path = keyframes_dir / f"keyframe_{index:02d}.jpg"
                completed = subprocess.run(
                    [
                        ffmpeg_path,
                        "-y",
                        "-ss",
                        f"{timestamp:.2f}",
                        "-i",
                        str(reference_path),
                        "-frames:v",
                        "1",
                        str(frame_path),
                    ],
                    capture_output=True,
                    text=True,
                )
                if completed.returncode == 0 and frame_path.is_file():
                    frames.append(
                        {
                            "index": index,
                            "timestamp": timestamp,
                            "status": "extracted",
                            "path": context.rel_path(frame_path),
                        }
                    )
                else:
                    extracted = False
                    frames.append(
                        {
                            "index": index,
                            "timestamp": timestamp,
                            "status": "planned",
                            "path": None,
                            "note": "ffmpeg was available but extraction failed; using dry-run plan entry.",
                        }
                    )
            mode = "ffmpeg_extract" if extracted else "dry_run_keyframe_plan_ffmpeg_failed"
        else:
            frames = [
                {"index": index, "timestamp": timestamp, "status": "planned", "path": None}
                for index, timestamp in enumerate(timestamps, start=1)
            ]

        index_payload = {
            "reference_video": reference_video,
            "mode": mode,
            "ffmpeg_available": bool(ffmpeg_path),
            "frames": frames,
        }
        index_path = stage_dir / "keyframes_index.json"
        index_path.write_text(json.dumps(index_payload, ensure_ascii=False, indent=2), encoding="utf-8")
        return {
            "inputs": {"reference_video": reference_video},
            "outputs": {
                "keyframes_index": context.rel_path(index_path),
                "keyframes_dir": context.rel_path(keyframes_dir),
            },
        }
