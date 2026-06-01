from __future__ import annotations

import json
from typing import Any

from hermes.adapters.video.provider_registry import get_video_provider
from hermes.workflow.workflow_context import WorkflowContext


class DryRunVideoGenerationStage:
    def run(self, context: WorkflowContext, stage: dict[str, Any]) -> dict[str, Any]:
        stage_dir = context.stage_dir(str(stage["stage_id"]))
        source_task_path = "stages/06_prepare_video_generation_task/video_generation_task.json"
        video_task = context.read_json(source_task_path)
        video_request = video_task.get("video") if isinstance(video_task.get("video"), dict) else {}
        video_request = {
            "provider": video_request.get("provider") or video_task.get("provider") or "mock_video",
            "model": video_request.get("model") or video_task.get("model") or "mock-video-v1",
            "mode": video_request.get("mode") or video_task.get("mode") or "dry-run",
            "prompt": video_request.get("prompt") or context.inputs.get("user_goal") or "",
            "duration_sec": video_request.get("duration_sec") or (video_task.get("inputs") or {}).get("duration") or 6,
            "aspect_ratio": video_request.get("aspect_ratio") or (video_task.get("inputs") or {}).get("aspect_ratio") or "9:16",
            "resolution": video_request.get("resolution") or "1080x1920",
            "fps": video_request.get("fps") or 24,
            "input_images": video_request.get("input_images") or context.inputs.get("product_images", []),
            "input_videos": video_request.get("input_videos") or [],
            "first_frame": video_request.get("first_frame"),
            "last_frame": video_request.get("last_frame"),
            "reference_video": video_request.get("reference_video") or (video_task.get("inputs") or {}).get("reference_video"),
            "seed": video_request.get("seed"),
            "extra": video_request.get("extra") if isinstance(video_request.get("extra"), dict) else {},
        }
        provider = get_video_provider(str(video_request["provider"]))
        validation = provider.validate_request(video_request)
        payload = provider.build_payload(video_request)
        submission = provider.submit(payload)
        poll_result = provider.poll(str(submission["job_id"]))
        provider_result = provider.normalize_result(
            {
                **poll_result,
                "model": video_request["model"],
                "payload_preview": payload.get("payload_preview"),
                "validation": validation,
            }
        )
        execution_plan = {
            "plan_version": "hermes_core_v1_3_video_provider_dry_run",
            "workflow_id": context.workflow_id,
            "skill": video_task.get("skill"),
            "mode": video_request["mode"],
            "provider": video_request["provider"],
            "model": video_request["model"],
            "steps": [
                {"name": "load_reference_video", "status": "planned"},
                {"name": "load_storyboards", "status": "planned"},
                {"name": "load_video_prompt", "status": "planned"},
                {"name": "build_provider_payload", "status": "success"},
                {"name": "submit_provider_job", "status": "mock_queued"},
                {"name": "poll_provider_job", "status": "mock_success"},
            ],
            "inputs": video_task.get("inputs", {}),
            "outputs": video_task.get("outputs", {}),
            "video_request": video_request,
            "provider_payload_preview": payload,
        }
        adapter_result = {
            "provider": video_request["provider"],
            "model": video_request["model"],
            "status": provider_result["status"],
            "message": "Video generation skipped in Hermes Console V1.3 mock_video dry-run mode.",
            "would_call": video_task.get("skill"),
            "would_use_inputs": {
                "reference_video": video_request.get("reference_video"),
                "video_prompt": (video_task.get("inputs") or {}).get("video_prompt"),
            },
            "job_id": provider_result.get("job_id"),
            "provider_result": provider_result,
        }
        plan_path = stage_dir / "execution_plan.json"
        adapter_path = stage_dir / "adapter_result.json"
        plan_path.write_text(json.dumps(execution_plan, ensure_ascii=False, indent=2), encoding="utf-8")
        adapter_path.write_text(json.dumps(adapter_result, ensure_ascii=False, indent=2), encoding="utf-8")
        return {
            "inputs": {"video_generation_task": source_task_path},
            "outputs": {
                "execution_plan": context.rel_path(plan_path),
                "adapter_result": context.rel_path(adapter_path),
            },
        }
