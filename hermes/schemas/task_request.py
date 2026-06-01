from __future__ import annotations

import secrets
import re
from datetime import datetime
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field, model_validator

from hermes.control.execution_scope import normalize_execution_scope


SENSITIVE_KEY_PARTS = (
    "api_key",
    "apikey",
    "secret",
    "token",
    "password",
    "authorization",
    "credential",
)
SENSITIVE_TEXT_PATTERNS = (
    re.compile(r"(?i)(--?(?:api[-_]?key|secret|token|password)\s+)(\S+)"),
    re.compile(r"(?i)((?:api[-_]?key|secret|token|password|authorization)\s*[:=]\s*)([^,\s}]+)"),
    re.compile(r"(?i)(bearer\s+)([A-Za-z0-9._~+/=-]+)"),
)


def now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def generate_task_id(prefix: str = "task") -> str:
    return f"{prefix}_{datetime.now().strftime('%Y%m%d_%H%M%S')}_{secrets.token_hex(2)}"


def create_task_id(prefix: str = "task") -> str:
    return generate_task_id(prefix=prefix)


def _is_sensitive_key(key: str) -> bool:
    normalized = key.lower().replace("-", "_")
    return any(part in normalized for part in SENSITIVE_KEY_PARTS)


def sanitize_for_storage(value: Any, depth: int = 0) -> Any:
    if depth > 6:
        return str(value)[:200]
    if isinstance(value, dict):
        sanitized: dict[str, Any] = {}
        for key, item in value.items():
            key_text = str(key)
            sanitized[key_text] = "[REDACTED]" if _is_sensitive_key(key_text) else sanitize_for_storage(item, depth + 1)
        return sanitized
    if isinstance(value, list):
        return [sanitize_for_storage(item, depth + 1) for item in value]
    if isinstance(value, tuple):
        return [sanitize_for_storage(item, depth + 1) for item in value]
    if isinstance(value, Path):
        return str(value)
    if isinstance(value, str):
        text = value
        for pattern in SENSITIVE_TEXT_PATTERNS:
            text = pattern.sub(r"\1[REDACTED]", text)
        return text if len(text) <= 4000 else text[:4000] + "...[truncated]"
    return value


def _metadata_source(metadata: dict[str, Any], legacy_task: dict[str, Any]) -> str:
    source = str(metadata.get("source") or legacy_task.get("source") or "").strip()
    created_from = str(metadata.get("created_from") or legacy_task.get("created_by") or "").lower()
    if source:
        return source
    if "feishu" in created_from:
        return "feishu"
    if "console" in created_from:
        return "console"
    return "cli"


def _collect_file_paths(legacy_task: dict[str, Any]) -> list[str]:
    files: list[str] = []
    for key in ("files", "source_images", "reference_images", "assets", "input_images", "input_videos"):
        values = legacy_task.get(key)
        if not isinstance(values, list):
            continue
        for item in values:
            if isinstance(item, dict):
                path = str(item.get("path") or item.get("local_path") or item.get("url") or "").strip()
            else:
                path = str(item or "").strip()
            if path:
                files.append(path)
    inputs = legacy_task.get("inputs")
    if isinstance(inputs, dict):
        for value in inputs.values():
            if isinstance(value, list):
                files.extend(str(item).strip() for item in value if _looks_like_file_path(str(item).strip()))
            elif _looks_like_file_path(str(value or "").strip()):
                files.append(str(value).strip())
    return sorted(dict.fromkeys(files))


def _looks_like_file_path(value: str) -> bool:
    text = str(value or "").strip()
    if not text:
        return False
    suffix = Path(text).suffix.lower()
    return (
        text.startswith(("http://", "https://"))
        or "/" in text
        or "\\" in text
        or suffix in {".jpg", ".jpeg", ".png", ".webp", ".gif", ".mp4", ".mov", ".json", ".txt", ".md"}
    )


def _is_dry_run(legacy_task: dict[str, Any], explicit: bool | None = None) -> bool:
    if explicit is not None:
        return bool(explicit)
    if isinstance(legacy_task.get("dry_run"), bool):
        return bool(legacy_task["dry_run"])
    run_mode = str(legacy_task.get("run_mode") or legacy_task.get("mode") or "").strip().lower()
    if run_mode:
        return run_mode != "real_run"
    if isinstance(legacy_task.get("real_run"), bool):
        return not bool(legacy_task["real_run"])
    return True


