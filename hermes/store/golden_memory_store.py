from __future__ import annotations

import json
import os
import threading
import uuid
from pathlib import Path
from typing import Any

from hermes.schemas.golden_memory import (
    GOLDEN_MEMORY_CONFIDENCE_APPROVED,
    normalize_golden_memory_entry,
    source_ref_keys,
)
from hermes.schemas.task_request import now_iso, sanitize_for_storage


PROJECT_ROOT = Path(__file__).resolve().parents[2]
GOLDEN_MEMORY_SCHEMA_VERSION = "1.0"
APPROVED_GOLDEN_MEMORY_LIMIT = 20


def _atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    with temp_path.open("w", encoding="utf-8") as handle:
        json.dump(sanitize_for_storage(payload), handle, ensure_ascii=False, indent=2)
        handle.flush()
        os.fsync(handle.fileno())
    temp_path.replace(path)


def _load_json_file(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError(f"golden memory store JSON must be an object: {path}")
    return payload


class GoldenMemoryStore:
    _locks_guard = threading.Lock()
    _locks: dict[str, threading.RLock] = {}

    def __init__(self, store_path: str | Path | None = None, *, project_root: str | Path | None = None) -> None:
        self.project_root = Path(project_root) if project_root is not None else PROJECT_ROOT
        self.path = Path(store_path) if store_path is not None else self.project_root / "data" / "golden_memory.json"
        if not self.path.is_absolute():
            self.path = self.project_root / self.path
        self._lock = self._lock_for(self.path)

    @classmethod
    def _lock_for(cls, path: Path) -> threading.RLock:
        key = str(path.resolve())
        with cls._locks_guard:
            lock = cls._locks.get(key)
            if lock is None:
                lock = threading.RLock()
                cls._locks[key] = lock
            return lock

    def _empty_payload(self) -> dict[str, Any]:
        return {"schema_version": GOLDEN_MEMORY_SCHEMA_VERSION, "entries": []}

    def _load_payload(self) -> dict[str, Any]:
        if not self.path.is_file():
            return self._empty_payload()
        payload = _load_json_file(self.path)
        entries = payload.get("entries") if isinstance(payload.get("entries"), list) else []
        return {
            "schema_version": str(payload.get("schema_version") or GOLDEN_MEMORY_SCHEMA_VERSION),
            "entries": [
                normalize_golden_memory_entry(item)
                for item in entries
                if isinstance(item, dict)
            ],
        }

    def _write_entries(self, entries: list[dict[str, Any]]) -> None:
        normalized_entries = [
            normalize_golden_memory_entry(item)
            for item in entries
            if isinstance(item, dict)
        ]
        with self._lock:
            _atomic_write_json(
                self.path,
                {
                    "schema_version": GOLDEN_MEMORY_SCHEMA_VERSION,
                    "entries": normalized_entries,
                },
            )

    def _read_entries(self) -> list[dict[str, Any]]:
        return list(self._load_payload()["entries"])

    def list_memories(self, *, status: str | None = None) -> list[dict[str, Any]]:
        entries = self._read_entries()
        status_text = str(status or "").strip()
        if status_text:
            entries = [item for item in entries if str(item.get("status") or "") == status_text]
        return entries

    def get_memory(self, gm_id: str) -> dict[str, Any]:
        gm_id_text = str(gm_id or "").strip()
        for item in self._read_entries():
            if str(item.get("id") or "") == gm_id_text:
                return item
        raise ValueError(f"golden_memory_not_found: id={gm_id_text or '-'}")

    def create_draft(self, draft: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            entries = self._read_entries()
            payload = self._draft_payload(draft)
            draft_keys = source_ref_keys(payload["source_refs"])
            existing_draft = self._find_by_source_keys(entries, draft_keys, status="draft")
            approved_sources = self._find_all_by_source_keys(entries, draft_keys, status="approved")
            latest_approved = approved_sources[-1] if approved_sources else None
            if latest_approved and not payload.get("supersedes_approved_id"):
                payload["supersedes_approved_id"] = str(latest_approved.get("id") or "")
            if approved_sources and payload.get("supersedes_approved_id"):
                approved_ids = {str(item.get("id") or "") for item in approved_sources}
                if str(payload.get("supersedes_approved_id") or "") not in approved_ids:
                    raise ValueError(f"golden_memory_supersedes_must_reference_existing_approved: {payload.get('supersedes_approved_id')}")

            if existing_draft is not None:
                updated = normalize_golden_memory_entry(
                    {
                        **existing_draft,
                        **payload,
                        "id": existing_draft["id"],
                        "status": "draft",
                        "human_approved": False,
                        "confidence": "draft",
                        "created_at": existing_draft["created_at"],
                        "updated_at": now_iso(),
                        "approved_at": None,
                        "deprecated_at": None,
                        "deprecated_reason": None,
                    }
                )
                entries = [updated if item.get("id") == existing_draft.get("id") else item for item in entries]
                self._write_entries(entries)
                return {
                    "entry": updated,
                    "existing_draft_found": True,
                    "limit_warning": self.validate_limit_warning(entries=entries),
                }

            entry = normalize_golden_memory_entry(payload)
            entries.append(entry)
            self._write_entries(entries)
            return {
                "entry": entry,
                "existing_draft_found": False,
                "limit_warning": self.validate_limit_warning(entries=entries),
            }

    def update_draft(self, gm_id: str, updates: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            entries = self._read_entries()
            index, current = self._get_entry_with_index(entries, gm_id)
            if current["status"] != "draft":
                raise ValueError(f"golden_memory_update_requires_draft: id={gm_id} status={current['status']}")
            merged = {
                **current,
                **dict(updates or {}),
                "id": current["id"],
                "status": "draft",
                "human_approved": False,
                "confidence": str((updates or {}).get("confidence") or "draft"),
                "created_at": current["created_at"],
                "updated_at": now_iso(),
                "approved_at": None,
                "deprecated_at": None,
                "deprecated_reason": None,
            }
            updated = normalize_golden_memory_entry(merged)
            entries[index] = updated
            self._write_entries(entries)
            return {"entry": updated}

    def approve_draft(self, gm_id: str) -> dict[str, Any]:
        with self._lock:
            entries = self._read_entries()
            index, current = self._get_entry_with_index(entries, gm_id)
            if current["status"] != "draft":
                raise ValueError(f"golden_memory_approve_requires_draft: id={gm_id} status={current['status']}")

            approved_same_source = [
                item
                for item in self._find_all_by_source_keys(entries, source_ref_keys(current["source_refs"]), status="approved")
                if item.get("id") != current.get("id")
            ]
            supersedes_approved_id = str(current.get("supersedes_approved_id") or "").strip()
            if approved_same_source:
                approved_ids = {str(item.get("id") or "") for item in approved_same_source}
                if not supersedes_approved_id:
                    raise ValueError("golden_memory_supersedes_required_for_existing_approved_source")
                if supersedes_approved_id not in approved_ids:
                    raise ValueError(f"golden_memory_supersedes_must_reference_existing_approved: {supersedes_approved_id}")

            now = now_iso()
            approved = normalize_golden_memory_entry(
                {
                    **current,
                    "status": "approved",
                    "human_approved": True,
                    "confidence": GOLDEN_MEMORY_CONFIDENCE_APPROVED,
                    "approved_at": now,
                    "updated_at": now,
                }
            )
            entries[index] = approved
            self._write_entries(entries)
            return {
                "entry": approved,
                "limit_warning": self.validate_limit_warning(entries=entries),
            }

    def deprecate_memory(self, gm_id: str, reason: str) -> dict[str, Any]:
        reason_text = str(reason or "").strip()
        if not reason_text:
            raise ValueError("golden_memory_deprecate_reason_required")
        with self._lock:
            entries = self._read_entries()
            index, current = self._get_entry_with_index(entries, gm_id)
            if current["status"] == "deprecated":
                raise ValueError(f"golden_memory_already_deprecated: id={gm_id}")
            if current["status"] not in {"draft", "approved"}:
                raise ValueError(f"golden_memory_deprecate_unsupported_status: {current['status']}")
            now = now_iso()
            deprecated = normalize_golden_memory_entry(
                {
                    **current,
                    "status": "deprecated",
                    "deprecated_reason": reason_text,
                    "deprecated_at": now,
                    "updated_at": now,
                }
            )
            entries[index] = deprecated
            self._write_entries(entries)
            return {"entry": deprecated}

    def find_by_source_refs(
        self,
        source_refs: list[dict[str, Any]] | None = None,
        *,
        source_task_id: str | None = None,
        source_review_id: str | None = None,
        source_type: str | None = None,
    ) -> list[dict[str, Any]]:
        if source_refs is not None:
            keys = source_ref_keys(source_refs)
        else:
            filters = {
                "source_task_id": str(source_task_id or "").strip(),
                "source_review_id": str(source_review_id or "").strip(),
                "source_type": str(source_type or "").strip(),
            }
            keys = set()
            for item in self._read_entries():
                for source_ref in item.get("source_refs", []):
                    if all(not value or str(source_ref.get(field) or "") == value for field, value in filters.items()):
                        keys.add("|".join([source_ref["source_task_id"], source_ref["source_review_id"], source_ref["source_type"]]))
        if not keys:
            return []
        return self._find_all_by_source_keys(self._read_entries(), keys)

    def validate_limit_warning(self, *, entries: list[dict[str, Any]] | None = None) -> dict[str, Any]:
        items = entries if entries is not None else self._read_entries()
        approved_count = len([item for item in items if item.get("status") == "approved"])
        limit_reached = approved_count >= APPROVED_GOLDEN_MEMORY_LIMIT
        return {
            "limit_reached": limit_reached,
            "approved_count": approved_count,
            "message": "Approved Golden Memory limit reached. Consider merging or deprecating." if limit_reached else "",
        }

    def _draft_payload(self, draft: dict[str, Any]) -> dict[str, Any]:
        raw = dict(draft or {})
        now = now_iso()
        return {
            **raw,
            "status": "draft",
            "human_approved": False,
            "confidence": "draft",
            "created_at": str(raw.get("created_at") or now),
            "updated_at": now,
            "approved_at": None,
            "deprecated_at": None,
            "deprecated_reason": None,
        }

    def _get_entry_with_index(self, entries: list[dict[str, Any]], gm_id: str) -> tuple[int, dict[str, Any]]:
        gm_id_text = str(gm_id or "").strip()
        for index, item in enumerate(entries):
            if str(item.get("id") or "") == gm_id_text:
                return index, item
        raise ValueError(f"golden_memory_not_found: id={gm_id_text or '-'}")

    def _find_by_source_keys(
        self,
        entries: list[dict[str, Any]],
        keys: set[str],
        *,
        status: str | None = None,
    ) -> dict[str, Any] | None:
        matches = self._find_all_by_source_keys(entries, keys, status=status)
        return matches[-1] if matches else None

    def _find_all_by_source_keys(
        self,
        entries: list[dict[str, Any]],
        keys: set[str],
        *,
        status: str | None = None,
    ) -> list[dict[str, Any]]:
        status_text = str(status or "").strip()
        matches: list[dict[str, Any]] = []
        for item in entries:
            if status_text and item.get("status") != status_text:
                continue
            item_keys = source_ref_keys(item.get("source_refs", []))
            if item_keys.intersection(keys):
                matches.append(item)
        return matches
