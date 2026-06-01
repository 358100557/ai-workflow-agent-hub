from __future__ import annotations

import json
import re
import secrets
from datetime import datetime
from typing import Any

from hermes.schemas.failure_review import FailureReview
from hermes.schemas.task_request import sanitize_for_storage


PROVIDER_MODEL_API_ERRORS = {"provider_error", "api_error", "model_error"}
VALIDATION_SCHEMA_ERRORS = {"validation_error", "schema_error"}
USER_CANCELLED_ERRORS = {"user_cancelled", "cancelled"}
TRANSIENT_ERRORS = {"timeout", "rate_limit", "network_error"}


def generate_failure_reviewer_id(task_id: str, step_id: str | None = None) -> str:
    task_slug = _slug(task_id, fallback="task")
    step_slug = _slug(step_id, fallback="task")
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    return f"review_{task_slug}_{step_slug}_{timestamp}_{secrets.token_hex(3)}"


class FailureReviewer:
    def review_failure(
        self,
        *,
        task_id: str,
        trace_id: str,
        plan_id: str | None = None,
        step_id: str | None = None,
        error: Any = "",
        error_type: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        normalized_error_type = _normalize_error_type(error_type)
        rule = self._rule_for(normalized_error_type)
        error_text = _error_text(error)
        review = FailureReview(
            review_id=generate_failure_reviewer_id(task_id, step_id),
            task_id=str(task_id or ""),
            trace_id=str(trace_id or ""),
            plan_id=str(plan_id) if plan_id is not None else None,
            step_id=str(step_id) if step_id is not None else None,
            error=error_text,
            error_type=normalized_error_type,
            status=rule["status"],
            decision=rule["decision"],
            reason=rule["reason"],
            summary=_summary(normalized_error_type, error_text),
            metadata=_review_metadata(metadata, error_text, normalized_error_type),
        )
        return review.to_dict()

    def _rule_for(self, error_type: str) -> dict[str, str]:
        if error_type in PROVIDER_MODEL_API_ERRORS:
            return {
                "decision": "need_human_review",
                "status": "waiting_review",
                "reason": "provider/model/API failure needs manual inspection",
            }
        if error_type in VALIDATION_SCHEMA_ERRORS:
            return {
                "decision": "need_human_review",
                "status": "waiting_review",
                "reason": "validation/schema failure may require prompt or protocol fix",
            }
        if error_type in USER_CANCELLED_ERRORS:
            return {
                "decision": "ignored",
                "status": "created",
                "reason": "user cancelled task, no review required",
            }
        if error_type in TRANSIENT_ERRORS:
            return {
                "decision": "retryable",
                "status": "created",
                "reason": "transient failure, retry may solve it",
            }
        return {
            "decision": "need_human_review",
            "status": "waiting_review",
            "reason": "unknown failure type, default to human review",
        }


def _normalize_error_type(error_type: str | None) -> str:
    value = str(error_type or "").strip().lower()
    return value or "unknown_error"


def _slug(value: str | None, *, fallback: str) -> str:
    text = str(value or "").strip()
    text = re.sub(r"[^A-Za-z0-9_-]+", "_", text).strip("_")
    return (text or fallback)[:48]


def _error_text(error: Any) -> str:
    if error is None:
        return ""
    if isinstance(error, BaseException):
        return f"{error.__class__.__name__}: {error}"
    if isinstance(error, (dict, list, tuple)):
        try:
            return json.dumps(error, ensure_ascii=False, default=str)
        except TypeError:
            return str(error)
    return str(error)


def _summary(error_type: str, error_text: str) -> str:
    detail = " ".join(str(error_text or "").split())
    if not detail:
        return f"{error_type} failure"
    return f"{error_type}: {detail[:240]}"


def _review_metadata(metadata: dict[str, Any] | None, error_text: str, error_type: str) -> dict[str, Any]:
    payload = dict(metadata or {})
    payload["raw_error"] = error_text
    payload["raw_error_type"] = error_type
    return sanitize_for_storage(payload)
