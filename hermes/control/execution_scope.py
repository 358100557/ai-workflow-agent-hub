from __future__ import annotations

import secrets
from datetime import datetime
from typing import Any


EXECUTION_SCOPES = {
    "manual_only",
    "image_only",
    "video_only",
    "image_and_copy",
    "self_media_package",
    "full_pipeline",
    "task_default",
}
APPROVAL_STATUSES = {"not_required", "pending", "approved", "rejected"}
CRITICAL_STEP_TYPES = {
    "video_generation",
    "publish",
    "external_write",
    "send_email",
    "real_batch_generation",
    "expensive_provider_call",
}

SCOPE_ALLOWED_STEPS = {
    "image_only": ["image_generation", "batch_image", "validate", "notify"],
    "video_only": ["video_generation", "validate", "notify"],
    "image_and_copy": ["image_generation", "batch_image", "copywriting", "validate", "notify"],
    "self_media_package": ["copywriting", "image_generation", "batch_image", "self_media", "validate", "notify"],
    "full_pipeline": [
        "image_generation",
        "batch_image",
        "video_generation",
        "copywriting",
        "self_media",
        "publish",
        "validate",
        "notify",
        "workflow_task",
    ],
    "manual_only": ["manual_review", "unknown", "validate", "notify"],
}
TASK_DEFAULT_ALLOWED_STEPS = {
    "image_generation": ["image_generation", "validate", "notify"],
    "batch_image": ["batch_image", "image_generation", "validate", "notify"],
    "batch_image_generation": ["batch_image", "image_generation", "validate", "notify"],
    "video_generation": ["video_generation", "validate", "notify"],
    "self_media": ["copywriting", "image_generation", "batch_image", "self_media", "validate", "notify"],
    "workflow_task": ["workflow_task", "validate", "notify"],
}

IMAGE_ONLY_KEYWORDS = ("只生图", "只生成图", "只要图片", "只做图片")
IMAGE_INTENT_KEYWORDS = ("生图", "生成图", "图片", "图像")
VIDEO_BLOCK_KEYWORDS = ("不要视频", "不要生成视频", "不生成视频", "先不要视频")
VIDEO_ONLY_KEYWORDS = ("只生成视频", "只做视频")
PUBLISH_BLOCK_KEYWORDS = ("不要发布", "不发布", "不要发平台", "不要发小红书", "不要发抖音", "不要发公众号")
FULL_PIPELINE_KEYWORDS = ("完整流程", "全流程", "从图到视频", "一条龙")
APPROVAL_KEYWORDS = ("每步确认", "每一步确认", "我确认后再继续", "先给我看计划", "先不要自动执行", "先不要继续")


def normalize_execution_scope(raw_input: str, task_type: str = "unknown", metadata: dict[str, Any] | None = None) -> dict[str, Any]:
    metadata = metadata if isinstance(metadata, dict) else {}
    metadata_values = _metadata_control_values(metadata)
    text = str(raw_input or "")
    scope = _normalize_scope(metadata_values.get("execution_scope"))
    allowed_steps = _merge_unique(_string_list(metadata_values.get("allowed_steps")))
    blocked_steps = _merge_unique(_string_list(metadata_values.get("blocked_steps")))
    auto_continue = _coerce_bool(metadata_values.get("auto_continue"), False)
    requires_approval = _coerce_bool(metadata_values.get("requires_approval"), False)
    approval_status = _normalize_approval_status(metadata_values.get("approval_status"))
    reasons: list[str] = []

    has_full_pipeline = _contains_any(text, FULL_PIPELINE_KEYWORDS)
    has_video_block = _contains_any(text, VIDEO_BLOCK_KEYWORDS)
    if has_full_pipeline:
        scope = "full_pipeline"
        reasons.append("raw input requested full pipeline")

    if _contains_any(text, IMAGE_ONLY_KEYWORDS) or (has_video_block and _contains_any(text, IMAGE_INTENT_KEYWORDS) and not has_full_pipeline):
        scope = "image_only"
        reasons.append("raw input limited execution to image steps")

    if has_video_block:
        blocked_steps = _merge_unique(blocked_steps, ["video_generation"])
        auto_continue = False
        reasons.append("raw input blocked video generation")

    if _contains_any(text, VIDEO_ONLY_KEYWORDS):
        scope = "video_only"
        reasons.append("raw input limited execution to video steps")

    if _contains_any(text, PUBLISH_BLOCK_KEYWORDS):
        blocked_steps = _merge_unique(blocked_steps, ["publish"])
        reasons.append("raw input blocked publishing")

    if _contains_any(text, APPROVAL_KEYWORDS):
        auto_continue = False
        requires_approval = True
        approval_status = "pending"
        reasons.append("raw input requested approval before continuing")

    if not reasons and scope == "task_default":
        reasons.append(f"using task_default scope for task_type={str(task_type or 'unknown')}")

    if requires_approval and approval_status == "not_required":
        approval_status = "pending"

    return {
        "execution_scope": scope,
        "allowed_steps": allowed_steps,
        "blocked_steps": blocked_steps,
        "auto_continue": bool(auto_continue),
        "requires_approval": bool(requires_approval),
        "approval_status": approval_status,
        "control_reason": "; ".join(reasons),
    }


