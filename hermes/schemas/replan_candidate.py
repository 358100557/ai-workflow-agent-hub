from __future__ import annotations

import uuid
from typing import Any

from hermes.schemas.task_request import now_iso, sanitize_for_storage


REPLAN_CANDIDATE_TYPES = {"retry_step", "replan_step", "stop_task", "ignore_failure"}
REPLAN_CANDIDATE_STATUSES = {"proposed", "selected", "dismissed", "blocked", "superseded"}
PHASE6_MUTABLE_STATUSES = {"proposed", "selected", "dismissed"}
REPLAN_CANDIDATE_RISK_LEVELS = {"low", "medium", "high", "unknown"}
EXECUTION_STATUSES = {"executing", "executed", "failed"}

PHASE6_ALLOWED_STATUS_TRANSITIONS = {
    "proposed": {"selected", "dismissed"},
    "selected": {"dismissed"},
}

REPLAN_CANDIDATE_REQUIRED_FIELDS = [
    "candidate_id",
    "source_review_id",
    "source_decision_id",
    "task_id",
    "trace_id",
    "plan_id",
    "step_id",
    "type",
    "status",
    "title",
    "summary",
    "reason",
    "risk_level",
    "expected_action",
    "created_at",
    "updated_at",
    "metadata",
]

_TYPE_DEFAULTS = {
    "retry_step": {
        "title": "Retry failed step",
        "summary": "Candidate records a future retry for the failed step.",
        "risk_level": "medium",
        "expected_action": "retry this failed step",
    },
    "replan_step": {
        "title": "Replan failed step",
        "summary": "Candidate records a future replan for the failed step.",
        "risk_level": "high",
        "expected_action": "generate a new plan for this step",
    },
    "stop_task": {
        "title": "Stop task",
        "summary": "Candidate records a future stop for the current task.",
        "risk_level": "high",
        "expected_action": "stop current task",
    },
    "ignore_failure": {
        "title": "Ignore failure",
        "summary": "Candidate records a future ignore action for this failure.",
        "risk_level": "low",
        "expected_action": "ignore this failure and continue review flow",
    },
}

_ACTION_TYPE_MAP = {
    "ignore": "ignore_failure",
    "request_retry": "retry_step",
    "request_replan": "replan_step",
    "stop": "stop_task",
}


def generate_replan_candidate_id(timestamp: str | None = None) -> str:
    now = timestamp or now_iso()
    safe_now = now.replace(":", "").replace("-", "").replace("+", "_")
    return f"candidate_{safe_now}_{uuid.uuid4().hex[:6]}"


def _stable_replan_candidate_id(*parts: Any) -> str:
    seed = "|".join(str(part or "").strip() for part in parts)
    if not seed.replace("|", ""):
        return generate_replan_candidate_id()
    return f"candidate_{uuid.uuid5(uuid.NAMESPACE_URL, seed).hex[:12]}"


def _objects_by_id(items: list[dict[str, Any]], field: str) -> dict[str, dict[str, Any]]:
    result: dict[str, dict[str, Any]] = {}
    for item in items:
        if not isinstance(item, dict):
            continue
        item_id = str(item.get(field) or "").strip()
        if item_id:
            result[item_id] = item
    return result


def _dict_list(value: Any) -> list[dict[str, Any]]:
    if not isinstance(value, list):
        return []
    return [item for item in value if isinstance(item, dict)]


def _context_value(context: Any, field: str) -> Any:
    if isinstance(context, dict):
        return context.get(field)
    return getattr(context, field, None)


def _source_records(
    *,
    context: Any | None = None,
    failure_reviews: list[dict[str, Any]] | None = None,
    human_decision_log: list[dict[str, Any]] | None = None,
) -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]]]:
    reviews = _dict_list(failure_reviews)
    decisions = _dict_list(human_decision_log)
    if context is not None:
        reviews.extend(_dict_list(_context_value(context, "failure_reviews")))
        decisions.extend(_dict_list(_context_value(context, "human_decision_log")))
    return _objects_by_id(reviews, "review_id"), _objects_by_id(decisions, "decision_id")


def _first_text(*values: Any) -> str:
    for value in values:
        text = str(value or "").strip()
        if text:
            return text
    return ""


