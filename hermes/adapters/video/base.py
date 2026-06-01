from __future__ import annotations

from datetime import datetime
from typing import Any


def now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def normalize_video_request(request: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(request, dict):
        raise ValueError("video request must be an object")
    return {
        "provider": str(request.get("provider") or "mock_video").strip(),
        "model": str(request.get("model") or "mock-video-v1").strip(),
        "mode": str(request.get("mode") or "dry-run").strip(),
        "prompt": str(request.get("prompt") or "").strip(),
        "negative_prompt": str(request.get("negative_prompt") or ""),
        "duration_sec": int(request.get("duration_sec") or 6),
        "aspect_ratio": str(request.get("aspect_ratio") or "9:16").strip(),
        "resolution": str(request.get("resolution") or "1080x1920").strip(),
        "fps": int(request.get("fps") or 24),
        "input_images": request.get("input_images") if isinstance(request.get("input_images"), list) else [],
        "input_videos": request.get("input_videos") if isinstance(request.get("input_videos"), list) else [],
        "first_frame": request.get("first_frame"),
        "last_frame": request.get("last_frame"),
        "reference_video": request.get("reference_video"),
        "seed": request.get("seed"),
        "extra": request.get("extra") if isinstance(request.get("extra"), dict) else {},
    }


def capability_validation_error(message: str) -> dict[str, Any]:
    return {
        "type": "CapabilityValidationError",
        "message": message,
    }


def validate_request_against_capabilities(request: dict[str, Any], capabilities: dict[str, Any]) -> dict[str, Any]:
    normalized = normalize_video_request(request)
    provider = str(capabilities.get("provider") or normalized["provider"])
    errors: list[dict[str, str]] = []

    if capabilities.get("status") != "available" or capabilities.get("reserved"):
        errors.append(capability_validation_error(f"Provider {provider} is reserved and cannot be used in V1.5."))

    models = capabilities.get("models") if isinstance(capabilities.get("models"), list) else []
    available_models = [str(item.get("model")) for item in models if isinstance(item, dict) and item.get("status") == "available"]
    if available_models and normalized["model"] not in available_models:
        errors.append(capability_validation_error(f"Model {normalized['model']} is not available for provider {provider}."))

    duration = capabilities.get("duration") if isinstance(capabilities.get("duration"), dict) else {}
    min_sec = int(duration.get("min_sec") or 1)
    max_sec = int(duration.get("max_sec") or normalized["duration_sec"])
    if normalized["duration_sec"] < min_sec:
        errors.append(capability_validation_error(f"duration_sec {normalized['duration_sec']} is below min_duration_sec {min_sec} for provider {provider}."))
    if normalized["duration_sec"] > max_sec:
        errors.append(capability_validation_error(f"duration_sec {normalized['duration_sec']} exceeds max_duration_sec {max_sec} for provider {provider}."))

    ratios = capabilities.get("supported_aspect_ratios") if isinstance(capabilities.get("supported_aspect_ratios"), list) else []
    if ratios and normalized["aspect_ratio"] not in ratios:
        errors.append(capability_validation_error(f"aspect_ratio {normalized['aspect_ratio']} is not supported by provider {provider}."))

    resolutions = capabilities.get("supported_resolutions") if isinstance(capabilities.get("supported_resolutions"), list) else []
    if resolutions and normalized["resolution"] not in resolutions:
        errors.append(capability_validation_error(f"resolution {normalized['resolution']} is not supported by provider {provider}."))

    fps = capabilities.get("fps") if isinstance(capabilities.get("fps"), dict) else {}
    supported_fps = fps.get("supported") if isinstance(fps.get("supported"), list) else []
    if supported_fps and normalized["fps"] not in [int(item) for item in supported_fps]:
        errors.append(capability_validation_error(f"fps {normalized['fps']} is not supported by provider {provider}."))

    limits = capabilities.get("limits") if isinstance(capabilities.get("limits"), dict) else {}
    max_prompt_chars = int(limits.get("max_prompt_chars") or 0)
    if max_prompt_chars and len(normalized["prompt"]) > max_prompt_chars:
        errors.append(capability_validation_error(f"prompt length exceeds max_prompt_chars {max_prompt_chars} for provider {provider}."))

    features = capabilities.get("features") if isinstance(capabilities.get("features"), dict) else {}
    if normalized.get("first_frame") is not None and not bool(features.get("supports_first_frame")):
        errors.append(capability_validation_error(f"first_frame is not supported by provider {provider}."))
    if normalized.get("last_frame") is not None and not bool(features.get("supports_last_frame")):
        errors.append(capability_validation_error(f"last_frame is not supported by provider {provider}."))
    if normalized.get("reference_video") is not None and not bool(features.get("supports_reference_video")):
        errors.append(capability_validation_error(f"reference_video is not supported by provider {provider}."))

    return {"ok": not errors, "request": normalized, "errors": errors}


def capabilities_snapshot(capabilities: dict[str, Any], model: str) -> dict[str, Any]:
    return {
        "provider": capabilities.get("provider"),
        "model": model,
        "status": capabilities.get("status"),
        "duration": capabilities.get("duration"),
        "supported_aspect_ratios": capabilities.get("supported_aspect_ratios"),
        "supported_resolutions": capabilities.get("supported_resolutions"),
        "fps": capabilities.get("fps"),
        "features": capabilities.get("features"),
        "limits": capabilities.get("limits"),
    }


class BaseVideoProvider:
    provider_name = "base"

    def validate_request(self, request: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError

    def build_payload(self, request: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError

    def submit(self, payload: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError

    def poll(self, job_id: str) -> dict[str, Any]:
        raise NotImplementedError

    def normalize_result(self, raw_result: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError

    def get_capabilities(self) -> dict[str, Any]:
        raise NotImplementedError
