from __future__ import annotations

from typing import Any

from hermes.adapters.reviewers.base import BaseReviewerProvider, normalize_review_request, now_iso


class MockReviewerProvider(BaseReviewerProvider):
    provider_name = "mock_reviewer"

    def validate_request(self, request: dict[str, Any]) -> dict[str, Any]:
        normalized = normalize_review_request(request)
        errors: list[dict[str, str]] = []
        if not normalized["review_enabled"]:
            errors.append({"field": "review_enabled", "message": "review_enabled must be true to execute review"})
        if normalized["auto_trigger"]:
            errors.append({"field": "auto_trigger", "message": "auto_trigger must be false in Cross-Review Skeleton V1.0"})
        if normalized["provider"] != self.provider_name:
            errors.append({"field": "provider", "message": f"mock reviewer only accepts {self.provider_name}"})
        if not normalized["model"]:
            errors.append({"field": "model", "message": "model is required"})
        if not normalized["target_name"]:
            errors.append({"field": "target_name", "message": "target_name is required"})
        if not normalized["content"]:
            errors.append({"field": "content", "message": "content is required"})
        return {"ok": not errors, "request": normalized, "errors": errors}

    def build_payload(self, request: dict[str, Any]) -> dict[str, Any]:
        validation = self.validate_request(request)
        return {
            "provider": self.provider_name,
            "status": "preview" if validation["ok"] else "failed",
            "payload_preview": {
                "model": validation["request"]["model"],
                "review_type": validation["request"]["review_type"],
                "target_type": validation["request"]["target_type"],
                "target_name": validation["request"]["target_name"],
                "risk_level": validation["request"]["risk_level"],
                "rules": validation["request"]["rules"],
                "content": validation["request"]["content"],
                "auto_trigger": False,
            },
            "validation": validation,
        }

    def review(self, payload: dict[str, Any]) -> dict[str, Any]:
        preview = payload.get("payload_preview") if isinstance(payload.get("payload_preview"), dict) else {}
        return {
            "provider": self.provider_name,
            "model": preview.get("model") or "mock-reviewer-v1",
            "status": "success",
            "review_type": preview.get("review_type") or "architecture_review",
            "target_name": preview.get("target_name") or "",
            "summary": "Mock architecture review completed.",
            "decision": "approved_with_notes",
            "pass_items": [
                {
                    "title": "Adapter boundary preserved",
                    "detail": "No provider-specific API calls are required in workflow core.",
                }
            ],
            "risk_items": [
                {
                    "title": "Capabilities schema not verified",
                    "severity": "medium",
                    "detail": "Provider capabilities should be validated before real API integration.",
                }
            ],
            "must_fix": [],
            "can_defer": [],
            "final_recommendation": "Proceed after confirming mock/dry-run validation.",
            "raw_result": {"payload_preview": preview},
            "error": None,
        }

    def normalize_result(self, raw_result: dict[str, Any]) -> dict[str, Any]:
        timestamp = now_iso()
        return {
            "review_id": str(raw_result.get("review_id") or ""),
            "provider": str(raw_result.get("provider") or self.provider_name),
            "model": str(raw_result.get("model") or "mock-reviewer-v1"),
            "status": str(raw_result.get("status") or "success"),
            "review_type": str(raw_result.get("review_type") or "architecture_review"),
            "target_name": str(raw_result.get("target_name") or ""),
            "summary": str(raw_result.get("summary") or "Mock architecture review completed."),
            "decision": str(raw_result.get("decision") or "approved_with_notes"),
            "pass_items": raw_result.get("pass_items") if isinstance(raw_result.get("pass_items"), list) else [],
            "risk_items": raw_result.get("risk_items") if isinstance(raw_result.get("risk_items"), list) else [],
            "must_fix": raw_result.get("must_fix") if isinstance(raw_result.get("must_fix"), list) else [],
            "can_defer": raw_result.get("can_defer") if isinstance(raw_result.get("can_defer"), list) else [],
            "final_recommendation": str(raw_result.get("final_recommendation") or ""),
            "raw_result": raw_result,
            "error": raw_result.get("error"),
            "created_at": str(raw_result.get("created_at") or timestamp),
            "updated_at": timestamp,
        }

    def get_capabilities(self) -> dict[str, Any]:
        return {
            "provider": self.provider_name,
            "display_name": "Mock Reviewer Provider",
            "provider_type": "reviewer",
            "status": "available",
            "reserved": False,
            "models": [
                {
                    "model": "mock-reviewer-v1",
                    "display_name": "Mock Reviewer V1",
                    "status": "available",
                    "default": True,
                }
            ],
            "supported_review_types": [
                "architecture_review",
                "risk_review",
                "implementation_plan_review",
                "release_gate_review",
            ],
            "features": {
                "supports_architecture_rules": True,
                "supports_risk_items": True,
                "supports_must_fix": True,
                "supports_final_recommendation": True,
            },
            "auto_trigger_allowed": False,
        }
