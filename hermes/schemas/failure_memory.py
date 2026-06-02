from __future__ import annotations

import uuid
from typing import Any

from pydantic import BaseModel, Field

from hermes.schemas.task_request import now_iso, sanitize_for_storage


FAILURE_MEMORY_MAX_ENTRIES = 5
FAILURE_MEMORY_REQUIRED_FIELDS = [
    "memory_id",
    "source_task_id",
    "source_review_id",
    "source_decision_id",
    "source_candidate_id",
    "source_preview_id",
    "trace_id",
    "plan_id",
    "step_id",
    "error_type",
    "error_severity",
    "error_summary",
    "failure_reason",
    "candidate_action_type",
    "candidate_risk",
    "candidate_status",
    "apply_preview_status",
    "human_decision",
    "final_handling_status",
    "notes",
    "created_at",
    "updated_at",
    "metadata",
]


def generate_failure_memory_id(timestamp: str | None = None) -> str:
    now = timestamp or now_iso()
    safe_now = now.replace(":", "").replace("-", "").replace("+", "_")
    return f"failure_memory_{safe_now}_{uuid.uuid4().hex[:6]}"


def _context_value(context: Any, field: str) -> Any:
    if isinstance(context, dict):
        return context.get(field)
    return getattr(context, field, None)


