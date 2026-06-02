from __future__ import annotations

import uuid
from typing import Any

from hermes.schemas.task_request import now_iso, sanitize_for_storage


CANDIDATE_APPLY_PREVIEW_STATUSES = {"preview_created", "approved", "canceled"}
CANDIDATE_APPLY_PREVIEW_TERMINAL_STATUSES = {"approved", "canceled"}
CANDIDATE_APPLY_EXECUTION_STATUSES = {"running", "executed", "failed", "applied", "executing"}

CANDIDATE_APPLY_PREVIEW_REQUIRED_FIELDS = [
    "preview_id",
    "candidate_id",
    "source_task_id",
    "source_review_id",
    "source_decision_id",
    "trace_id",
    "plan_id",
    "step_id",
    "action_type",
    "risk",
    "summary",
    "planned_changes",
    "affected_files",
    "expected_outputs",
    "requires_manual_confirm",
    "execution_allowed",
    "status",
    "created_at",
    "updated_at",
    "metadata",
]

_ACTION_PREVIEW_DEFAULTS = {
    "retry_step": {
        "summary": "Preview only: prepare a future retry for the selected failed step.",
        "planned_changes": [
            "Validate the selected candidate source relationship.",
            "Prepare a future retry request for the failed step.",
            "Require a later manual apply gate before any execution.",
        ],
        "expected_outputs": [
            "A future retry attempt record after a later apply phase.",
            "No task execution is performed by this preview.",
        ],
    },
    "replan_step": {
        "summary": "Preview only: prepare a future replan for the selected failed step.",
        "planned_changes": [
            "Validate the selected candidate source relationship.",
            "Prepare parameters for a future step-level replan.",
            "Require a later manual apply gate before any new plan is generated.",
        ],
        "expected_outputs": [
            "A future replacement plan candidate after a later apply phase.",
            "No LLM or planner execution is performed by this preview.",
        ],
    },
    "stop_task": {
        "summary": "Preview only: prepare a future stop action for the current task.",
        "planned_changes": [
            "Validate the selected candidate source relationship.",
            "Prepare a future task stop decision.",
            "Require a later manual apply gate before task state changes.",
        ],
        "expected_outputs": [
            "A future terminal task status after a later apply phase.",
            "No task state is changed by this preview.",
        ],
    },
    "ignore_failure": {
        "summary": "Preview only: prepare a future ignore action for this failure.",
        "planned_changes": [
            "Validate the selected candidate source relationship.",
            "Prepare a future ignore decision for this failure.",
            "Require a later manual apply gate before review flow changes.",
        ],
        "expected_outputs": [
            "A future ignored failure marker after a later apply phase.",
            "No review flow is advanced by this preview.",
        ],
    },
}


def generate_candidate_apply_preview_id(timestamp: str | None = None) -> str:
    now = timestamp or now_iso()
    safe_now = now.replace(":", "").replace("-", "").replace("+", "_")
    return f"apply_preview_{safe_now}_{uuid.uuid4().hex[:6]}"


def _context_value(context: Any, field: str) -> Any:
    if isinstance(context, dict):
        return context.get(field)
    return getattr(context, field, None)


def _first_text(*values: Any) -> str:
    for value in values:
        text = str(value or "").strip()
        if text:
            return text
    return ""


