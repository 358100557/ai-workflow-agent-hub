from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from hermes.notify.feishu_sender import send_feishu_text


TASK_ID = "phase_20e_smoke"
SMOKE_MESSAGE = "\n".join(
    [
        "Phase 20E callback smoke test",
        f"Task ID: {TASK_ID}",
        "状态：callback 测试",
        "未调用真实 Provider",
        "未生成图片",
        "不包含 token、本地路径、traceback",
    ]
)

SENSITIVE_MARKERS = [
    "api_key",
    "secret",
    "authorization",
    "bearer",
    "provider_key",
    "provider key",
    "raw_response",
    "raw provider",
    "traceback",
    "stack trace",
    "c:\\",
    "/home/",
    "/users/",
]

REDACTED_KEYS = {
    "authorization",
    "tenant_access_token",
    "app_secret",
    "token",
    "headers",
    "raw_response",
    "raw_request",
    "provider_response",
}


def _scan_for_unapproved_sensitive_text(label: str, value: Any) -> None:
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    text = text.replace("不包含 token、本地路径、traceback", "")
    lowered = text.lower()
    for marker in SENSITIVE_MARKERS:
        if marker in lowered:
            raise RuntimeError(f"{label} contains disallowed sensitive marker: {marker}")
    if "token" in lowered:
        raise RuntimeError(f"{label} contains disallowed sensitive marker: token")


def _sanitize_api_result(value: Any) -> Any:
    if isinstance(value, dict):
        sanitized: dict[str, Any] = {}
        for key, item in value.items():
            lowered_key = str(key).lower()
            if lowered_key in REDACTED_KEYS or "token" in lowered_key or "secret" in lowered_key:
                sanitized[str(key)] = "[redacted]"
            elif lowered_key in {"chat_id", "open_id", "receive_id"}:
                sanitized[str(key)] = "[redacted]"
            else:
                sanitized[str(key)] = _sanitize_api_result(item)
        return sanitized
    if isinstance(value, list):
        return [_sanitize_api_result(item) for item in value]
    if isinstance(value, str):
        text = value
        for marker in ["Bearer ", "Authorization", "tenant_access_token"]:
            text = text.replace(marker, "[redacted]")
        return text
    return value


def main() -> int:
    _scan_for_unapproved_sensitive_text("phase20e1_smoke_message", SMOKE_MESSAGE)

    try:
        api_result = send_feishu_text(text=SMOKE_MESSAGE)
        sent = True
        error = None
    except Exception as exc:  # pragma: no cover - exercised only on real integration failure.
        api_result = {"error_type": exc.__class__.__name__, "message": str(exc)}
        sent = False
        error = str(exc)

    sanitized_result = _sanitize_api_result(api_result)
    _scan_for_unapproved_sensitive_text("phase20e1_api_result", sanitized_result)

    report = {
        "phase": "20E-1",
        "task_id": TASK_ID,
        "sent_real_feishu_callback": sent,
        "real_provider_call": False,
        "real_image_generated": False,
        "sensitive_leak_detected": False,
        "feishu_api_result": sanitized_result,
    }
    if error:
        report["safe_error"] = _sanitize_api_result(str(error))[:240]

    _scan_for_unapproved_sensitive_text("phase20e1_report", report)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if sent else 1


if __name__ == "__main__":
    raise SystemExit(main())