def get_allowed_step_types(execution_scope: str, task_type: str | None = None) -> list[str]:
    scope = _normalize_scope(execution_scope)
    if scope == "task_default":
        normalized_type = _normalize_step_type(task_type or "unknown")
        return list(TASK_DEFAULT_ALLOWED_STEPS.get(normalized_type) or SCOPE_ALLOWED_STEPS["manual_only"])
    return list(SCOPE_ALLOWED_STEPS.get(scope) or SCOPE_ALLOWED_STEPS["manual_only"])


def mark_critical_steps(plan: Any) -> Any:
    for step in _steps(plan):
        step_type = _normalize_step_type(_get(step, "step_type"))
        adapter = _normalize_step_type(_get(step, "adapter"))
        name = _normalize_step_type(_get(step, "step_name"))
        metadata = _get(step, "metadata", {})
        metadata = metadata if isinstance(metadata, dict) else {}
        critical = step_type in CRITICAL_STEP_TYPES or adapter in CRITICAL_STEP_TYPES or name in CRITICAL_STEP_TYPES
        critical = critical or bool(metadata.get("is_critical") or metadata.get("external_write") or metadata.get("expensive_provider_call"))
        critical = critical or str(metadata.get("provider_cost") or "").lower() in {"high", "expensive"}
        _set(step, "is_critical", bool(critical))
    return plan


def apply_execution_scope_to_plan(plan: Any, task_request: Any) -> Any:
    task_type = str(_get(task_request, "task_type", _get(plan, "task_type", "unknown")) or "unknown")
    metadata = _get(task_request, "metadata", {})
    metadata = metadata if isinstance(metadata, dict) else {}
    normalized = normalize_execution_scope(str(_get(task_request, "raw_input", "")), task_type, metadata)

    request_scope = _normalize_scope(_get(task_request, "execution_scope", normalized["execution_scope"]))
    if request_scope == "task_default" and normalized["execution_scope"] != "task_default":
        request_scope = normalized["execution_scope"]
    allowed_steps = _merge_unique(normalized["allowed_steps"], _string_list(_get(task_request, "allowed_steps", [])))
    blocked_steps = _merge_unique(normalized["blocked_steps"], _string_list(_get(task_request, "blocked_steps", [])))
    auto_continue = _coerce_bool(_get(task_request, "auto_continue", normalized["auto_continue"]), normalized["auto_continue"])
    requires_approval = _coerce_bool(_get(task_request, "requires_approval", normalized["requires_approval"]), normalized["requires_approval"])
    approval_status = _normalize_approval_status(_get(task_request, "approval_status", normalized["approval_status"]))
    if requires_approval and approval_status == "not_required":
        approval_status = "pending"

    _set(plan, "execution_scope", request_scope)
    _set(plan, "allowed_steps", allowed_steps)
    _set(plan, "blocked_steps", blocked_steps)
    _set(plan, "auto_continue", bool(auto_continue))
    _set(plan, "requires_approval", bool(requires_approval))
    _set(plan, "approval_status", approval_status)

    metadata_payload = _get(plan, "metadata", {})
    metadata_payload = dict(metadata_payload) if isinstance(metadata_payload, dict) else {}
    control_events: list[dict[str, Any]] = [
        create_control_event(
            plan,
            None,
            event_type="scope_resolved",
            execution_scope=request_scope,
            reason=normalized.get("control_reason") or "execution scope resolved",
        )
    ]

    allowed_by_scope = set(get_allowed_step_types(request_scope, task_type))
    blocked_set = set(blocked_steps)
    allowed_set = set(allowed_steps)

    for step in _steps(plan):
        step_type = _normalize_step_type(_get(step, "step_type"))
        _set(step, "enabled", True)
        _set(step, "skip_reason", None)
        _set(step, "control_reason", None)

        if step_type in blocked_set:
            _disable_step(step, "blocked_by_user_request", "step explicitly blocked by user")
            control_events.append(create_control_event(plan, step, event_type="step_blocked", execution_scope=request_scope, reason="blocked_by_user_request"))
        elif allowed_set and step_type not in allowed_set:
            _disable_step(step, "not_in_allowed_steps", "step not included in user allowed steps")
            control_events.append(create_control_event(plan, step, event_type="step_blocked", execution_scope=request_scope, reason="not_in_allowed_steps"))
        elif step_type not in allowed_by_scope:
            _disable_step(step, "blocked_by_execution_scope", "step outside execution scope")
            control_events.append(create_control_event(plan, step, event_type="step_blocked", execution_scope=request_scope, reason="blocked_by_execution_scope"))
        else:
            control_events.append(create_control_event(plan, step, event_type="step_enabled", execution_scope=request_scope, reason="step allowed by execution scope"))

        if not bool(_get(step, "enabled", True)):
            continue

        default_requires_approval = _default_step_requires_approval(step)
        should_require_approval = bool(default_requires_approval)
        if requires_approval and bool(_get(step, "is_critical", False)):
            should_require_approval = True
        if not auto_continue and bool(_get(step, "is_critical", False)):
            should_require_approval = True

        if should_require_approval:
            _set(step, "requires_approval", True)
            step_status = _normalize_approval_status(_get(step, "approval_status", approval_status))
            if step_status == "not_required":
                step_status = approval_status if approval_status != "not_required" else "pending"
            _set(step, "approval_status", step_status)
            _set(step, "control_reason", _get(step, "control_reason") or "critical step requires approval")
            control_events.append(create_control_event(plan, step, event_type="step_requires_approval", execution_scope=request_scope, reason="critical step requires approval"))
            if step_status == "pending":
                control_events.append(create_control_event(plan, step, event_type="approval_pending", execution_scope=request_scope, reason="approval required before execution"))
        else:
            _set(step, "requires_approval", False)
            _set(step, "approval_status", "not_required")

    metadata_payload["control_events"] = control_events
    _set(plan, "metadata", metadata_payload)
    return plan