def _dict(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _first_text(*values: Any) -> str:
    for value in values:
        text = str(value or "").strip()
        if text:
            return text
    return ""


def _short_text(value: Any, limit: int = 1000) -> str:
    text = _first_text(value)
    if len(text) > limit:
        return text[:limit] + "...[truncated]"
    return text


def normalize_failure_memory_entry(
    entry: dict[str, Any],
    *,
    existing: dict[str, Any] | None = None,
    timestamp: str | None = None,
) -> dict[str, Any]:
    raw = dict(entry or {})
    previous = existing if isinstance(existing, dict) else {}
    metadata = raw.get("metadata") if isinstance(raw.get("metadata"), dict) else {}
    previous_metadata = previous.get("metadata") if isinstance(previous.get("metadata"), dict) else {}
    now = timestamp or now_iso()
    created_at = _first_text(raw.get("created_at"), previous.get("created_at"), now)

    normalized = {
        **raw,
        "memory_id": _first_text(raw.get("memory_id"), previous.get("memory_id"), generate_failure_memory_id(created_at)),
        "source_task_id": _first_text(raw.get("source_task_id"), raw.get("task_id"), previous.get("source_task_id")),
        "source_review_id": _first_text(raw.get("source_review_id"), raw.get("review_id"), previous.get("source_review_id")),
        "source_decision_id": _first_text(raw.get("source_decision_id"), raw.get("decision_id"), previous.get("source_decision_id")),
        "source_candidate_id": _first_text(raw.get("source_candidate_id"), raw.get("candidate_id"), previous.get("source_candidate_id")),
        "source_preview_id": _first_text(raw.get("source_preview_id"), raw.get("preview_id"), previous.get("source_preview_id")),
        "trace_id": _first_text(raw.get("trace_id"), previous.get("trace_id")),
        "plan_id": _first_text(raw.get("plan_id"), previous.get("plan_id")),
        "step_id": _first_text(raw.get("step_id"), previous.get("step_id")),
        "error_type": _first_text(raw.get("error_type"), previous.get("error_type"), "unknown_error"),
        "error_severity": _first_text(raw.get("error_severity"), raw.get("severity"), previous.get("error_severity"), "unknown"),
        "error_summary": _short_text(_first_text(raw.get("error_summary"), raw.get("summary"), previous.get("error_summary")), 1000),
        "failure_reason": _short_text(_first_text(raw.get("failure_reason"), raw.get("reason"), previous.get("failure_reason")), 1000),
        "candidate_action_type": _first_text(
            raw.get("candidate_action_type"),
            raw.get("action_type"),
            raw.get("type"),
            previous.get("candidate_action_type"),
        ),
        "candidate_risk": _first_text(raw.get("candidate_risk"), raw.get("risk"), raw.get("risk_level"), previous.get("candidate_risk"), "unknown"),
        "candidate_status": _first_text(raw.get("candidate_status"), previous.get("candidate_status")),
        "apply_preview_status": _first_text(raw.get("apply_preview_status"), raw.get("preview_status"), previous.get("apply_preview_status")),
        "human_decision": _first_text(raw.get("human_decision"), raw.get("action"), previous.get("human_decision")),
        "final_handling_status": _first_text(raw.get("final_handling_status"), previous.get("final_handling_status")),
        "notes": _short_text(_first_text(raw.get("notes"), previous.get("notes")), 1000),
        "created_at": created_at,
        "updated_at": _first_text(raw.get("updated_at"), now),
        "metadata": sanitize_for_storage(
            {
                "phase": "v2.1_phase8",
                "source": "failure_memory",
                "memory_only": True,
                "execution_performed": False,
                **previous_metadata,
                **metadata,
            }
        ),
    }
    if not normalized["final_handling_status"]:
        normalized["final_handling_status"] = _first_text(
            normalized["apply_preview_status"],
            normalized["candidate_status"],
            normalized["human_decision"],
            "recorded",
        )
    return sanitize_for_storage(normalized)


class FailureMemoryEntry(BaseModel):
    memory_id: str = Field(default_factory=generate_failure_memory_id)
    source_task_id: str = ""
    source_review_id: str = ""
    source_decision_id: str = ""
    source_candidate_id: str = ""
    source_preview_id: str = ""
    trace_id: str = ""
    plan_id: str = ""
    step_id: str = ""
    error_type: str = "unknown_error"
    error_severity: str = "unknown"
    error_summary: str = ""
    failure_reason: str = ""
    candidate_action_type: str = ""
    candidate_risk: str = "unknown"
    candidate_status: str = ""
    apply_preview_status: str = ""
    human_decision: str = ""
    final_handling_status: str = "recorded"
    notes: str = ""
    created_at: str = Field(default_factory=now_iso)
    updated_at: str = Field(default_factory=now_iso)
    metadata: dict[str, Any] = Field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return normalize_failure_memory_entry(self.dict())


def build_failure_memory_entry(
    *,
    context: Any | None = None,
    review: dict[str, Any] | None = None,
    decision: dict[str, Any] | None = None,
    candidate: dict[str, Any] | None = None,
    preview: dict[str, Any] | None = None,
    base: dict[str, Any] | None = None,
    notes: str = "",
    final_handling_status: str = "",
) -> dict[str, Any]:
    raw = dict(base or {})
    review_payload = _dict(review)
    decision_payload = _dict(decision)
    candidate_payload = _dict(candidate)
    preview_payload = _dict(preview)
    candidate_metadata = _dict(candidate_payload.get("metadata"))
    preview_metadata = _dict(preview_payload.get("metadata"))
    decision_metadata = _dict(decision_payload.get("metadata"))
    review_metadata = _dict(review_payload.get("metadata"))
    review_snapshot = _dict(candidate_metadata.get("original_review_snapshot")) or _dict(decision_metadata.get("review_snapshot"))

    error_type = _first_text(
        raw.get("error_type"),
        review_payload.get("error_type"),
        review_snapshot.get("error_type"),
        preview_metadata.get("error_type"),
        candidate_metadata.get("error_type"),
        "unknown_error",
    )
    error_text = _first_text(review_payload.get("error"), review_snapshot.get("error"), candidate_metadata.get("original_error"), preview_metadata.get("original_error"))
    source_review_id = _first_text(raw.get("source_review_id"), preview_payload.get("source_review_id"), candidate_payload.get("source_review_id"), review_payload.get("review_id"))
    source_decision_id = _first_text(
        raw.get("source_decision_id"),
        preview_payload.get("source_decision_id"),
        candidate_payload.get("source_decision_id"),
        decision_payload.get("decision_id"),
    )
    entry = {
        **raw,
        "source_task_id": _first_text(
            raw.get("source_task_id"),
            preview_payload.get("source_task_id"),
            candidate_payload.get("task_id"),
            decision_payload.get("task_id"),
            review_payload.get("task_id"),
            _context_value(context, "task_id"),
        ),
        "source_review_id": source_review_id,
        "source_decision_id": source_decision_id,
        "source_candidate_id": _first_text(raw.get("source_candidate_id"), preview_payload.get("candidate_id"), candidate_payload.get("candidate_id")),
        "source_preview_id": _first_text(raw.get("source_preview_id"), preview_payload.get("preview_id")),
        "trace_id": _first_text(raw.get("trace_id"), preview_payload.get("trace_id"), candidate_payload.get("trace_id"), decision_payload.get("trace_id"), review_payload.get("trace_id"), _context_value(context, "trace_id")),
        "plan_id": _first_text(raw.get("plan_id"), preview_payload.get("plan_id"), candidate_payload.get("plan_id"), decision_payload.get("plan_id"), review_payload.get("plan_id")),
        "step_id": _first_text(raw.get("step_id"), preview_payload.get("step_id"), candidate_payload.get("step_id"), decision_payload.get("step_id"), review_payload.get("step_id")),
        "error_type": error_type,
        "error_severity": _first_text(raw.get("error_severity"), review_metadata.get("severity"), review_snapshot.get("severity"), "unknown"),
        "error_summary": _first_text(raw.get("error_summary"), review_payload.get("summary"), review_snapshot.get("summary"), preview_payload.get("summary"), candidate_payload.get("summary"), error_text),
        "failure_reason": _first_text(raw.get("failure_reason"), review_payload.get("reason"), review_snapshot.get("reason"), candidate_payload.get("reason"), decision_payload.get("reason"), error_text),
        "candidate_action_type": _first_text(raw.get("candidate_action_type"), preview_payload.get("action_type"), candidate_payload.get("type")),
        "candidate_risk": _first_text(raw.get("candidate_risk"), preview_payload.get("risk"), candidate_payload.get("risk_level"), "unknown"),
        "candidate_status": _first_text(raw.get("candidate_status"), candidate_payload.get("status"), preview_metadata.get("candidate_status")),
        "apply_preview_status": _first_text(raw.get("apply_preview_status"), preview_payload.get("status")),
        "human_decision": _first_text(
            raw.get("human_decision"),
            decision_payload.get("action"),
            candidate_metadata.get("human_action"),
            review_metadata.get("human_action"),
            review_payload.get("decision"),
        ),
        "final_handling_status": _first_text(
            final_handling_status,
            raw.get("final_handling_status"),
            preview_payload.get("status"),
            candidate_payload.get("status"),
            review_payload.get("status"),
            decision_payload.get("action"),
            "recorded",
        ),
        "notes": _first_text(notes, raw.get("notes"), decision_payload.get("reason"), preview_metadata.get("reason"), candidate_metadata.get("notes")),
        "metadata": {
            "phase": "v2.1_phase8",
            "source": "failure_memory",
            "memory_only": True,
            "execution_performed": False,
            "source_review_status": _first_text(review_payload.get("status"), review_snapshot.get("status")),
            "source_review_decision": _first_text(review_payload.get("decision"), review_snapshot.get("decision")),
            "source_decision_reason": _first_text(decision_payload.get("reason")),
            "source_candidate_title": _first_text(candidate_payload.get("title"), preview_metadata.get("candidate_title")),
            "source_preview_execution_allowed": bool(preview_payload.get("execution_allowed", False)),
            **_dict(raw.get("metadata")),
        },
    }
    return normalize_failure_memory_entry(entry)


def failure_memory_identity_key(entry: dict[str, Any]) -> str:
    item = normalize_failure_memory_entry(entry)
    source_task_id = str(item.get("source_task_id") or "").strip()
    source_review_id = str(item.get("source_review_id") or "").strip()
    if source_task_id and source_review_id:
        return f"review:{source_task_id}:{source_review_id}"
    source_candidate_id = str(item.get("source_candidate_id") or "").strip()
    if source_task_id and source_candidate_id:
        return f"candidate:{source_task_id}:{source_candidate_id}"
    source_preview_id = str(item.get("source_preview_id") or "").strip()
    if source_task_id and source_preview_id:
        return f"preview:{source_task_id}:{source_preview_id}"
    return f"memory:{item.get('memory_id') or generate_failure_memory_id()}"


def score_failure_memory_match(entry: dict[str, Any], query: dict[str, Any]) -> tuple[int, list[str]]:
    item = normalize_failure_memory_entry(entry)
    raw_query = query if isinstance(query, dict) else {}
    score = 0
    reasons: list[str] = []

    def query_text(*fields: str) -> str:
        return _first_text(*(raw_query.get(field) for field in fields))

    field_pairs = [
        ("error_type", "error_type", 4),
        ("step_id", "step_id", 3),
        ("candidate_action_type", "action_type", 2),
        ("candidate_action_type", "candidate_action_type", 2),
        ("human_decision", "human_decision", 1),
    ]
    for entry_field, query_field, weight in field_pairs:
        left = _first_text(item.get(entry_field)).lower()
        right = query_text(query_field).lower()
        if left and right and left == right:
            score += weight
            reasons.append(f"{entry_field} matched")

    searchable = " ".join(
        _first_text(item.get(field)).lower()
        for field in ("error_type", "step_id", "error_summary", "failure_reason", "candidate_action_type", "human_decision")
    )
    keyword_groups = {
        "provider_error": ("provider", "api_error", "model_error"),
        "timeout": ("timeout", "timed out"),
        "validation_error": ("validation", "schema"),
    }
    for query_field, keywords in keyword_groups.items():
        requested = bool(raw_query.get(query_field)) or query_text("error_type").lower() in keywords
        if requested and any(keyword in searchable for keyword in keywords):
            score += 2
            reasons.append(f"{query_field} rule matched")

    return score, reasons