def _list_text(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    result: list[str] = []
    for item in value:
        text = str(item or "").strip()
        if text:
            result.append(text)
    return result


def _affected_files(context: Any, candidate: dict[str, Any]) -> list[str]:
    files: list[str] = []
    for field in ("related_files", "output_files"):
        files.extend(_list_text(_context_value(context, field)))
    metadata = candidate.get("metadata") if isinstance(candidate.get("metadata"), dict) else {}
    snapshot = metadata.get("original_review_snapshot") if isinstance(metadata.get("original_review_snapshot"), dict) else {}
    for field in ("error_file", "file", "path"):
        text = _first_text(snapshot.get(field), metadata.get(field))
        if text:
            files.append(text)
    return sorted(dict.fromkeys(files))


def build_candidate_apply_preview(
    *,
    context: Any,
    candidate: dict[str, Any],
    operator: str = "local_user",
    reason: str = "",
) -> dict[str, Any]:
    now = now_iso()
    action_type = _first_text(candidate.get("type"), "unknown")
    defaults = _ACTION_PREVIEW_DEFAULTS.get(action_type, _ACTION_PREVIEW_DEFAULTS["replan_step"])
    metadata = candidate.get("metadata") if isinstance(candidate.get("metadata"), dict) else {}
    return sanitize_for_storage(
        {
            "preview_id": generate_candidate_apply_preview_id(now),
            "candidate_id": _first_text(candidate.get("candidate_id")),
            "source_task_id": _first_text(candidate.get("task_id"), _context_value(context, "task_id")),
            "source_review_id": _first_text(candidate.get("source_review_id")),
            "source_decision_id": _first_text(candidate.get("source_decision_id")),
            "trace_id": _first_text(candidate.get("trace_id"), _context_value(context, "trace_id")),
            "plan_id": _first_text(candidate.get("plan_id")),
            "step_id": _first_text(candidate.get("step_id")),
            "action_type": action_type,
            "risk": _first_text(candidate.get("risk_level"), "unknown"),
            "summary": _first_text(candidate.get("summary"), defaults["summary"]),
            "planned_changes": list(defaults["planned_changes"]),
            "affected_files": _affected_files(context, candidate),
            "expected_outputs": list(defaults["expected_outputs"]),
            "requires_manual_confirm": True,
            "execution_allowed": False,
            "status": "preview_created",
            "created_at": now,
            "updated_at": now,
            "metadata": {
                "phase": "v2.1_phase7",
                "source": "candidate_apply_preview",
                "preview_only": True,
                "execution_performed": False,
                "operator": str(operator or "local_user"),
                "reason": str(reason or ""),
                "candidate_status": _first_text(candidate.get("status")),
                "candidate_title": _first_text(candidate.get("title")),
                "candidate_expected_action": _first_text(candidate.get("expected_action")),
                "candidate_reason": _first_text(candidate.get("reason")),
                "original_error": _first_text(metadata.get("original_error")),
                "error_type": _first_text(metadata.get("error_type")),
            },
        }
    )


def normalize_candidate_apply_preview(preview: dict[str, Any]) -> dict[str, Any]:
    raw = dict(preview or {})
    metadata = raw.get("metadata") if isinstance(raw.get("metadata"), dict) else {}
    created_at = _first_text(raw.get("created_at"), now_iso())
    normalized = {
        **raw,
        "preview_id": _first_text(raw.get("preview_id"), generate_candidate_apply_preview_id(created_at)),
        "candidate_id": _first_text(raw.get("candidate_id")),
        "source_task_id": _first_text(raw.get("source_task_id"), raw.get("task_id")),
        "source_review_id": _first_text(raw.get("source_review_id")),
        "source_decision_id": _first_text(raw.get("source_decision_id")),
        "trace_id": _first_text(raw.get("trace_id")),
        "plan_id": _first_text(raw.get("plan_id")),
        "step_id": _first_text(raw.get("step_id")),
        "action_type": _first_text(raw.get("action_type"), raw.get("type"), "unknown"),
        "risk": _first_text(raw.get("risk"), raw.get("risk_level"), "unknown"),
        "summary": _first_text(raw.get("summary"), "Preview only: no execution is allowed in Phase 7."),
        "planned_changes": raw.get("planned_changes") if isinstance(raw.get("planned_changes"), list) else [],
        "affected_files": raw.get("affected_files") if isinstance(raw.get("affected_files"), list) else [],
        "expected_outputs": raw.get("expected_outputs") if isinstance(raw.get("expected_outputs"), list) else [],
        "requires_manual_confirm": bool(raw.get("requires_manual_confirm", True)),
        "execution_allowed": False,
        "status": _first_text(raw.get("status"), "preview_created"),
        "created_at": created_at,
        "updated_at": _first_text(raw.get("updated_at"), created_at),
        "metadata": sanitize_for_storage(
            {
                "phase": "v2.1_phase7",
                "preview_only": True,
                "execution_performed": False,
                **metadata,
            }
        ),
    }
    return sanitize_for_storage(normalized)


def validate_candidate_apply_preview_status_transition(current_status: str, next_status: str) -> None:
    current = str(current_status or "").strip()
    target = str(next_status or "").strip()
    if target in CANDIDATE_APPLY_EXECUTION_STATUSES:
        raise ValueError(f"execution status is not allowed in Phase 7 preview gate: {target}")
    if target not in CANDIDATE_APPLY_PREVIEW_STATUSES:
        raise ValueError(f"unsupported candidate apply preview status: {target}")
    if current == target:
        raise ValueError(f"candidate apply preview already has status: {target}")
    if current in CANDIDATE_APPLY_PREVIEW_TERMINAL_STATUSES:
        raise ValueError(f"candidate apply preview status is terminal: {current}")
    if current != "preview_created" or target not in {"approved", "canceled"}:
        raise ValueError(f"unsupported candidate apply preview status transition: {current} -> {target}")