def create_control_event(plan: Any, step: Any | None, *, event_type: str, execution_scope: str, reason: str) -> dict[str, Any]:
    return {
        "event_id": f"control_{datetime.now().strftime('%Y%m%d_%H%M%S')}_{secrets.token_hex(3)}",
        "task_id": str(_get(plan, "task_id", "")),
        "trace_id": str(_get(plan, "trace_id", "")),
        "plan_id": str(_get(plan, "plan_id", "")),
        "step_id": str(_get(step, "step_id", "")) if step is not None else "",
        "event_type": str(event_type or ""),
        "execution_scope": _normalize_scope(execution_scope),
        "step_type": str(_get(step, "step_type", "")) if step is not None else "",
        "reason": str(reason or ""),
        "created_at": datetime.now().astimezone().isoformat(timespec="seconds"),
    }


def _metadata_control_values(metadata: dict[str, Any]) -> dict[str, Any]:
    values: dict[str, Any] = {}
    for source in (metadata, metadata.get("params"), metadata.get("control"), metadata.get("execution_control")):
        if not isinstance(source, dict):
            continue
        for key in ("execution_scope", "allowed_steps", "blocked_steps", "auto_continue", "requires_approval", "approval_status"):
            if key in source and source[key] not in (None, ""):
                values[key] = source[key]
    return values


def _disable_step(step: Any, skip_reason: str, control_reason: str) -> None:
    _set(step, "enabled", False)
    _set(step, "skip_reason", skip_reason)
    _set(step, "control_reason", control_reason)
    _set(step, "requires_approval", False)
    _set(step, "approval_status", "not_required")


def _default_step_requires_approval(step: Any) -> bool:
    step_type = _normalize_step_type(_get(step, "step_type"))
    adapter = _normalize_step_type(_get(step, "adapter"))
    name = _normalize_step_type(_get(step, "step_name"))
    return step_type in {"publish", "external_write", "send_email"} or adapter in {"publish", "external_write", "send_email"} or name in {"publish", "external_write", "send_email"}


def _contains_any(text: str, keywords: tuple[str, ...]) -> bool:
    return any(keyword in text for keyword in keywords)


def _normalize_scope(value: Any) -> str:
    text = str(value or "").strip()
    return text if text in EXECUTION_SCOPES else "task_default"


def _normalize_approval_status(value: Any) -> str:
    text = str(value or "").strip()
    return text if text in APPROVAL_STATUSES else "not_required"


def _normalize_step_type(value: Any) -> str:
    return str(value or "").strip()


def _coerce_bool(value: Any, default: bool) -> bool:
    if isinstance(value, bool):
        return value
    if value is None:
        return bool(default)
    text = str(value).strip().lower()
    if text in {"true", "1", "yes", "y", "on", "approved"}:
        return True
    if text in {"false", "0", "no", "n", "off"}:
        return False
    return bool(default)


def _string_list(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, str):
        raw_items = value.split(",")
    elif isinstance(value, (list, tuple, set)):
        raw_items = list(value)
    else:
        return []
    return [str(item).strip() for item in raw_items if str(item or "").strip()]


def _merge_unique(*items: list[str]) -> list[str]:
    merged: list[str] = []
    for values in items:
        for item in values:
            text = _normalize_step_type(item)
            if text and text not in merged:
                merged.append(text)
    return merged


def _steps(plan: Any) -> list[Any]:
    steps = _get(plan, "steps", [])
    return steps if isinstance(steps, list) else []


def _get(obj: Any, name: str, default: Any = None) -> Any:
    if obj is None:
        return default
    if isinstance(obj, dict):
        return obj.get(name, default)
    return getattr(obj, name, default)


def _set(obj: Any, name: str, value: Any) -> None:
    if isinstance(obj, dict):
        obj[name] = value
    else:
        setattr(obj, name, value)
