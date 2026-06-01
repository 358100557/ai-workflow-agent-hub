from __future__ import annotations

import secrets
from typing import Any

from hermes.adapters.video.base import BaseVideoProvider, normalize_video_request, now_iso, validate_request_against_capabilities


class MockVideoProvider(BaseVideoProvider):
    provider_name = "mock_video"

    def validate_request(self, request: dict[str, Any]) -> dict[str, Any]:
        normalized = normalize_video_request(request)
        errors: list[dict[str, str]] = []
        if not normalized["provider"]:
            errors.append({"field": "provider", "message": "provider is required"})
        if normalized["provider"] != self.provider_name:
            errors.append({"field": "provider", "message": f"mock provider only accepts {self.provider_name}"})
        if not normalized["model"]:
            errors.append({"field": "model", "message": "model is required"})
        if not normalized["prompt"]:
            errors.append({"field": "prompt", "message": "prompt is required"})
        if normalized["duration_sec"] <= 0:
            errors.append({"field": "duration_sec", "message": "duration_sec must be positive"})
        if normalized["fps"] <= 0:
            errors.append({"field": "fps", "message": "fps must be positive"})
        capability_validation = validate_request_against_capabilities(normalized, self.get_capabilities())
        errors.extend(capability_validation.get("errors", []))
        return {"ok": not errors, "request": normalized, "errors": errors}

    def build_payload(self, request: dict[str, Any]) -> dict[str, Any]:
        validation = self.validate_request(request)
        if not validation["ok"]:
            return {
                "provider": self.provider_name,
                "status": "failed",
                "payload_preview": None,
                "validation": validation,
            }
        normalized = validation["request"]
        return {
            "provider": self.provider_name,
            "status": "preview",
            "payload_preview": {
                "model": normalized["model"],
                "prompt": normalized["prompt"],
                "negative_prompt": normalized["negative_prompt"],
                "duration_sec": normalized["duration_sec"],
                "aspect_ratio": normalized["aspect_ratio"],
                "resolution": normalized["resolution"],
                "fps": normalized["fps"],
                "inputs": {
                    "input_images": normalized["input_images"],
                    "input_videos": normalized["input_videos"],
                    "first_frame": normalized["first_frame"],
                    "last_frame": normalized["last_frame"],
                    "reference_video": normalized["reference_video"],
                },
                "seed": normalized["seed"],
                "extra": normalized["extra"],
            },
            "validation": validation,
        }

    def submit(self, payload: dict[str, Any]) -> dict[str, Any]:
        return {
            "job_id": f"mock_video_job_{secrets.token_hex(4)}",
            "status": "queued",
            "payload_preview": payload.get("payload_preview", payload),
        }

    def poll(self, job_id: str) -> dict[str, Any]:
        return {
            "job_id": job_id,
            "status": "success",
            "video_url": None,
            "local_path": None,
        }

    def normalize_result(self, raw_result: dict[str, Any]) -> dict[str, Any]:
        timestamp = now_iso()
        status = str(raw_result.get("status") or "success")
        return {
            "provider": self.provider_name,
            "model": str(raw_result.get("model") or "mock-video-v1"),
            "status": status,
            "job_id": raw_result.get("job_id"),
            "video_url": raw_result.get("video_url"),
            "local_path": raw_result.get("local_path"),
            "raw_result": raw_result,
            "error": raw_result.get("error"),
            "created_at": str(raw_result.get("created_at") or timestamp),
            "updated_at": timestamp,
        }

    def get_capabilities(self) -> dict[str, Any]:
        return {
            "provider": self.provider_name,
            "display_name": "Mock Video Provider",
            "provider_type": "video",
            "status": "available",
            "description": "Mock video provider for dry-run and testing.",
            "models": [
                {
                    "model": "mock-video-v1",
                    "display_name": "Mock Video V1",
                    "status": "available",
                    "description": "Mock model for testing video workflow.",
                    "default": True,
                }
            ],
            "supported_task_modes": [
                "text_to_video",
                "image_to_video",
                "first_frame_to_video",
                "first_last_frame_to_video",
                "reference_video_to_video",
            ],
            "supported_aspect_ratios": ["9:16", "16:9", "1:1", "4:5"],
            "supported_resolutions": ["1080x1920", "1920x1080", "1024x1024", "1080x1350"],
            "duration": {
                "default_sec": 6,
                "min_sec": 1,
                "max_sec": 10,
                "step_sec": 1,
            },
            "fps": {
                "default": 24,
                "supported": [24, 30],
            },
            "features": {
                "supports_prompt": True,
                "supports_negative_prompt": True,
                "supports_input_images": True,
                "supports_input_videos": True,
                "supports_first_frame": True,
                "supports_last_frame": True,
                "supports_reference_video": True,
                "supports_seed": True,
                "supports_resolution": True,
                "supports_aspect_ratio": True,
                "supports_polling": True,
                "supports_webhook": False,
                "requires_upload": False,
            },
            "limits": {
                "max_input_images": 4,
                "max_input_videos": 1,
                "max_prompt_chars": 4000,
            },
            "reserved": False,
        }
