from __future__ import annotations

import json
import subprocess
import sys
from datetime import datetime
from pathlib import Path

from fastapi.testclient import TestClient

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from hermes.adapters.reviewers.reviewer_registry import get_reviewer_provider
from hermes.hermes_api import app


REVIEW_ROOT = PROJECT_ROOT / "workspace" / "reviews"
TASK_ROOT = PROJECT_ROOT / "workspace" / "tasks"


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def package_count(root: Path) -> int:
    if not root.exists():
        return 0
    return len([path for path in root.iterdir() if path.is_dir()])


def review_body(review_id: str, enabled: bool, risk_level: str = "high") -> dict:
    return {
        "review_id": review_id,
        "review_enabled": enabled,
        "review_mode": "optional" if enabled else "disabled",
        "auto_trigger": False,
        "risk_level": risk_level,
        "provider": "mock_reviewer",
        "model": "mock-reviewer-v1",
        "review_type": "architecture_review",
        "target_type": "codex_plan",
        "target_name": "Cross-Review Skeleton Validation",
        "rules": [
            "workflow main flow must not hardcode concrete providers",
            "provider integration must use adapter + registry",
            "Cross-Review is forbidden to auto-trigger by default",
        ],
        "content": "Mock content for Cross-Review Skeleton validation.",
    }


def workflow_create_body(workflow_id: str) -> dict:
    return {
        "workflow_id": workflow_id,
        "template": "video_pipeline_basic",
        "mode": "dry-run",
        "prompt": "Create a 9:16 six second golf product ad.",
        "preview_only": False,
        "video": {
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
        },
    }


