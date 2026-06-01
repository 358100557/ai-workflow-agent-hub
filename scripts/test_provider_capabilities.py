from __future__ import annotations

import json
import sys
from datetime import datetime
from pathlib import Path

from fastapi.testclient import TestClient

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from hermes.adapters.video.provider_registry import get_video_provider_capabilities
from hermes.hermes_api import app


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def video_body(workflow_id: str | None = None) -> dict:
    body = {
        "provider": "mock_video",
        "model": "mock-video-v1",
        "mode": "dry-run",
        "prompt": "Create a 9:16 six second golf product ad.",
        "duration_sec": 6,
        "aspect_ratio": "9:16",
        "resolution": "1080x1920",
        "fps": 24,
        "input_images": [],
        "input_videos": [],
        "first_frame": None,
        "last_frame": None,
        "reference_video": None,
        "seed": None,
        "extra": {},
    }
    if workflow_id is None:
        return body
    return {
        "workflow_id": workflow_id,
        "template": "video_pipeline_basic",
        "mode": "dry-run",
        "prompt": body["prompt"],
        "preview_only": False,
        "video": body,
    }


def main() -> int:
    client = TestClient(app)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")

    providers_response = client.get("/api/providers/video")
    require(providers_response.status_code == 200, f"GET /api/providers/video failed: {providers_response.text}")
    providers_payload = providers_response.json()
    providers = {item["provider"]: item for item in providers_payload["providers"]}
    require("mock_video" in providers, "mock_video missing from providers")
    require(providers["mock_video"]["status"] == "available", "mock_video status is not available")
    require("gemini_video" in providers, "gemini_video missing from providers")
    require(providers["gemini_video"]["status"] == "reserved", "gemini_video status is not reserved")
    require("9:16" in providers["mock_video"]["supported_aspect_ratios"], "mock_video does not support 9:16")
    require(providers["mock_video"]["duration"]["max_sec"] == 10, "mock_video max_duration_sec is not 10")
    require(providers["mock_video"]["features"]["supports_first_frame"] is True, "mock_video does not support first_frame")

    try:
        get_video_provider_capabilities("unknown_video_provider")
        raise AssertionError("unknown provider did not raise")
    except ValueError as exc:
        require("Unknown video provider: unknown_video_provider" in str(exc), "unknown provider error is not clear")

    valid_preview = client.post("/api/providers/video/preview", json=video_body())
    require(valid_preview.status_code == 200, f"valid preview failed: {valid_preview.text}")

    too_long = {**video_body(), "duration_sec": 12}
    too_long_response = client.post("/api/providers/video/preview", json=too_long)
    require(too_long_response.status_code == 400, "duration over max did not fail")
    require("CapabilityValidationError" in too_long_response.text, "duration failure is not CapabilityValidationError")

    bad_ratio = {**video_body(), "aspect_ratio": "3:2"}
    bad_ratio_response = client.post("/api/providers/video/preview", json=bad_ratio)
    require(bad_ratio_response.status_code == 400, "unsupported aspect_ratio did not fail")
    require("CapabilityValidationError" in bad_ratio_response.text, "aspect_ratio failure is not CapabilityValidationError")

    bad_model = {**video_body(), "model": "not-a-model"}
    bad_model_response = client.post("/api/providers/video/preview", json=bad_model)
    require(bad_model_response.status_code == 400, "unsupported model did not fail")
    require("CapabilityValidationError" in bad_model_response.text, "model failure is not CapabilityValidationError")

    reserved_preview = {**video_body(), "provider": "gemini_video"}
    reserved_preview_response = client.post("/api/providers/video/preview", json=reserved_preview)
    require(reserved_preview_response.status_code == 400, "reserved provider preview was not rejected")
    require("CapabilityValidationError" in reserved_preview_response.text, "reserved preview failure is not CapabilityValidationError")

    workflow_id = f"workflow_capabilities_test_{stamp}"
    create_response = client.post("/api/workflows/create", json=video_body(workflow_id))
    require(create_response.status_code == 200, f"mock_video create package failed: {create_response.text}")
    package_dir = PROJECT_ROOT / "workspace" / "tasks" / workflow_id
    provider_request = json.loads((package_dir / "provider_request.json").read_text(encoding="utf-8"))
    snapshot = provider_request.get("capabilities_snapshot")
    require(isinstance(snapshot, dict), "provider_request missing capabilities_snapshot")
    require(snapshot["provider"] == "mock_video", "capabilities_snapshot provider is not mock_video")
    require(snapshot["duration"]["max_sec"] == 10, "capabilities_snapshot duration max is not 10")

    reserved_workflow_id = f"workflow_reserved_capabilities_test_{stamp}"
    reserved_create = video_body(reserved_workflow_id)
    reserved_create["video"] = {**reserved_create["video"], "provider": "gemini_video"}
    reserved_create_response = client.post("/api/workflows/create", json=reserved_create)
    require(reserved_create_response.status_code == 400, "reserved provider package create was not rejected")
    require(not (PROJECT_ROOT / "workspace" / "tasks" / reserved_workflow_id).exists(), "reserved provider wrote a task package")

    print("[PASS] GET /api/providers/video returns capabilities")
    print("[PASS] mock_video status=available")
    print("[PASS] reserved providers exist with status=reserved")
    print("[PASS] mock_video supports 9:16, max_duration_sec=10, first_frame=true")
    print("[PASS] unknown provider returns clear error")
    print("[PASS] duration/model/aspect_ratio capability validation works")
    print("[PASS] reserved provider preview/package create is rejected")
    print("[PASS] mock_video preview and package create succeeds")
    print("[PASS] provider_request.json includes capabilities_snapshot")
    print(f"[PASS] workflow_id={workflow_id}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