def _candidate_type(candidate: dict[str, Any], decision: dict[str, Any]) -> str:
    existing = str(candidate.get("type") or "").strip()
    if existing:
        return existing
    action = str(
        candidate.get("human_action")
        or candidate.get("action")
        or (candidate.get("metadata") or {}).get("human_action")
        or (candidate.get("metadata") or {}).get("action")
        or decision.get("action")
        or ""
    ).strip()
    return _ACTION_TYPE_MAP.get(action, "replan_step")


def _default_for(candidate_type: str, key: str, fallback: str = "") -> str:
    defaults = _TYPE_DEFAULTS.get(candidate_type) or _TYPE_DEFAULTS["replan_step"]
    return str(defaults.get(key) or fallback)


def normalize_replan_candidate(
    candidate: dict[str, Any],
    *,
    context: Any | None = None,
    failure_reviews: list[dict[str, Any]] | None = None,
    human_decision_log: list[dict[str, Any]] | None = None,
    timestamp: str | None = None,
) -> dict[str, Any]:
    raw = dict(candidate or {})
    metadata = raw.get("metadata") if isinstance(raw.get("metadata"), dict) else {}
    metadata = dict(metadata)
    reviews_by_id, decisions_by_id = _source_records(
        context=context,
        failure_reviews=failure_reviews,
        human_decision_log=human_decision_log,
    )

    source_review_id = _first_text(raw.get("source_review_id"), metadata.get("source_review_id"), metadata.get("review_id"))
    source_decision_id = _first_text(
        raw.get("source_decision_id"),
        metadata.get("source_decision_id"),
        metadata.get("decision_id"),
        metadata.get("human_decision_id"),
    )
    decision = decisions_by_id.get(source_decision_id, {})
    if not source_review_id:
        source_review_id = _first_text(decision.get("review_id"))
    review = reviews_by_id.get(source_review_id, {})

    now = timestamp or now_iso()
    created_at = _first_text(raw.get("created_at"), now)
    candidate_type = _candidate_type(raw, decision)
    status = _first_text(raw.get("status"), "proposed")

    task_id = _first_text(raw.get("task_id"), review.get("task_id"), decision.get("task_id"), _context_value(context, "task_id"))
    trace_id = _first_text(raw.get("trace_id"), review.get("trace_id"), decision.get("trace_id"), _context_value(context, "trace_id"))
    plan_id = _first_text(raw.get("plan_id"), review.get("plan_id"), decision.get("plan_id"))
    step_id = _first_text(raw.get("step_id"), review.get("step_id"), decision.get("step_id"))
    human_action = _first_text(raw.get("human_action"), raw.get("action"), metadata.get("human_action"), metadata.get("action"), decision.get("action"))
    candidate_id = _first_text(raw.get("candidate_id"))
    if not candidate_id:
        candidate_id = _stable_replan_candidate_id(task_id, source_review_id, source_decision_id, candidate_type, step_id, created_at)

    normalized = {
        **raw,
        "candidate_id": candidate_id,
        "source_review_id": source_review_id,
        "source_decision_id": source_decision_id,
        "task_id": task_id,
        "trace_id": trace_id,
        "plan_id": plan_id,
        "step_id": step_id,
        "type": candidate_type,
        "status": status,
        "title": _first_text(raw.get("title"), _default_for(candidate_type, "title")),
        "summary": _first_text(raw.get("summary"), _default_for(candidate_type, "summary")),
        "reason": _first_text(raw.get("reason"), decision.get("reason"), review.get("reason"), review.get("error")),
        "risk_level": _first_text(raw.get("risk_level"), _default_for(candidate_type, "risk_level", "unknown")),
        "expected_action": _first_text(raw.get("expected_action"), _default_for(candidate_type, "expected_action")),
        "created_at": created_at,
        "updated_at": _first_text(raw.get("updated_at"), created_at),
    }

    default_metadata = {
        "original_error": _first_text(metadata.get("original_error"), review.get("error")),
        "error_type": _first_text(metadata.get("error_type"), review.get("error_type")),
        "review_decision": _first_text(metadata.get("review_decision"), review.get("decision")),
        "review_status": _first_text(metadata.get("review_status"), review.get("status")),
        "human_action": human_action,
        "operator": _first_text(metadata.get("operator"), decision.get("operator")),
        "source": _first_text(metadata.get("source"), "human_review_action" if source_decision_id else "replan_candidate"),
        "phase": _first_text(metadata.get("phase"), "v2.1_phase6"),
        "notes": _first_text(metadata.get("notes")),
        "decision_reason": _first_text(metadata.get("decision_reason"), decision.get("reason")),
        "execution_performed": bool(metadata.get("execution_performed", False)),
    }
    review_snapshot = metadata.get("original_review_snapshot") or metadata.get("review_snapshot")
    if not review_snapshot and isinstance((decision.get("metadata") or {}).get("review_snapshot"), dict):
        review_snapshot = (decision.get("metadata") or {}).get("review_snapshot")
    if not review_snapshot and review:
        review_snapshot = review
    default_metadata["original_review_snapshot"] = sanitize_for_storage(review_snapshot or {})

    merged_metadata = {**default_metadata, **metadata}
    missing_sources: list[str] = []
    if source_review_id and source_review_id not in reviews_by_id:
        missing_sources.append("source_review_id")
    if source_decision_id and source_decision_id not in decisions_by_id:
        missing_sources.append("source_decision_id")
    if not source_review_id:
        missing_sources.append("source_review_id")
    if not source_decision_id:
        missing_sources.append("source_decision_id")
    if missing_sources:
        merged_metadata["missing_source"] = True
        merged_metadata["orphaned"] = True
        merged_metadata["missing_source_fields"] = sorted(set(missing_sources))
    else:
        merged_metadata.setdefault("missing_source", False)
        merged_metadata.setdefault("orphaned", False)

    normalized["metadata"] = sanitize_for_storage(merged_metadata)
    return sanitize_for_storage(normalized)


