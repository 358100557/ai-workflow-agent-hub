from __future__ import annotations

from typing import Any

from hermes.adapters.video.mock_video_provider import MockVideoProvider


VIDEO_PROVIDER_REGISTRY: dict[str, dict[str, Any]] = {
    "mock_video": {
        "provider": "mock_video",
        "label": "Mock Video",
        "enabled": True,
        "status": "available",
        "adapter": MockVideoProvider,
        "default_model": "mock-video-v1",
    },
    "runninghub_video": {
        "provider": "runninghub_video",
        "label": "RunningHub Video",
        "enabled": False,
        "status": "reserved",
        "adapter": None,
        "default_model": "",
    },
    "gemini_video": {
        "provider": "gemini_video",
        "label": "Gemini Video",
        "enabled": False,
        "status": "reserved",
        "adapter": None,
        "default_model": "",
    },
    "kling_video": {
        "provider": "kling_video",
        "label": "Kling Video",
        "enabled": False,
        "status": "reserved",
        "adapter": None,
        "default_model": "",
    },
    "seedance_video": {
        "provider": "seedance_video",
        "label": "Seedance Video",
        "enabled": False,
        "status": "reserved",
        "adapter": None,
        "default_model": "",
    },
    "jimeng_video": {
        "provider": "jimeng_video",
        "label": "Jimeng Video",
        "enabled": False,
        "status": "reserved",
        "adapter": None,
        "default_model": "",
    },
    "libtv_video": {
        "provider": "libtv_video",
        "label": "LibTV Video",
        "enabled": False,
        "status": "reserved",
        "adapter": None,
        "default_model": "",
    },
}


def _reserved_capabilities(item: dict[str, Any]) -> dict[str, Any]:
    return {
        "provider": item["provider"],
        "display_name": f"{item['label']} Provider",
        "label": item["label"],
        "provider_type": "video",
        "status": "reserved",
        "enabled": False,
        "description": "Reserved provider. Not implemented in V1.5.",
        "models": [],
        "supported_task_modes": [],
        "supported_aspect_ratios": [],
        "supported_resolutions": [],
        "duration": {
            "default_sec": 6,
            "min_sec": 1,
            "max_sec": 10,
            "step_sec": 1,
        },
        "fps": {
            "default": 24,
            "supported": [24],
        },
        "features": {
            "supports_prompt": True,
            "supports_negative_prompt": False,
            "supports_input_images": False,
            "supports_input_videos": False,
            "supports_first_frame": False,
            "supports_last_frame": False,
            "supports_reference_video": False,
            "supports_seed": False,
            "supports_resolution": False,
            "supports_aspect_ratio": True,
            "supports_polling": True,
            "supports_webhook": False,
            "requires_upload": False,
        },
        "limits": {
            "max_input_images": 0,
            "max_input_videos": 0,
            "max_prompt_chars": 4000,
        },
        "reserved": True,
    }


def list_video_providers() -> list[dict[str, Any]]:
    return list_video_provider_capabilities()


def list_video_provider_capabilities() -> list[dict[str, Any]]:
    return [get_video_provider_capabilities(item["provider"]) for item in VIDEO_PROVIDER_REGISTRY.values()]


def get_video_provider_capabilities(provider_name: str) -> dict[str, Any]:
    provider = str(provider_name or "").strip()
    definition = VIDEO_PROVIDER_REGISTRY.get(provider)
    if definition is None:
        raise ValueError(f"Unknown video provider: {provider}")
    if definition.get("adapter") is not None and bool(definition.get("enabled")):
        capabilities = definition["adapter"]().get_capabilities()
        capabilities["label"] = definition.get("label", capabilities.get("display_name", provider))
        capabilities["enabled"] = True
        capabilities["default_model"] = definition.get("default_model", "")
        return capabilities
    return _reserved_capabilities(definition)


def get_video_provider(provider_name: str) -> Any:
    provider = str(provider_name or "").strip()
    definition = VIDEO_PROVIDER_REGISTRY.get(provider)
    if definition is None:
        raise ValueError(f"Unknown video provider: {provider}")
    if not bool(definition.get("enabled")) or definition.get("adapter") is None:
        raise ValueError(f"Video provider is reserved / coming soon: {provider}")
    return definition["adapter"]()