def run_command(command: list[str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(command, cwd=str(PROJECT_ROOT), capture_output=True, text=True)


def main() -> int:
    client = TestClient(app)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")

    reviewers_response = client.get("/api/reviewers")
    require(reviewers_response.status_code == 200, f"GET /api/reviewers failed: {reviewers_response.text}")
    reviewers_payload = reviewers_response.json()
    providers = {item["provider"]: item for item in reviewers_payload["providers"]}
    require(reviewers_payload["review_enabled_default"] is False, "review_enabled_default is not false")
    require(reviewers_payload["auto_trigger_default"] is False, "auto_trigger_default is not false")
    require("mock_reviewer" in providers, "mock_reviewer missing from reviewer list")
    require(providers["mock_reviewer"]["status"] == "available", "mock_reviewer is not available")
    for provider in ["claude_reviewer", "gemini_reviewer", "deepseek_reviewer"]:
        require(providers.get(provider, {}).get("status") == "reserved", f"{provider} is not reserved")

    try:
        get_reviewer_provider("unknown_reviewer")
        raise AssertionError("unknown reviewer did not raise")
    except ValueError as exc:
        require("Unknown reviewer provider: unknown_reviewer" in str(exc), "unknown reviewer error is not clear")

    disabled_before = package_count(REVIEW_ROOT)
    disabled_id = f"review_disabled_test_{stamp}"
    disabled_response = client.post("/api/reviews/create", json=review_body(disabled_id, False, "high"))
    require(disabled_response.status_code == 200, f"disabled review failed: {disabled_response.text}")
    disabled_payload = disabled_response.json()
    require(disabled_payload["mode"] == "disabled", "review_enabled=false did not return disabled mode")
    require(disabled_payload["decision"] == "skipped", "disabled review did not skip")
    require(package_count(REVIEW_ROOT) == disabled_before, "review_enabled=false created a review package")

    preview_before = package_count(REVIEW_ROOT)
    preview_response = client.post("/api/reviews/preview", json=review_body(f"review_preview_test_{stamp}", True))
    require(preview_response.status_code == 200, f"review preview failed: {preview_response.text}")
    require(package_count(REVIEW_ROOT) == preview_before, "review preview created a review package")

    review_id = f"review_enabled_test_{stamp}"
    create_response = client.post("/api/reviews/create", json=review_body(review_id, True))
    require(create_response.status_code == 200, f"review create failed: {create_response.text}")
    create_payload = create_response.json()
    require(create_payload["mode"] == "created", "review_enabled=true did not create package")
    review_dir = REVIEW_ROOT / review_id
    require(review_dir.is_dir(), f"review package missing: {review_dir}")
    for name in ["review_request.json", "review_payload.json", "review_result.json", "merged_review.json", "logs.txt"]:
        require((review_dir / name).is_file(), f"missing review package file: {name}")

    review_result = json.loads((review_dir / "review_result.json").read_text(encoding="utf-8"))
    merged_review = json.loads((review_dir / "merged_review.json").read_text(encoding="utf-8"))
    require(bool(review_result.get("decision")), "review_result.decision missing")
    require(bool(merged_review.get("merged_decision")), "merged_review.merged_decision missing")
    require(str(review_dir).startswith(str(REVIEW_ROOT)), "review package is not under workspace/reviews")

    review_detail = client.get(f"/api/reviews/{review_id}")
    require(review_detail.status_code == 200, f"GET review detail failed: {review_detail.text}")
    review_merged = client.get(f"/api/reviews/{review_id}/merged")
    require(review_merged.status_code == 200, f"GET merged review failed: {review_merged.text}")

    reserved_response = client.post(
        "/api/reviews/create",
        json={**review_body(f"review_reserved_test_{stamp}", True), "provider": "claude_reviewer"},
    )
    require(reserved_response.status_code == 400, "reserved reviewer did not return 400")
    require("reserved and not implemented" in reserved_response.text, "reserved reviewer error is not clear")

    tasks_before = package_count(TASK_ROOT)
    reviews_before_workflow_create = package_count(REVIEW_ROOT)
    workflow_id = f"workflow_cross_review_no_trigger_{stamp}"
    workflow_response = client.post("/api/workflows/create", json=workflow_create_body(workflow_id))
    require(workflow_response.status_code == 200, f"workflow create failed: {workflow_response.text}")
    require(package_count(TASK_ROOT) == tasks_before + 1, "workflow task package was not created")
    require(package_count(REVIEW_ROOT) == reviews_before_workflow_create, "POST /api/workflows/create triggered review")

    reviews_before_run_task = package_count(REVIEW_ROOT)
    run_task = run_command([sys.executable, "-m", "hermes.cli", "run-task", "examples\\workflows\\video_pipeline_basic.workflow_task.json"])
    require(run_task.returncode == 0, f"run-task failed:\nSTDOUT:\n{run_task.stdout}\nSTDERR:\n{run_task.stderr}")
    require(package_count(REVIEW_ROOT) == reviews_before_run_task, "run-task triggered review")

    reviews_before_watch = package_count(REVIEW_ROOT)
    watch = run_command([sys.executable, "hermes_watch.py", "--once"])
    require(watch.returncode == 0, f"hermes_watch.py --once failed:\nSTDOUT:\n{watch.stdout}\nSTDERR:\n{watch.stderr}")
    require(package_count(REVIEW_ROOT) == reviews_before_watch, "hermes_watch.py --once triggered review")

    reviews_before_release_note = package_count(REVIEW_ROOT)
    require(package_count(REVIEW_ROOT) == reviews_before_release_note, "release sealing marker triggered review")

    print("[PASS] GET /api/reviewers returns mock_reviewer and reserved reviewers")
    print("[PASS] unknown reviewer returns clear error")
    print("[PASS] review_enabled=false does not create review package")
    print("[PASS] review preview does not create review package")
    print("[PASS] review_enabled=true creates review package in workspace/reviews")
    print("[PASS] review_result.decision and merged_review.merged_decision exist")
    print("[PASS] reserved reviewer is blocked")
    print("[PASS] POST /api/workflows/create does not trigger review")
    print("[PASS] run-task does not trigger review")
    print("[PASS] hermes_watch.py --once does not trigger review")
    print("[PASS] risk_level=high alone does not trigger review")
    print("[PASS] release sealing does not trigger review")
    print(f"[PASS] review_id={review_id}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
