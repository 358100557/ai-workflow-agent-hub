from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from hermes.schemas.task_request import now_iso, sanitize_for_storage


PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_TRACE_FILE = PROJECT_ROOT / "logs" / "traces.jsonl"


def _summary(value: Any, limit: int = 500) -> str:
    text = str(value or "")
    if len(text) <= limit:
        return text
    return text[:limit] + "...[truncated]"


def write_trace_event(
    *,
    trace_id: str,
    task_id: str,
    stage: str,
    step_name: str,
    status: str,
    duration_ms: int = 0,
    input_summary: str = "",
    output_summary: str = "",
    error_reason: str | None = None,
    metadata: dict[str, Any] | None = None,
    trace_file: str | Path | None = None,
) -> str:
    path = Path(trace_file) if trace_file is not None else DEFAULT_TRACE_FILE
    if not path.is_absolute():
        path = PROJECT_ROOT / path
    path.parent.mkdir(parents=True, exist_ok=True)
    event = {
        "trace_id": trace_id,
        "task_id": task_id,
        "timestamp": now_iso(),
        "stage": str(stage or ""),
        "step_name": str(step_name or ""),
        "status": str(status or ""),
        "duration_ms": int(duration_ms or 0),
        "input_summary": _summary(input_summary),
        "output_summary": _summary(output_summary),
        "error_reason": _summary(error_reason or ""),
        "metadata": sanitize_for_storage(metadata or {}),
    }
    with path.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(event, ensure_ascii=False) + "\n")
    return str(path)


def safe_write_trace_event(**kwargs: Any) -> str | None:
    try:
        return write_trace_event(**kwargs)
    except Exception as exc:
        print(f"warning: failed to write trace event: {exc}")
        return None

