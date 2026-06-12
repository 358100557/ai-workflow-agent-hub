from __future__ import annotations

from typing import Any


SAFE_FAILURE_REASONS = {
    "provider_timeout",
    "validation_failed",
    "output_missing",
    "manual_gate_required",
    "unknown_failure",
}


def _safe_text(value: Any, limit: int = 80) -> str:
    text = str(value or "").strip()
    if not text:
        return ""
    lowered = text.lower()
    unsafe_markers = (
        "api_key",
        "apikey",
        "token",
        "secret",
        "bearer ",
        "provider raw",
        "raw response",
        "traceback",
        "stack",
        "://",
        ":\\",
        "/users/",
        "/home/",
        "logs/traces.jsonl",
        "--",
    )
    if any(marker in lowered for marker in unsafe_markers):
        return ""
    safe = "".join(ch if ch.isalnum() or ch in {"_", "-", " ", "/", ":"} else "_" for ch in text)
    return safe[:limit]


def _safe_failure_reason(value: Any) -> str:
    text = _safe_text(value, limit=64).strip().lower().replace(" ", "_")
    if text in SAFE_FAILURE_REASONS:
        return text
    return "unknown_failure"


def _task_id(task_or_id: Any) -> str:
    if isinstance(task_or_id, dict):
        return _safe_text(task_or_id.get("task_id"), limit=64) or "unknown_task"
    return _safe_text(task_or_id, limit=64) or "unknown_task"


def _preview_display(task: dict[str, Any]) -> dict[str, Any]:
    direct = task.get("preview_display")
    if isinstance(direct, dict):
        return direct
    apply_preview = task.get("apply_preview")
    if isinstance(apply_preview, dict) and isinstance(apply_preview.get("preview_display"), dict):
        return apply_preview["preview_display"]
    return {}


def format_feishu_waiting_approval_message(task: dict[str, Any]) -> str:
    display = _preview_display(task)
    summary = _safe_text(display.get("safe_user_summary"), limit=120) if display else ""
    output_summary = _safe_text(display.get("output_summary"), limit=80) if display else ""
    if summary:
        return "\n".join(
            [
                "任务已创建，等待人工确认",
                "",
                f"- Task ID: {_task_id(task)}",
                "- 来源: Feishu",
                "- 类型: image_generation",
                "- 状态: waiting_approval",
                "- Preview: generated",
                f"- Parsed intent: {summary}",
                "- Scenario: user-facing image task summary",
                "- Will execute: single image generation after approval",
                "- Risk hints: manual confirmation required",
                f"- Output limit: {output_summary or 'Output: 16:9, single image'}",
                "- Confirmation required: yes",
                "- 下一步: 请前往 Hermes Console 查看 Apply Preview，并确认是否执行真实生成",
            ]
        )
    return "\n".join(
        [
            "任务已创建，等待人工确认",
            "",
            f"- Task ID: {_task_id(task)}",
            "- 来源: Feishu",
            "- 类型: image_generation",
            "- 状态: waiting_approval",
            "- Demo: 虚构新能源高级汽车户外广告图",
            "- 比例: 16:9",
            "- 下一步: 请前往 Hermes Console 查看 Apply Preview，并确认是否执行真实生成",
        ]
    )


def format_feishu_running_message(task_id: str) -> str:
    return "\n".join(
        [
            "任务已确认，开始执行",
            "",
            f"- Task ID: {_task_id(task_id)}",
            "- 状态: running",
            "- 说明: 任务已通过 Console 人工确认，正在执行真实生成",
        ]
    )


def format_feishu_success_summary_message(task_id: str, output_count: int = 1) -> str:
    safe_count = max(0, min(int(output_count or 0), 20))
    return "\n".join(
        [
            "任务执行完成",
            "",
            f"- Task ID: {_task_id(task_id)}",
            "- 状态: success",
            f"- 输出: {safe_count} 张图片",
            "- 结果入口: 请在 Hermes Console 查看结果",
            "- 说明: 结果已通过 Adapter 标准化，仅展示安全可见字段",
        ]
    )


def format_feishu_failed_summary_message(task_id: str, failure_summary: str = "unknown_failure") -> str:
    return "\n".join(
        [
            "任务执行失败",
            "",
            f"- Task ID: {_task_id(task_id)}",
            "- 状态: failed",
            f"- 失败摘要: {_safe_failure_reason(failure_summary)}",
            "- 下一步: 请在 Hermes Console 查看 Failure Review",
        ]
    )


def format_feishu_success_message(task_id: str, output_dir: str, task_file: str) -> str:
    return format_feishu_success_summary_message(task_id=task_id, output_count=1)


def format_feishu_failed_message(stage: str, error: str, task_file: str | None = None) -> str:
    return format_feishu_failed_summary_message(task_id="unknown_task", failure_summary="validation_failed")
