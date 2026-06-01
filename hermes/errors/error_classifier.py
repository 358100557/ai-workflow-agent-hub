from __future__ import annotations

import json
from typing import Any

from hermes.schemas.error_event import ErrorEvent
from hermes.schemas.task_request import sanitize_for_storage


REFUSAL_MARKERS = ("i'm sorry", "as an ai", "i can't help")


class ErrorClassifier:
    def classify_exception(
        self,
        exc: BaseException,
        *,
        context: Any | None = None,
        plan: Any | None = None,
        step: Any | None = None,
        stage: str = "unknown",
        adapter_result: dict[str, Any] | None = None,
        health_check_result: Any | None = None,
    ) -> ErrorEvent:
        text = f"{exc.__class__.__name__}: {exc}"
        return self._build_event(
            text,
            context=context,
            plan=plan,
            step=step,
            stage=stage,
            adapter_result=adapter_result,
            health_check_result=health_check_result,
        )

    def classify_error_reason(
        self,
        error_reason: str,
        *,
        context: Any | None = None,
        plan: Any | None = None,
        step: Any | None = None,
        stage: str = "unknown",
    ) -> ErrorEvent:
        return self._build_event(str(error_reason or ""), context=context, plan=plan, step=step, stage=stage)

    def classify_adapter_result(
        self,
        adapter_result: dict[str, Any],
        *,
        context: Any | None = None,
        plan: Any | None = None,
        step: Any | None = None,
    ) -> ErrorEvent | None:
        if not isinstance(adapter_result, dict):
            return None
        if adapter_result.get("mock") is True and str(adapter_result.get("reason") or "").startswith("dry_run"):
            return None
        status = str(adapter_result.get("status") or "").strip().lower()
        text = json.dumps(adapter_result, ensure_ascii=False)
        if any(marker in text.lower() for marker in REFUSAL_MARKERS):
            return self._build_event("model refusal in adapter result", context=context, plan=plan, step=step, stage="adapter_execution")
        if status not in {"failed", "error"} and not adapter_result.get("error"):
            return None
        return self._build_event(text, context=context, plan=plan, step=step, stage="adapter_execution", adapter_result=adapter_result)

    def classify_health_check_result(
        self,
        health_check_result: Any,
        *,
        context: Any | None = None,
        plan: Any | None = None,
        step: Any | None = None,
    ) -> ErrorEvent | None:
        status = str(_value(health_check_result, "status") or "").strip()
        if status != "failed":
            return None
        errors = _value(health_check_result, "errors", []) or []
        warnings = _value(health_check_result, "warnings", []) or []
        mode = str(_value(health_check_result, "mode") or _value(plan, "dry_run") or "dry_run")
        is_dry_run = mode != "real_run" and mode != "False"
        summary = "; ".join([str(item) for item in [*errors, *warnings] if str(item or "").strip()]) or "health check failed"
        return ErrorEvent(
            task_id=str(_value(context, "task_id") or _value(plan, "task_id") or ""),
            trace_id=str(_value(context, "trace_id") or _value(plan, "trace_id") or ""),
            plan_id=str(_value(plan, "plan_id") or "") or None,
            step_id=str(_value(step, "step_id") or _value(health_check_result, "step_id") or "") or None,
            step_type=str(_value(step, "step_type") or _value(health_check_result, "step_type") or "") or None,
            adapter=str(_value(step, "adapter") or _value(health_check_result, "adapter") or "") or None,
            provider=str(_value(step, "provider") or _value(health_check_result, "provider") or "") or None,
            stage="health_check",
            error_type="health_check_failed",
            severity="warning" if is_dry_run else "error",
            retryable=False,
            affects_task_status=not is_dry_run,
            suggested_action="no_retry" if is_dry_run else "fail_fast",
            message=summary,
            raw_error_summary=summary,
            metadata={"health_check_status": status, "health_check_mode": mode},
        )

    def _build_event(
        self,
        raw_text: str,
        *,
        context: Any | None,
        plan: Any | None,
        step: Any | None,
        stage: str,
        adapter_result: dict[str, Any] | None = None,
        health_check_result: Any | None = None,
    ) -> ErrorEvent:
        text = str(raw_text or "")
        lowered = text.lower()
        error_type, severity, retryable, affects_task_status, suggested_action = self._classify_text(lowered, stage)
        message = self._message(error_type, text)
        return ErrorEvent(
            task_id=str(_value(context, "task_id") or _value(plan, "task_id") or ""),
            trace_id=str(_value(context, "trace_id") or _value(plan, "trace_id") or ""),
            plan_id=str(_value(plan, "plan_id") or "") or None,
            step_id=str(_value(step, "step_id") or "") or None,
            step_type=str(_value(step, "step_type") or "") or None,
            adapter=str(_value(step, "adapter") or "") or None,
            provider=str(_value(step, "provider") or "") or None,
            stage=stage,
            error_type=error_type,
            severity=severity,
            retryable=retryable,
            affects_task_status=affects_task_status,
            suggested_action=suggested_action,
            message=message,
            raw_error_summary=text,
            metadata=sanitize_for_storage(
                {
                    "exception_stage": stage,
                    "adapter_result_status": adapter_result.get("status") if isinstance(adapter_result, dict) else None,
                    "health_check_status": _value(health_check_result, "status") if health_check_result is not None else None,
                }
            ),
        )

    def _classify_text(self, text: str, stage: str) -> tuple[str, str, bool, bool, str]:
        if stage == "notification" or any(item in text for item in ("feishu", "open.feishu.cn", "tenant token", "notification failed", "socket", "network is unreachable")):
            error_type = "feishu_network_error" if "feishu" in text or "open.feishu.cn" in text or "tenant token" in text else "notification_failed"
            return error_type, "warning", True, False, "retry_notification_later"
        if any(item in text for item in ("adapter not registered", "adapter not found", "missing adapter")):
            return "adapter_not_found", "error", False, True, "fail_fast"
        if any(item in text for item in ("provider not found", "unknown provider")):
            return "provider_not_found", "error", False, True, "fail_fast"
        if any(item in text for item in ("missing api key", "api key", "secret not configured", "token missing")):
            return "missing_api_key", "error", False, True, "check_config"
        if "missing env" in text:
            return "provider_config_error", "error", False, True, "check_config"
        if any(item in text for item in ("file not found", "no such file", "input file missing", "reference image missing")):
            return "input_file_missing", "error", False, True, "check_files"
        if "invalid execution plan" in text:
            return "invalid_execution_plan", "error", False, True, "manual_review"
        if any(item in text for item in ("invalid task", "invalid input", "schema validation")):
            return "invalid_task_input", "error", False, True, "manual_review"
        if "timeout" in text or "timed out" in text:
            return "provider_timeout", "warning", True, True, "retry_once"
        if any(item in text for item in ("rate limit", "too many requests", "429")):
            return "provider_rate_limit", "warning", True, True, "retry_once"
        if any(item in text for item in ("quota", "insufficient credits", "billing")):
            return "provider_quota_error", "error", False, True, "check_config"
        if any(item in text for item in ("500", "502", "503", "server error", "bad gateway")):
            return "provider_server_error", "warning", True, True, "retry_once"
        if any(item in text for item in ("json decode", "invalid json", "parse json")):
            return "invalid_json", "warning", True, True, "retry_once"
        if any(item in text for item in ("missing output", "output file not found", "result not found")):
            return "missing_output_file", "error", True, True, "retry_once"
        if any(item in text for item in REFUSAL_MARKERS):
            return "model_refusal", "error", False, True, "manual_review"
        if any(item in text for item in ("permission denied", "access denied")):
            return "permission_error", "error", False, True, "manual_review"
        if any(item in text for item in ("write failed", "cannot write", "disk")):
            return "local_file_write_error", "error", False, True, "manual_review"
        if stage == "workflow_execution":
            return "workflow_execution_error", "warning", True, True, "retry_once"
        if stage in {"adapter_execution", "provider_call"}:
            return "adapter_execution_error", "warning", True, True, "retry_once"
        return "unknown_error", "error", False, True, "manual_review"

    def _message(self, error_type: str, raw_text: str) -> str:
        text = str(raw_text or "").strip()
        if not text:
            return error_type
        return f"{error_type}: {text[:300]}"


def _value(obj: Any, name: str, default: Any = None) -> Any:
    if obj is None:
        return default
    if isinstance(obj, dict):
        return obj.get(name, default)
    return getattr(obj, name, default)
