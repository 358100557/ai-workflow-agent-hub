from __future__ import annotations

from typing import Any


RETRY_ONCE_TYPES = {
    "provider_timeout",
    "provider_rate_limit",
    "provider_server_error",
    "invalid_json",
    "missing_output_file",
    "provider_bad_response",
    "adapter_execution_error",
    "workflow_execution_error",
}
NO_RETRY_TYPES = {
    "input_file_missing",
    "invalid_task_input",
    "invalid_execution_plan",
    "unsupported_task_type",
    "adapter_not_found",
    "provider_not_found",
    "provider_config_error",
    "missing_api_key",
    "provider_quota_error",
    "model_refusal",
    "permission_error",
    "local_file_write_error",
}
FAIL_FAST_TYPES = {
    "adapter_not_found",
    "provider_not_found",
    "provider_config_error",
    "missing_api_key",
    "invalid_execution_plan",
}


class RetryPolicy:
    def decide(
        self,
        error_event: Any,
        *,
        step: Any | None = None,
        context: Any | None = None,
        plan: Any | None = None,
    ) -> dict[str, Any]:
        error_type = str(_value(error_event, "error_type") or "unknown_error")
        if not bool(_value(error_event, "affects_task_status", True)):
            return _decision("no_retry", False, f"{error_type} does not affect task status")
        if bool(_value(plan, "dry_run", False)):
            return _decision("no_retry", False, "dry-run mock execution is not retried")
        if not bool(_value(error_event, "retryable", False)):
            policy = "fail_fast" if error_type in FAIL_FAST_TYPES else "no_retry"
            return _decision(policy, False, f"{error_type} is not retryable")
        if error_type == "health_check_failed" and str(_value(error_event, "severity") or "") in {"error", "critical"}:
            return _decision("fail_fast", False, "real-run health_check_failed is fail_fast")
        if error_type in NO_RETRY_TYPES:
            policy = "fail_fast" if error_type in FAIL_FAST_TYPES else "no_retry"
            return _decision(policy, False, f"{error_type} is no_retry")
        if not bool(_value(step, "enabled", True)):
            return _decision("no_retry", False, "step is disabled by human control gate")
        approval_status = str(_value(step, "approval_status") or "not_required")
        if bool(_value(step, "requires_approval", False)) and approval_status != "approved":
            return _decision("no_retry", False, "step approval is not granted")
        if not bool(_value(plan, "auto_continue", False)) and bool(_value(step, "is_critical", False)) and approval_status != "approved":
            return _decision("no_retry", False, "critical step is blocked by auto_continue=false")
        if _retry_count(context, _value(step, "step_id"), error_type) >= 1:
            return _decision("no_retry", False, "retry_once already attempted")
        if error_type in RETRY_ONCE_TYPES:
            return _decision("retry_once", True, f"{error_type} is retryable")
        return _decision("no_retry", False, f"{error_type} has no retry policy")


def _decision(policy: str, should_retry: bool, reason: str) -> dict[str, Any]:
    return {
        "policy": policy,
        "should_retry": bool(should_retry),
        "max_attempts": 1 if policy == "retry_once" else 0,
        "reason": reason,
    }


def _retry_count(context: Any, step_id: Any, error_type: str) -> int:
    attempts = _value(context, "retry_attempts", []) or []
    count = 0
    for item in attempts:
        if not isinstance(item, dict):
            continue
        if step_id and str(item.get("step_id") or "") != str(step_id):
            continue
        if error_type and str(item.get("error_type") or "") != str(error_type):
            continue
        if str(item.get("policy") or "") == "retry_once":
            count += 1
    return count


def _value(obj: Any, name: str, default: Any = None) -> Any:
    if obj is None:
        return default
    if isinstance(obj, dict):
        return obj.get(name, default)
    return getattr(obj, name, default)