def build_replan_candidate(
    *,
    context: Any,
    review: dict[str, Any],
    decision_log: dict[str, Any],
    candidate_type: str,
    action: str,
) -> dict[str, Any]:
    now = now_iso()
    return normalize_replan_candidate(
        {
            "candidate_id": generate_replan_candidate_id(now),
            "source_review_id": str(review.get("review_id") or ""),
            "source_decision_id": str(decision_log.get("decision_id") or ""),
            "task_id": str(_context_value(context, "task_id") or ""),
            "trace_id": str(review.get("trace_id") or _context_value(context, "trace_id") or ""),
            "plan_id": str(review.get("plan_id") or ""),
            "step_id": str(review.get("step_id") or ""),
            "type": candidate_type,
            "status": "proposed",
            "reason": str(decision_log.get("reason") or review.get("reason") or review.get("error") or ""),
            "summary": f"Human action requested {action}; candidate recorded only, with no execution in Phase 6.",
            "created_at": now,
            "updated_at": now,
            "metadata": {
                "human_action": action,
                "action": action,
                "operator": str(decision_log.get("operator") or ""),
                "decision_id": str(decision_log.get("decision_id") or ""),
                "review_status": str(review.get("status") or ""),
                "review_decision": str(review.get("decision") or ""),
                "decision_reason": str(decision_log.get("reason") or ""),
                "source": "human_review_action",
                "phase": "v2.1_phase6",
                "execution_performed": False,
            },
        },
        context=context,
    )


def validate_replan_candidate_status_transition(current_status: str, next_status: str) -> None:
    current = str(current_status or "").strip()
    target = str(next_status or "").strip()
    if target in EXECUTION_STATUSES:
        raise ValueError(f"execution status is not allowed in Phase 6: {target}")
    if target not in PHASE6_MUTABLE_STATUSES:
        raise ValueError(f"unsupported Phase 6 candidate status: {target}")
    if current == target:
        raise ValueError(f"candidate already has status: {target}")
    allowed = PHASE6_ALLOWED_STATUS_TRANSITIONS.get(current, set())
    if target not in allowed:
        raise ValueError(f"unsupported Phase 6 candidate status transition: {current} -> {target}")


def summarize_replan_candidates(candidates: list[dict[str, Any]]) -> dict[str, Any]:
    by_status: dict[str, int] = {}
    by_type: dict[str, int] = {}
    items = [item for item in candidates if isinstance(item, dict)]
    for item in items:
        status = str(item.get("status") or "unknown")
        candidate_type = str(item.get("type") or "unknown")
        by_status[status] = by_status.get(status, 0) + 1
        by_type[candidate_type] = by_type.get(candidate_type, 0) + 1
    return {
        "total": len(items),
        "by_status": by_status,
        "by_type": by_type,
        "selected_count": by_status.get("selected", 0),
        "proposed_count": by_status.get("proposed", 0),
        "dismissed_count": by_status.get("dismissed", 0),
    }
