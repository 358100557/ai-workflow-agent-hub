from __future__ import annotations

import uuid
from typing import Any

from pydantic import BaseModel, Field, model_validator

from hermes.schemas.task_request import now_iso, sanitize_for_storage


GOLDEN_MEMORY_STATUSES = {"draft", "approved", "deprecated"}
GOLDEN_MEMORY_CONFIDENCE_DRAFT = {"", "draft"}
GOLDEN_MEMORY_CONFIDENCE_APPROVED = "human_confirmed"
MATCH_LOGICS = {"all", "any"}
MATCH_FIELDS = {"step_id", "error_type", "action_type", "candidate_action_type", "scope", "tags", "human_decision"}
MATCH_OPERATORS = {"equals", "contains", "in"}
SOURCE_TYPES = {"failure_review", "human_review", "apply_preview", "manual"}

GOLDEN_MEMORY_REQUIRED_FIELDS = [
    "id",
    "title",
    "status",
    "problem_pattern",
    "root_cause",
    "recommended_practice",
    "avoid_next_time",
    "tags",
    "scope",
    "match_condition",
    "source_refs",
    "pinned",
    "confidence",
    "human_approved",
    "supersedes_approved_id",
    "created_at",
    "updated_at",
    "approved_at",
    "deprecated_at",
    "deprecated_reason",
]


def generate_golden_memory_id(timestamp: str | None = None) -> str:
    now = timestamp or now_iso()
    safe_now = now.replace(":", "").replace("-", "").replace("+", "_")
    return f"golden_memory_{safe_now}_{uuid.uuid4().hex[:6]}"


def _first_text(*values: Any) -> str:
    for value in values:
        text = str(value or "").strip()
        if text:
            return text
    return ""


