from __future__ import annotations

from datetime import datetime
from typing import Any


def now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


DEFAULT_REVIEW_RULES = [
    "workflow main flow must not hardcode concrete providers",
    "provider integration must use adapter + registry",
    "standard request / result / error / logs are required",
    "real APIs must start with mock / dry-run first",
    "API keys must not be written into code",
    "failures must be diagnosable",
    "regression validation and seal plan are required",
    "Cross-Review is forbidden to auto-trigger by default",
]


def normalize_review_request(request: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(request, dict):
        raise ValueError("review request must be an object")
    timestamp = str(request.get("created_at") or now_iso())
    return {
        "review_id": str(request.get("review_id") or "").strip(),
        "review_enabled": bool(request.get("review_enabled", False)),
        "review_mode": str(request.get("review_mode") or "disabled").strip(),
        "auto_trigger": bool(request.get("auto_trigger", False)),
        "risk_level": str(request.get("risk_level") or "low").strip(),
        "provider": str(request.get("provider") or "mock_reviewer").strip(),
        "model": str(request.get("model") or "mock-reviewer-v1").strip(),
        "review_type": str(request.get("review_type") or "architecture_review").strip(),
        "target_type": str(request.get("target_type") or "codex_plan").strip(),
        "target_name": str(request.get("target_name") or "").strip(),
        "rules": request.get("rules") if isinstance(request.get("rules"), list) else list(DEFAULT_REVIEW_RULES),
        "content": str(request.get("content") or "").strip(),
        "created_by": str(request.get("created_by") or "hermes_cross_review_skeleton_v1").strip(),
        "created_at": timestamp,
        "extra": request.get("extra") if isinstance(request.get("extra"), dict) else {},
    }


def disabled_review_result(request: dict[str, Any]) -> dict[str, Any]:
    timestamp = now_iso()
    return {
        "review_id": str(request.get("review_id") or ""),
        "provider": str(request.get("provider") or "mock_reviewer"),
        "model": str(request.get("model") or "mock-reviewer-v1"),
        "status": "disabled",
        "review_type": str(request.get("review_type") or "architecture_review"),
        "target_name": str(request.get("target_name") or ""),
        "summary": "Cross-review is disabled and forbidden to auto-trigger by default. No reviewer was executed.",
        "decision": "skipped",
        "pass_items": [],
        "risk_items": [],
        "must_fix": [],
        "can_defer": [],
        "final_recommendation": "Enable review_enabled=true only after explicit user/API confirmation.",
        "raw_result": {},
        "error": None,
        "created_at": timestamp,
        "updated_at": timestamp,
    }


class BaseReviewerProvider:
    provider_name = "base"

    def validate_request(self, request: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError

    def build_payload(self, request: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError

    def review(self, payload: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError

    def normalize_result(self, raw_result: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError

    def get_capabilities(self) -> dict[str, Any]:
        raise NotImplementedError