class StandardTaskRequest(BaseModel):
    task_id: str = Field(default_factory=generate_task_id)
    source: str = "cli"
    user_id: str | None = None
    raw_input: str = ""
    task_type: str = "unknown"
    preferred_provider: str | None = None
    created_at: str = Field(default_factory=now_iso)
    metadata: dict[str, Any] = Field(default_factory=dict)
    files: list[str] = Field(default_factory=list)
    dry_run: bool = True
    execution_scope: str = "task_default"
    allowed_steps: list[str] = Field(default_factory=list)
    blocked_steps: list[str] = Field(default_factory=list)
    auto_continue: bool = False
    requires_approval: bool = False
    approval_status: str = "not_required"

    @model_validator(mode="after")
    def normalize_control_fields(self) -> "StandardTaskRequest":
        control = normalize_execution_scope(self.raw_input, self.task_type, self.metadata)
        if not str(self.execution_scope or "").strip() or self.execution_scope == "task_default":
            self.execution_scope = str(control["execution_scope"])
        self.allowed_steps = _merge_step_lists(control["allowed_steps"], self.allowed_steps)
        self.blocked_steps = _merge_step_lists(control["blocked_steps"], self.blocked_steps)
        self.auto_continue = bool(self.auto_continue or control["auto_continue"])
        self.requires_approval = bool(self.requires_approval or control["requires_approval"])
        if self.requires_approval and self.approval_status == "not_required":
            self.approval_status = "pending"
        elif self.approval_status == "not_required":
            self.approval_status = str(control["approval_status"])
        if self.approval_status not in {"not_required", "pending", "approved", "rejected"}:
            self.approval_status = "not_required"
        if self.requires_approval and self.approval_status == "not_required":
            self.approval_status = "pending"
        return self

    @classmethod
    def create_task_id(cls, prefix: str = "task") -> str:
        return generate_task_id(prefix=prefix)

    @classmethod
    def generate_task_id(cls, prefix: str = "task") -> str:
        return generate_task_id(prefix=prefix)

    @classmethod
    def from_legacy_task(
        cls,
        legacy_task: dict[str, Any],
        *,
        source: str | None = None,
        task_id: str | None = None,
        task_path: str | Path | None = None,
        task_dir: str | Path | None = None,
        output_dir: str | Path | None = None,
        dry_run: bool | None = None,
    ) -> "StandardTaskRequest":
        task = dict(legacy_task or {})
        metadata = task.get("metadata") if isinstance(task.get("metadata"), dict) else {}
        metadata = dict(metadata)
        video = task.get("video") if isinstance(task.get("video"), dict) else {}

        resolved_task_id = str(
            task_id
            or task.get("task_id")
            or task.get("workflow_id")
            or metadata.get("task_id")
            or ""
        ).strip()
        if not resolved_task_id or resolved_task_id == "auto":
            prefix = "workflow" if str(task.get("task_type") or "") == "workflow_task" else "task"
            resolved_task_id = generate_task_id(prefix=prefix)

        raw_input = str(
            task.get("raw_input")
            or task.get("raw_request")
            or task.get("user_request")
            or task.get("prompt")
            or metadata.get("raw_input")
            or ""
        )
        task_type = str(task.get("task_type") or task.get("type") or "unknown").strip() or "unknown"
        preferred_provider = str(
            task.get("preferred_provider")
            or task.get("provider")
            or metadata.get("provider")
            or video.get("provider")
            or ""
        ).strip() or None

        user_id = str(
            task.get("user_id")
            or metadata.get("user_id")
            or metadata.get("open_id")
            or metadata.get("chat_id")
            or ""
        ).strip() or None

        if task_path is not None:
            metadata.setdefault("legacy_task_path", str(task_path))
        if task_dir is not None:
            metadata.setdefault("task_dir", str(task_dir))
        if output_dir is not None:
            metadata.setdefault("output_dir", str(output_dir))
        if task.get("output_dir"):
            metadata.setdefault("output_dir", str(task.get("output_dir")))
        if task.get("task_dir"):
            metadata.setdefault("task_dir", str(task.get("task_dir")))
        if task.get("status"):
            metadata.setdefault("legacy_status", str(task.get("status")))

        control_source = _extract_control_fields(task, metadata)

        return cls(
            task_id=resolved_task_id,
            source=source or _metadata_source(metadata, task),
            user_id=user_id,
            raw_input=raw_input,
            task_type=task_type,
            preferred_provider=preferred_provider,
            created_at=str(task.get("created_at") or metadata.get("created_at") or now_iso()),
            metadata=sanitize_for_storage(metadata),
            files=_collect_file_paths(task),
            dry_run=_is_dry_run(task, dry_run),
            **control_source,
        )

    def to_dict(self) -> dict[str, Any]:
        return self.dict()


def _merge_step_lists(first: Any, second: Any) -> list[str]:
    merged: list[str] = []
    for value in (first, second):
        if isinstance(value, str):
            candidates = value.split(",")
        elif isinstance(value, list):
            candidates = value
        else:
            candidates = []
        for item in candidates:
            text = str(item or "").strip()
            if text and text not in merged:
                merged.append(text)
    return merged


def _extract_control_fields(task: dict[str, Any], metadata: dict[str, Any]) -> dict[str, Any]:
    values: dict[str, Any] = {}
    sources = [task, metadata]
    for nested_key in ("params", "control", "execution_control"):
        nested = metadata.get(nested_key)
        if isinstance(nested, dict):
            sources.append(nested)
        task_nested = task.get(nested_key)
        if isinstance(task_nested, dict):
            sources.append(task_nested)
    for source in sources:
        if not isinstance(source, dict):
            continue
        for key in ("execution_scope", "allowed_steps", "blocked_steps", "auto_continue", "requires_approval", "approval_status"):
            if key in source and source[key] not in (None, ""):
                values[key] = source[key]
    for key in ("allowed_steps", "blocked_steps"):
        if key in values:
            values[key] = _merge_step_lists(values[key], [])
    return values