def _text_list(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    result: list[str] = []
    for item in value:
        text = str(item or "").strip()
        if text and text not in result:
            result.append(text)
    return result


def normalize_match_condition(value: Any) -> dict[str, Any]:
    raw = value if isinstance(value, dict) else {}
    logic = str(raw.get("logic") or "all").strip()
    if logic not in MATCH_LOGICS:
        raise ValueError(f"unsupported golden memory match_condition logic: {logic}")
    raw_conditions = raw.get("conditions") if isinstance(raw.get("conditions"), list) else []
    conditions: list[dict[str, Any]] = []
    for raw_condition in raw_conditions:
        if not isinstance(raw_condition, dict):
            raise ValueError("golden memory match_condition condition must be an object")
        field = str(raw_condition.get("field") or "").strip()
        operator = str(raw_condition.get("operator") or "").strip()
        if field not in MATCH_FIELDS:
            raise ValueError(f"unsupported golden memory match field: {field}")
        if operator not in MATCH_OPERATORS:
            raise ValueError(f"unsupported golden memory match operator: {operator}")
        value_payload = raw_condition.get("value")
        if isinstance(value_payload, list):
            value_payload = _text_list(value_payload)
            if not value_payload:
                raise ValueError("golden memory match value list must not be empty")
        else:
            value_payload = str(value_payload or "").strip()
            if not value_payload:
                raise ValueError("golden memory match value must not be empty")
        conditions.append({"field": field, "operator": operator, "value": value_payload})
    return {"logic": logic, "conditions": conditions}


def normalize_source_ref(value: Any) -> dict[str, str]:
    raw = value if isinstance(value, dict) else {}
    source_type = str(raw.get("source_type") or "").strip()
    if source_type not in SOURCE_TYPES:
        raise ValueError(f"unsupported golden memory source_type: {source_type}")
    source_task_id = str(raw.get("source_task_id") or "").strip()
    source_review_id = str(raw.get("source_review_id") or "").strip()
    if not source_task_id:
        raise ValueError("golden memory source_ref.source_task_id is required")
    if not source_review_id:
        raise ValueError("golden memory source_ref.source_review_id is required")
    return {
        "source_task_id": source_task_id,
        "source_review_id": source_review_id,
        "source_failure_memory_id": str(raw.get("source_failure_memory_id") or "").strip(),
        "source_type": source_type,
    }


def normalize_source_refs(value: Any) -> list[dict[str, str]]:
    raw_refs = value if isinstance(value, list) else []
    refs = [normalize_source_ref(item) for item in raw_refs]
    if not refs:
        raise ValueError("golden memory source_refs must contain at least one source")
    return refs


class GoldenMemoryEntry(BaseModel):
    id: str = Field(default_factory=generate_golden_memory_id)
    title: str
    status: str = "draft"
    problem_pattern: str
    root_cause: str
    recommended_practice: str
    avoid_next_time: str = ""
    tags: list[str] = Field(default_factory=list)
    scope: str = "global"
    match_condition: dict[str, Any] = Field(default_factory=lambda: {"logic": "all", "conditions": []})
    source_refs: list[dict[str, Any]]
    pinned: bool = False
    confidence: str | None = "draft"
    human_approved: bool = False
    supersedes_approved_id: str | None = None
    created_at: str = Field(default_factory=now_iso)
    updated_at: str = Field(default_factory=now_iso)
    approved_at: str | None = None
    deprecated_at: str | None = None
    deprecated_reason: str | None = None

    @model_validator(mode="after")
    def validate_entry(self) -> "GoldenMemoryEntry":
        self.status = str(self.status or "draft").strip()
        if self.status not in GOLDEN_MEMORY_STATUSES:
            raise ValueError(f"unsupported golden memory status: {self.status}")
        self.title = _first_text(self.title)
        self.problem_pattern = _first_text(self.problem_pattern)
        self.root_cause = _first_text(self.root_cause)
        self.recommended_practice = _first_text(self.recommended_practice)
        self.avoid_next_time = _first_text(self.avoid_next_time)
        self.scope = _first_text(self.scope, "global")
        if not self.title:
            raise ValueError("golden memory title is required")
        if not self.problem_pattern:
            raise ValueError("golden memory problem_pattern is required")
        if not self.root_cause:
            raise ValueError("golden memory root_cause is required")
        if not self.recommended_practice:
            raise ValueError("golden memory recommended_practice is required")
        self.tags = _text_list(self.tags)
        self.match_condition = normalize_match_condition(self.match_condition)
        self.source_refs = normalize_source_refs(self.source_refs)
        self.confidence = str(self.confidence or "").strip()
        if self.status == "draft":
            if bool(self.human_approved):
                raise ValueError("draft golden memory must not be human_approved")
            if self.confidence not in GOLDEN_MEMORY_CONFIDENCE_DRAFT:
                raise ValueError("draft golden memory confidence must be empty or draft")
            self.confidence = self.confidence or "draft"
        if self.status == "approved":
            if not bool(self.human_approved):
                raise ValueError("approved golden memory must be human_approved")
            if self.confidence != GOLDEN_MEMORY_CONFIDENCE_APPROVED:
                raise ValueError("approved golden memory confidence must be human_confirmed")
            if not self.approved_at:
                raise ValueError("approved golden memory approved_at is required")
        if self.status == "deprecated":
            if not self.deprecated_at:
                raise ValueError("deprecated golden memory deprecated_at is required")
            if not _first_text(self.deprecated_reason):
                raise ValueError("deprecated golden memory deprecated_reason is required")
        return self

    def to_dict(self) -> dict[str, Any]:
        return sanitize_for_storage(self.model_dump())


def normalize_golden_memory_entry(entry: dict[str, Any]) -> dict[str, Any]:
    raw = dict(entry or {})
    timestamp = now_iso()
    created_at = _first_text(raw.get("created_at"), timestamp)
    payload = {
        **raw,
        "id": _first_text(raw.get("id"), generate_golden_memory_id(created_at)),
        "status": _first_text(raw.get("status"), "draft"),
        "tags": raw.get("tags") if isinstance(raw.get("tags"), list) else [],
        "pinned": bool(raw.get("pinned", False)),
        "confidence": _first_text(raw.get("confidence"), "draft"),
        "human_approved": bool(raw.get("human_approved", False)),
        "supersedes_approved_id": _first_text(raw.get("supersedes_approved_id")) or None,
        "created_at": created_at,
        "updated_at": _first_text(raw.get("updated_at"), created_at),
        "approved_at": _first_text(raw.get("approved_at")) or None,
        "deprecated_at": _first_text(raw.get("deprecated_at")) or None,
        "deprecated_reason": _first_text(raw.get("deprecated_reason")) or None,
    }
    return GoldenMemoryEntry(**payload).to_dict()


def source_ref_key(source_ref: dict[str, Any]) -> str:
    item = normalize_source_ref(source_ref)
    return f"{item['source_task_id']}|{item['source_review_id']}|{item['source_type']}"


def source_ref_keys(source_refs: list[dict[str, Any]]) -> set[str]:
    return {source_ref_key(item) for item in normalize_source_refs(source_refs)}
