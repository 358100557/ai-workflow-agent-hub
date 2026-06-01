from __future__ import annotations

import json
import sys
from datetime import datetime
from pathlib import Path

from fastapi.testclient import TestClient

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from hermes.hermes_api import app


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def main() -> int:
    client = TestClient(app)
    workflow_id = f"workflow_package_test_{datetime.now().strftime('%Y%m%d_%H%M%S')}"
    body = {
        "workflow_id": workflow_id,
        "template": "video_pipeline_basic",
        "mode": "dry-run",
        "prompt": "根据参考视频和分镜图生成一条 9:16 的 6 秒高尔夫广告视频",
        "preview_only": True,
        "video": {
            "provider": "mock_video",
            "model": "mock-video-v1",
            "mode": "dry-run",
            "prompt": "根据参考视频和分镜图生成一条 9:16 的 6 秒高尔夫广告视频",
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
        },
    }

    preview_response = client.post("/api/workflows/create", json=body)
    require(preview_response.status_code == 200, f"preview failed: {preview_response.text}")
    preview_payload = preview_response.json()
    require(preview_payload["mode"] == "preview", "preview_only=true did not return preview mode")
    package_dir = PROJECT_ROOT / "workspace" / "tasks" / workflow_id
    require(not package_dir.exists(), "preview_only=true unexpectedly wrote package files")

    create_body = {**body, "preview_only": False}
    create_response = client.post("/api/workflows/create", json=create_body)
    require(create_response.status_code == 200, f"create failed: {create_response.text}")
    create_payload = create_response.json()
    require(create_payload["mode"] == "created", "preview_only=false did not create package")
    require(package_dir.is_dir(), f"package directory missing: {package_dir}")

    expected_files = [
        "workflow_task.json",
        "package_index.json",
        "execution_plan.json",
        "skill_task.json",
        "provider_request.json",
        "provider_payload.json",
        "adapter_result.json",
        "result.json",
        "logs.txt",
    ]
    for name in expected_files:
        require((package_dir / name).is_file(), f"missing package file: {name}")

    package_index = json.loads((package_dir / "package_index.json").read_text(encoding="utf-8"))
    for key in [
        "workflow_task",
        "execution_plan",
        "skill_task",
        "provider_request",
        "provider_payload",
        "adapter_result",
        "result",
        "logs",
    ]:
        require(key in package_index["files"], f"package_index missing file key: {key}")

    provider_request = json.loads((package_dir / "provider_request.json").read_text(encoding="utf-8"))
    result = json.loads((package_dir / "result.json").read_text(encoding="utf-8"))
    require(provider_request["request"]["provider"] == "mock_video", "provider_request provider is not mock_video")
    require(result["status"] == "created", "result status is not created")

    duplicate_response = client.post("/api/workflows/create", json=create_body)
    require(duplicate_response.status_code == 409, "duplicate workflow_id did not return 409")

    detail_response = client.get(f"/api/workflows/{workflow_id}")
    require(detail_response.status_code == 200, f"workflow detail failed: {detail_response.text}")
    package_index_response = client.get(f"/api/workflows/{workflow_id}/package-index")
    require(package_index_response.status_code == 200, f"package-index failed: {package_index_response.text}")

    print("[PASS] preview_only=true did not write files")
    print("[PASS] preview_only=false wrote standard task package")
    print("[PASS] package_index lists all standard files")
    print("[PASS] provider_request provider=mock_video")
    print("[PASS] result status=created")
    print("[PASS] duplicate workflow_id returns clear 409 error")
    print(f"[PASS] workflow_id={workflow_id}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
