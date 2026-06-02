from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Any

from hermes.observability.trace_writer import safe_write_trace_event
from hermes.schemas.candidate_apply_preview import (
    build_candidate_apply_preview,
    normalize_candidate_apply_preview as normalize_candidate_apply_preview_payload,
    validate_candidate_apply_preview_status_transition,
)
from hermes.schemas.error_event import ErrorEvent
from hermes.schemas.failure_review import FailureReview
from hermes.schemas.failure_memory import (
    FAILURE_MEMORY_MAX_ENTRIES,
    build_failure_memory_entry,
    failure_memory_identity_key,
    normalize_failure_memory_entry as normalize_failure_memory_payload,
    score_failure_memory_match,
)
from hermes.schemas.replan_candidate import (
    build_replan_candidate,
    normalize_replan_candidate as normalize_replan_candidate_payload,
    summarize_replan_candidates as summarize_replan_candidate_payloads,
    validate_replan_candidate_status_transition,
)
from hermes.schemas.retry_attempt import RetryAttempt
from hermes.schemas.task_context import TaskContext, normalize_context_status
from hermes.schemas.task_request import StandardTaskRequest, now_iso, sanitize_for_storage


PROJECT_ROOT = Path(__file__).resolve().parents[2]
HUMAN_REVIEW_ACTIONS = {"ignore", "mark_resolved", "request_retry", "request_replan", "stop"}
HANDLED_REVIEW_STATUSES = {"ignored", "resolved", "retry_requested", "replan_requested", "stopped", "cancelled"}
WAITING_REVIEW_STATUSES = {"waiting_review", "in_review", "pending"}
WAITING_REVIEW_DECISIONS = {"need_human_review"}


def _warn(message: str) -> None:
    print(f"warning: {message}")


def _atomic_write_json(path: Path, payload: dict[str, Any]) -> str:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    temp_path.write_text(json.dumps(sanitize_for_storage(payload), ensure_ascii=False, indent=2), encoding="utf-8")
    temp_path.replace(path)
    return str(path)


def _load_json(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError(f"JSON must be an object: {path}")
    return payload


def _as_path(value: str | Path, project_root: Path) -> Path:
    path = Path(value)
    return path if path.is_absolute() else project_root / path


def _step_payload(step_info: dict[str, Any]) -> dict[str, Any]:
    now = now_iso()
    status = str(step_info.get("status") or "done")
    payload = {
        "step_name": str(step_info.get("step_name") or step_info.get("name") or step_info.get("stage_id") or "step"),
        "status": normalize_context_status(status) if status in {"success", "done", "failed", "running", "created", "partial", "cancelled", "waiting_approval", "waiting_review"} else status,
        "started_at": str(step_info.get("started_at") or now),
        "ended_at": str(step_info.get("ended_at") or now),
        "input_summary": str(step_info.get("input_summary") or ""),
        "output_summary": str(step_info.get("output_summary") or ""),
        "error_reason": step_info.get("error_reason"),
    }
    for key in ("step_id", "step_type", "skip_reason", "control_reason", "approval_status"):
        if step_info.get(key) is not None:
            payload[key] = step_info.get(key)
    return payload


class TaskContextStore:
    def __init__(self, project_root: str | Path | None = None) -> None:
        self.project_root = Path(project_root) if project_root is not None else PROJECT_ROOT

    def create_context(self, task_request: StandardTaskRequest | dict[str, Any]) -> TaskContext:
        request = task_request if isinstance(task_request, StandardTaskRequest) else StandardTaskRequest(**task_request)
        task_dir = self._task_dir_from_request(request)
        request.metadata.setdefault("context_dir", str(task_dir))
        context_path = task_dir / "context.json"
        if context_path.is_file():
            return TaskContext.load(context_path)
        context = TaskContext.from_task_request(request)
        context.metadata.setdefault("context_dir", str(task_dir))
        self.save_context(context)
        safe_write_trace_event(
            trace_id=context.trace_id,
            task_id=context.task_id,
            stage="planner",
            step_name="context_created",
            status="created",
            input_summary=request.raw_input,
            output_summary=str(context_path),
            metadata={"source": request.source, "task_type": request.task_type, "dry_run": request.dry_run},
        )
        return context

    def write_task_request(
        self,
        task_request: StandardTaskRequest | dict[str, Any],
        task_dir: str | Path | None = None,
    ) -> str:
        request = task_request if isinstance(task_request, StandardTaskRequest) else StandardTaskRequest(**task_request)
        resolved_dir = _as_path(task_dir, self.project_root) if task_dir is not None else self._task_dir_from_request(request)
        request.metadata.setdefault("context_dir", str(resolved_dir))
        path = resolved_dir / "standard_task_request.json"
        result = _atomic_write_json(path, request.to_dict())
        trace_id = None
        context_path = resolved_dir / "context.json"
        if context_path.is_file():
            try:
                trace_id = TaskContext.load(context_path).trace_id
            except Exception:
                trace_id = None
        safe_write_trace_event(
            trace_id=trace_id or f"pending_{request.task_id}",
            task_id=request.task_id,
            stage="planner",
            step_name="task_created",
            status="created",
            input_summary=request.raw_input,
            output_summary=str(path),
            metadata={"source": request.source, "task_type": request.task_type, "dry_run": request.dry_run},
        )
        return result

    def load_context(self, task_id_or_dir: str | Path) -> TaskContext:
        context_path = self._resolve_context_path(task_id_or_dir)
        if context_path.is_file():
            return TaskContext.load(context_path)
        legacy_task = self._legacy_task_for_context_path(context_path)
        if legacy_task is None:
            raise FileNotFoundError(f"context.json not found: {context_path}")
        request = StandardTaskRequest.from_legacy_task(
            legacy_task["payload"],
            task_path=legacy_task.get("task_path"),
            task_dir=context_path.parent,
        )
        context = self.create_context(request)
        self.write_task_request(request, context_path.parent)
        return context

    def save_context(self, context: TaskContext | dict[str, Any]) -> str:
        payload = context if isinstance(context, TaskContext) else TaskContext(**context)
        payload.updated_at = now_iso()
        context_dir = self._task_dir_from_context(payload)
        payload.metadata.setdefault("context_dir", str(context_dir))
        return _atomic_write_json(context_dir / "context.json", payload.to_dict())

    def update_status(self, task_id: str | Path, status: str, current_step: str | None = None) -> TaskContext:
        context = self.load_context(task_id)
        context.status = normalize_context_status(status)
        context.updated_at = now_iso()
        if current_step is not None:
            context.current_step = current_step
        elif context.status in {"done", "failed", "cancelled"}:
            context.current_step = None
        self.save_context(context)
        return context

    def update_current_step(self, task_id: str | Path, current_step: str | None) -> TaskContext:
        context = self.load_context(task_id)
        context.current_step = current_step
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def append_step(self, task_id: str | Path, step_info: dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        step = _step_payload(step_info)
        context.previous_steps.append(sanitize_for_storage(step))
        context.current_step = None if step["status"] in {"done", "failed", "skipped"} else step["step_name"]
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def write_execution_plan(self, task_id: str | Path, execution_plan: dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        context.execution_plan = sanitize_for_storage(execution_plan)
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def write_execution_result(self, task_id: str | Path, execution_result: dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        context.execution_result = sanitize_for_storage(execution_result)
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def append_adapter_result(self, task_id: str | Path, adapter_result: dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        context.adapter_results.append(sanitize_for_storage(adapter_result))
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def append_health_check(self, task_id: str | Path, health_check_result: dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        context.health_checks.append(sanitize_for_storage(health_check_result))
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def append_control_event(self, task_id: str | Path, control_event: dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        context.control_events.append(sanitize_for_storage(control_event))
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def append_error_event(self, task_id: str | Path, error_event: ErrorEvent | dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        payload = error_event.to_dict() if isinstance(error_event, ErrorEvent) else sanitize_for_storage(dict(error_event))
        context.error_events.append(payload)
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def append_retry_attempt(self, task_id: str | Path, retry_attempt: RetryAttempt | dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        payload = retry_attempt.to_dict() if isinstance(retry_attempt, RetryAttempt) else sanitize_for_storage(dict(retry_attempt))
        context.retry_attempts.append(payload)
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def update_retry_attempt(self, task_id: str | Path, retry_id: str, updates: dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        retry_id_text = str(retry_id or "").strip()
        sanitized_updates = sanitize_for_storage(dict(updates or {}))
        for item in context.retry_attempts:
            if isinstance(item, dict) and str(item.get("retry_id") or "") == retry_id_text:
                item.update(sanitized_updates)
                if item.get("status") in {"done", "failed", "skipped"} and not item.get("ended_at"):
                    item["ended_at"] = now_iso()
                break
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def append_failure_review(self, task_id: str | Path, failure_review: FailureReview | dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        payload = failure_review.to_dict() if isinstance(failure_review, FailureReview) else sanitize_for_storage(dict(failure_review))
        context.failure_reviews.append(payload)
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def update_failure_review(self, task_id: str | Path, review_id: str, updates: dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        review_id_text = str(review_id or "").strip()
        sanitized_updates = sanitize_for_storage(dict(updates or {}))
        for item in context.failure_reviews:
            if isinstance(item, dict) and str(item.get("review_id") or "") == review_id_text:
                item.update(sanitized_updates)
                item["updated_at"] = str(sanitized_updates.get("updated_at") or now_iso())
                break
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def write_waiting_review(self, task_id: str | Path, failure_review: FailureReview | dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        context.status = "waiting_review"
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def append_human_decision_log(self, task_id: str | Path, decision_log: dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        context.human_decision_log.append(sanitize_for_storage(dict(decision_log or {})))
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def failure_memory_path(self) -> Path:
        return self.project_root / "hermes_workspace" / "failure_memory.json"

    def _load_failure_memory_entries(self) -> list[dict[str, Any]]:
        path = self.failure_memory_path()
        if not path.is_file():
            return []
        payload = _load_json(path)
        raw_entries = payload.get("entries") if isinstance(payload.get("entries"), list) else []
        entries = [
            normalize_failure_memory_payload(item)
            for item in raw_entries
            if isinstance(item, dict)
        ]
        return entries[-FAILURE_MEMORY_MAX_ENTRIES:]

    def _write_failure_memory_entries(self, entries: list[dict[str, Any]]) -> None:
        normalized_entries = [
            normalize_failure_memory_payload(item)
            for item in entries
            if isinstance(item, dict)
        ]
        normalized_entries = normalized_entries[-FAILURE_MEMORY_MAX_ENTRIES:]
        _atomic_write_json(
            self.failure_memory_path(),
            {
                "version": "hermes_failure_memory_v1",
                "phase": "v2.1_phase8",
                "max_entries": FAILURE_MEMORY_MAX_ENTRIES,
                "updated_at": now_iso(),
                "entries": normalized_entries,
            },
        )

    def list_failure_memory(self) -> list[dict[str, Any]]:
        entries = self._load_failure_memory_entries()
        return sorted(
            entries,
            key=lambda item: (str(item.get("updated_at") or item.get("created_at") or ""), str(item.get("memory_id") or "")),
            reverse=True,
        )

    def append_failure_memory(
        self,
        entry: dict[str, Any] | None = None,
        *,
        context: TaskContext | dict[str, Any] | None = None,
        review: dict[str, Any] | None = None,
        decision: dict[str, Any] | None = None,
        candidate: dict[str, Any] | None = None,
        preview: dict[str, Any] | None = None,
        notes: str = "",
        final_handling_status: str = "",
    ) -> dict[str, Any]:
        base = entry.to_dict() if hasattr(entry, "to_dict") else dict(entry or {})
        payload = build_failure_memory_entry(
            context=context,
            review=review,
            decision=decision,
            candidate=candidate,
            preview=preview,
            base=base,
            notes=notes,
            final_handling_status=final_handling_status,
        )
        payload_key = failure_memory_identity_key(payload)
        entries = self._load_failure_memory_entries()
        updated_entries: list[dict[str, Any]] = []
        updated_entry: dict[str, Any] | None = None
        for existing in entries:
            if failure_memory_identity_key(existing) != payload_key:
                updated_entries.append(existing)
                continue
            updated_entry = normalize_failure_memory_payload(
                {
                    **existing,
                    **payload,
                    "memory_id": existing.get("memory_id"),
                    "created_at": existing.get("created_at"),
                    "updated_at": now_iso(),
                },
                existing=existing,
            )
            updated_entries.append(updated_entry)
        if updated_entry is None:
            updated_entry = normalize_failure_memory_payload(payload)
            updated_entries.append(updated_entry)
        self._write_failure_memory_entries(updated_entries)
        return updated_entry

    def get_recent_failure_memory(self, limit: int = FAILURE_MEMORY_MAX_ENTRIES) -> list[dict[str, Any]]:
        safe_limit = max(1, min(int(limit or FAILURE_MEMORY_MAX_ENTRIES), FAILURE_MEMORY_MAX_ENTRIES))
        return self.list_failure_memory()[:safe_limit]

    def find_similar_failure_memory_minimal(
        self,
        query: dict[str, Any] | None = None,
        *,
        limit: int = 3,
        **filters: Any,
    ) -> list[dict[str, Any]]:
        search_query = sanitize_for_storage({**(query or {}), **filters})
        if not any(str(value or "").strip() for value in search_query.values() if not isinstance(value, bool)) and not any(
            bool(value) for value in search_query.values() if isinstance(value, bool)
        ):
            return []
        matches: list[dict[str, Any]] = []
        for entry in self.list_failure_memory():
            score, reasons = score_failure_memory_match(entry, search_query)
            if score <= 0:
                continue
            matches.append(
                {
                    **entry,
                    "similarity_score": score,
                    "similarity_reasons": reasons,
                }
            )
        matches.sort(
            key=lambda item: (
                int(item.get("similarity_score") or 0),
                str(item.get("updated_at") or item.get("created_at") or ""),
            ),
            reverse=True,
        )
        safe_limit = max(1, min(int(limit or 3), 3))
        return matches[:safe_limit]

    def normalize_replan_candidate(
        self,
        candidate: dict[str, Any],
        *,
        context: TaskContext | dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        return normalize_replan_candidate_payload(candidate, context=context)

    def _normalized_replan_candidates(self, context: TaskContext) -> list[dict[str, Any]]:
        return [
            normalize_replan_candidate_payload(item, context=context)
            for item in context.replan_candidates
            if isinstance(item, dict)
        ]

    def append_replan_candidate(self, task_id: str | Path, candidate: dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        payload = normalize_replan_candidate_payload(candidate, context=context)
        candidate_id = str(payload.get("candidate_id") or "").strip()
        existing_ids = {
            str(item.get("candidate_id") or "").strip()
            for item in self._normalized_replan_candidates(context)
            if str(item.get("candidate_id") or "").strip()
        }
        if candidate_id in existing_ids:
            raise ValueError(f"duplicate replan candidate_id: {candidate_id}")
        context.replan_candidates.append(sanitize_for_storage(payload))
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def list_replan_candidates(
        self,
        task_id: str | Path,
        *,
        status: str | None = None,
        candidate_type: str | None = None,
        source_review_id: str | None = None,
        source_decision_id: str | None = None,
    ) -> list[dict[str, Any]]:
        context = self.load_context(task_id)
        candidates = self._normalized_replan_candidates(context)
        filters = {
            "status": str(status or "").strip(),
            "type": str(candidate_type or "").strip(),
            "source_review_id": str(source_review_id or "").strip(),
            "source_decision_id": str(source_decision_id or "").strip(),
        }
        for field, value in filters.items():
            if value:
                candidates = [item for item in candidates if str(item.get(field) or "") == value]
        return candidates

    def get_replan_candidate(self, task_id: str | Path, candidate_id: str) -> dict[str, Any]:
        candidate_id_text = str(candidate_id or "").strip()
        for item in self.list_replan_candidates(task_id):
            if str(item.get("candidate_id") or "") == candidate_id_text:
                return item
        raise ValueError(f"candidate_not_found: candidate_id={candidate_id_text or '-'}")

    def _candidate_selector(self, selector: dict[str, Any] | None = None) -> dict[str, str]:
        raw = selector if isinstance(selector, dict) else {}
        fields = ("source_review_id", "source_decision_id", "trace_id", "plan_id", "step_id")
        return {
            field: str(raw.get(field) or "").strip()
            for field in fields
            if str(raw.get(field) or "").strip()
        }

    def _find_replan_candidate_in_context(
        self,
        context: TaskContext,
        candidate_id: str,
        *,
        selector: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        candidate_id_text = str(candidate_id or "").strip()
        candidates = self._normalized_replan_candidates(context)
        for item in candidates:
            if str(item.get("candidate_id") or "").strip() == candidate_id_text:
                return item

        selector_fields = self._candidate_selector(selector)
        if not candidate_id_text and selector_fields:
            matches = [
                item
                for item in candidates
                if all(str(item.get(field) or "").strip() == value for field, value in selector_fields.items())
            ]
            if len(matches) == 1:
                return matches[0]

        available = ", ".join(
            str(item.get("candidate_id") or "").strip()
            for item in candidates
            if str(item.get("candidate_id") or "").strip()
        ) or "none"
        raise ValueError(
            f"candidate_not_found: candidate_id={candidate_id_text or '-'} "
            f"context_task_id={context.task_id} available_candidates={available}"
        )

    def _iter_known_context_paths(self) -> list[Path]:
        roots = [
            self.project_root / "tasks",
            self.project_root / "output" / "hermes",
            self.project_root / "outputs" / "hermes_runs",
            self.project_root / "hermes_workspace" / "outputs",
            self.project_root / "workspace" / "tasks",
            self.project_root / "hermes_workspace" / "workflows",
        ]
        paths: list[Path] = []
        for root in roots:
            if not root.is_dir():
                continue
            paths.extend(path for path in root.rglob("context.json") if path.is_file())
        paths.sort(key=lambda item: item.stat().st_mtime, reverse=True)
        return paths

    def _find_context_by_replan_candidate(
        self,
        candidate_id: str,
        *,
        selector: dict[str, Any] | None = None,
    ) -> TaskContext | None:
        for context_path in self._iter_known_context_paths():
            try:
                context = TaskContext.load(context_path)
                self._find_replan_candidate_in_context(context, candidate_id, selector=selector)
                return context
            except (OSError, ValueError):
                continue
        return None

    def update_replan_candidate_status(
        self,
        task_id: str | Path,
        candidate_id: str,
        status: str,
        *,
        reason: str = "",
        operator: str = "local_user",
    ) -> dict[str, Any]:
        context = self.load_context(task_id)
        candidate_id_text = str(candidate_id or "").strip()
        if not candidate_id_text:
            raise ValueError("candidate_id is required")
        next_status = str(status or "").strip()
        normalized_candidates = self._normalized_replan_candidates(context)
        updated_candidate: dict[str, Any] | None = None
        now = now_iso()
        for item in normalized_candidates:
            if str(item.get("candidate_id") or "") != candidate_id_text:
                continue
            current_status = str(item.get("status") or "")
            validate_replan_candidate_status_transition(current_status, next_status)
            metadata = item.get("metadata") if isinstance(item.get("metadata"), dict) else {}
            item["status"] = next_status
            item["updated_at"] = now
            item["metadata"] = sanitize_for_storage(
                {
                    **metadata,
                    "status_reason": str(reason or ""),
                    "status_operator": str(operator or "local_user"),
                    "status_updated_at": now,
                    "previous_status": current_status,
                    "execution_performed": False,
                }
            )
            updated_candidate = item
            break
        if updated_candidate is None:
            raise ValueError(f"replan candidate not found: {candidate_id}")
        context.replan_candidates = normalized_candidates
        context.updated_at = now
        self.save_context(context)
        review = self._find_failure_review(context, str(updated_candidate.get("source_review_id") or ""))
        decision = self._find_human_decision(context, str(updated_candidate.get("source_decision_id") or ""))
        self.append_failure_memory(
            context=context,
            review=review or {},
            decision=decision or {},
            candidate=updated_candidate,
            notes=reason,
            final_handling_status=next_status,
        )
        return updated_candidate

    def summarize_replan_candidates(self, candidates: list[dict[str, Any]]) -> dict[str, Any]:
        return summarize_replan_candidate_payloads(candidates)

    def _normalized_candidate_apply_previews(self, context: TaskContext) -> list[dict[str, Any]]:
        return [
            normalize_candidate_apply_preview_payload(item)
            for item in context.candidate_apply_previews
            if isinstance(item, dict)
        ]

    def list_candidate_apply_previews(
        self,
        task_id: str | Path,
        *,
        candidate_id: str | None = None,
        status: str | None = None,
    ) -> list[dict[str, Any]]:
        context = self.load_context(task_id)
        previews = self._normalized_candidate_apply_previews(context)
        candidate_id_text = str(candidate_id or "").strip()
        status_text = str(status or "").strip()
        if candidate_id_text:
            previews = [item for item in previews if str(item.get("candidate_id") or "") == candidate_id_text]
        if status_text:
            previews = [item for item in previews if str(item.get("status") or "") == status_text]
        return previews

    def get_candidate_apply_preview(self, task_id: str | Path, preview_id: str) -> dict[str, Any]:
        preview_id_text = str(preview_id or "").strip()
        for item in self.list_candidate_apply_previews(task_id):
            if str(item.get("preview_id") or "") == preview_id_text:
                return item
        raise ValueError(f"candidate apply preview not found: {preview_id}")

    def create_candidate_apply_preview_for_candidate(
        self,
        task_id: str | Path,
        candidate_id: str,
        *,
        reason: str = "",
        operator: str = "local_user",
        selector: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        task_id_text = str(task_id or "").strip()
        try:
            context = self.load_context(task_id)
        except FileNotFoundError as exc:
            fallback_context = self._find_context_by_replan_candidate(candidate_id, selector=selector)
            if fallback_context is None:
                raise FileNotFoundError(f"task_context_not_found: task_id={task_id_text or '-'} detail={exc}") from exc
            context = fallback_context
        try:
            candidate = self._find_replan_candidate_in_context(context, candidate_id, selector=selector)
        except ValueError:
            fallback_context = self._find_context_by_replan_candidate(candidate_id, selector=selector)
            if fallback_context is None or fallback_context.task_id == context.task_id:
                raise
            context = fallback_context
            candidate = self._find_replan_candidate_in_context(context, candidate_id, selector=selector)
        status = str(candidate.get("status") or "").strip()
        if status != "selected":
            raise ValueError(
                f"candidate_not_selected: candidate_id={candidate.get('candidate_id') or candidate_id} "
                f"status={status or 'unknown'}"
            )
        preview = build_candidate_apply_preview(
            context=context,
            candidate=candidate,
            reason=reason,
            operator=operator,
        )
        context.candidate_apply_previews = self._normalized_candidate_apply_previews(context)
        context.candidate_apply_previews.append(preview)
        context.updated_at = now_iso()
        self.save_context(context)
        self._write_candidate_apply_preview_file(context, preview)
        review = self._find_failure_review(context, str(preview.get("source_review_id") or ""))
        decision = self._find_human_decision(context, str(preview.get("source_decision_id") or ""))
        self.append_failure_memory(
            context=context,
            review=review or {},
            decision=decision or {},
            candidate=candidate,
            preview=preview,
            notes=reason,
            final_handling_status=str(preview.get("status") or "preview_created"),
        )
        return preview

    def update_candidate_apply_preview_status(
        self,
        task_id: str | Path,
        preview_id: str,
        status: str,
        *,
        reason: str = "",
        operator: str = "local_user",
    ) -> dict[str, Any]:
        context = self.load_context(task_id)
        preview_id_text = str(preview_id or "").strip()
        if not preview_id_text:
            raise ValueError("preview_id is required")
        previews = self._normalized_candidate_apply_previews(context)
        updated_preview: dict[str, Any] | None = None
        now = now_iso()
        for item in previews:
            if str(item.get("preview_id") or "") != preview_id_text:
                continue
            current_status = str(item.get("status") or "")
            next_status = str(status or "").strip()
            validate_candidate_apply_preview_status_transition(current_status, next_status)
            metadata = item.get("metadata") if isinstance(item.get("metadata"), dict) else {}
            item["status"] = next_status
            item["updated_at"] = now
            item["execution_allowed"] = False
            item["metadata"] = sanitize_for_storage(
                {
                    **metadata,
                    "status_reason": str(reason or ""),
                    "status_operator": str(operator or "local_user"),
                    "status_updated_at": now,
                    "previous_status": current_status,
                    "execution_performed": False,
                    "preview_only": True,
                }
            )
            updated_preview = item
            break
        if updated_preview is None:
            raise ValueError(f"candidate apply preview not found: {preview_id}")
        context.candidate_apply_previews = previews
        context.updated_at = now
        self.save_context(context)
        self._write_candidate_apply_preview_file(context, updated_preview)
        candidate = self._find_replan_candidate_optional(context, str(updated_preview.get("candidate_id") or ""))
        review = self._find_failure_review(context, str(updated_preview.get("source_review_id") or ""))
        decision = self._find_human_decision(context, str(updated_preview.get("source_decision_id") or ""))
        self.append_failure_memory(
            context=context,
            review=review or {},
            decision=decision or {},
            candidate=candidate or {},
            preview=updated_preview,
            notes=reason,
            final_handling_status=str(updated_preview.get("status") or status),
        )
        return updated_preview

    def _write_candidate_apply_preview_file(self, context: TaskContext, preview: dict[str, Any]) -> str:
        context_dir = self._task_dir_from_context(context)
        preview_id = str(preview.get("preview_id") or "apply_preview")
        preview_dir = context_dir / "candidate_apply_previews" / preview_id
        path = preview_dir / "apply_preview.json"
        return _atomic_write_json(path, preview)

    def apply_human_review_action(
        self,
        task_id: str | Path,
        review_id: str,
        action: str,
        *,
        reason: str = "",
        operator: str = "local_user",
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        context = self.load_context(task_id)
        action_value = str(action or "").strip().lower()
        if action_value not in HUMAN_REVIEW_ACTIONS:
            raise ValueError(f"unsupported human review action: {action}")

        review = self._find_failure_review(context, review_id)
        if review is None:
            raise ValueError(f"failure review not found: {review_id}")
        if self._review_already_handled(review):
            raise ValueError(f"failure review already handled: {review_id}")

        now = now_iso()
        review_snapshot = sanitize_for_storage(dict(review))
        decision_id = f"decision_{now.replace(':', '').replace('-', '').replace('+', '_')}_{uuid.uuid4().hex[:6]}"
        status, decision, candidate_type = self._human_action_update(action_value)
        log_entry = {
            "decision_id": decision_id,
            "review_id": str(review.get("review_id") or review_id),
            "task_id": str(context.task_id),
            "trace_id": str(review.get("trace_id") or context.trace_id or ""),
            "plan_id": str(review.get("plan_id") or ""),
            "step_id": str(review.get("step_id") or ""),
            "action": action_value,
            "reason": str(reason or ""),
            "operator": str(operator or "local_user"),
            "created_at": now,
            "metadata": sanitize_for_storage(
                {
                    "review_snapshot": review_snapshot,
                    "context_status_before": context.status,
                    "context_summary": {
                        "task_type": context.task_type,
                        "current_step": context.current_step,
                        "failure_reviews": len(context.failure_reviews),
                    },
                    **(metadata or {}),
                }
            ),
        }

        review["status"] = status
        review["decision"] = decision
        review["updated_at"] = now
        review_metadata = review.get("metadata") if isinstance(review.get("metadata"), dict) else {}
        review["metadata"] = sanitize_for_storage(
            {
                **review_metadata,
                "human_action": action_value,
                "human_decision_id": decision_id,
                "human_reason": str(reason or ""),
                "operator": str(operator or "local_user"),
            }
        )
        context.human_decision_log.append(sanitize_for_storage(log_entry))

        candidate = None
        if candidate_type:
            candidate = self._build_replan_candidate(context, review, log_entry, candidate_type, action_value)
            context.replan_candidates.append(candidate)

        if action_value == "stop":
            context.status = "cancelled"
            context.current_step = None
        elif self._has_open_waiting_reviews(context):
            context.status = "waiting_review"
        elif context.status == "waiting_review":
            context.status = "created"
        context.updated_at = now
        self.save_context(context)
        self.append_failure_memory(
            context=context,
            review=review,
            decision=log_entry,
            candidate=candidate or {},
            notes=reason,
            final_handling_status=status,
        )
        return {
            "context": context,
            "updated_review": sanitize_for_storage(dict(review)),
            "human_decision_log_entry": log_entry,
            "replan_candidate": candidate,
        }

    def _find_failure_review(self, context: TaskContext, review_id: str) -> dict[str, Any] | None:
        review_id_text = str(review_id or "").strip()
        for item in context.failure_reviews:
            if isinstance(item, dict) and str(item.get("review_id") or "") == review_id_text:
                return item
        return None

    def _find_human_decision(self, context: TaskContext, decision_id: str) -> dict[str, Any] | None:
        decision_id_text = str(decision_id or "").strip()
        for item in context.human_decision_log:
            if isinstance(item, dict) and str(item.get("decision_id") or "") == decision_id_text:
                return item
        return None

    def _find_replan_candidate_optional(self, context: TaskContext, candidate_id: str) -> dict[str, Any] | None:
        candidate_id_text = str(candidate_id or "").strip()
        if not candidate_id_text:
            return None
        for item in self._normalized_replan_candidates(context):
            if str(item.get("candidate_id") or "") == candidate_id_text:
                return item
        return None

    def _review_already_handled(self, review: dict[str, Any]) -> bool:
        return str(review.get("status") or "") in HANDLED_REVIEW_STATUSES or str(review.get("decision") or "") in HANDLED_REVIEW_STATUSES

    def _has_open_waiting_reviews(self, context: TaskContext) -> bool:
        for item in context.failure_reviews:
            if not isinstance(item, dict):
                continue
            if self._review_already_handled(item):
                continue
            status = str(item.get("status") or "")
            decision = str(item.get("decision") or "")
            if status in WAITING_REVIEW_STATUSES or decision in WAITING_REVIEW_DECISIONS:
                return True
        return False

    def _human_action_update(self, action: str) -> tuple[str, str, str | None]:
        if action == "ignore":
            return "ignored", "ignored", "ignore_failure"
        if action == "mark_resolved":
            return "resolved", "resolved", None
        if action == "request_retry":
            return "retry_requested", "retry_requested", "retry_step"
        if action == "request_replan":
            return "replan_requested", "replan_requested", "replan_step"
        if action == "stop":
            return "stopped", "stopped", "stop_task"
        raise ValueError(f"unsupported human review action: {action}")

    def _build_replan_candidate(
        self,
        context: TaskContext,
        review: dict[str, Any],
        decision_log: dict[str, Any],
        candidate_type: str,
        action: str,
    ) -> dict[str, Any]:
        return build_replan_candidate(
            context=context,
            review=review,
            decision_log=decision_log,
            candidate_type=candidate_type,
            action=action,
        )

    def write_classified_error(self, task_id: str | Path, error_event: ErrorEvent | dict[str, Any]) -> TaskContext:
        context = self.load_context(task_id)
        payload = error_event.to_dict() if isinstance(error_event, ErrorEvent) else sanitize_for_storage(dict(error_event))
        context.error_events.append(payload)
        context.error_reason = str(payload.get("message") or payload.get("error_type") or "classified error")
        context.error_detail = sanitize_for_storage(payload)
        affects_status = bool(payload.get("affects_task_status", True))
        severity = str(payload.get("severity") or "error")
        if affects_status and severity in {"error", "critical"}:
            context.status = "failed"
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def update_approval_status(
        self,
        task_id: str | Path,
        approval_status: str,
        step_id: str | None = None,
    ) -> TaskContext:
        context = self.load_context(task_id)
        status = str(approval_status or "").strip()
        if status not in {"not_required", "pending", "approved", "rejected"}:
            status = "not_required"
        if isinstance(context.execution_plan, dict):
            if step_id:
                steps = context.execution_plan.get("steps") if isinstance(context.execution_plan.get("steps"), list) else []
                for step in steps:
                    if isinstance(step, dict) and str(step.get("step_id") or "") == str(step_id):
                        step["approval_status"] = status
            else:
                context.execution_plan["approval_status"] = status
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def write_error(
        self,
        task_id: str | Path,
        error_reason: str,
        error_detail: dict[str, Any] | None = None,
    ) -> TaskContext:
        context = self.load_context(task_id)
        context.status = "failed"
        context.error_reason = str(error_reason or "unknown error")
        context.error_detail = sanitize_for_storage(error_detail or {})
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def write_output_files(self, task_id: str | Path, output_files: list[str]) -> TaskContext:
        context = self.load_context(task_id)
        existing = list(context.output_files)
        for item in output_files:
            text = str(item or "").strip()
            if text and text not in existing:
                existing.append(text)
        context.output_files = existing
        context.updated_at = now_iso()
        self.save_context(context)
        return context

    def ensure_context_for_legacy_task(
        self,
        legacy_task: dict[str, Any],
        *,
        source: str | None = None,
        task_path: str | Path | None = None,
        task_dir: str | Path | None = None,
        output_dir: str | Path | None = None,
        dry_run: bool | None = None,
    ) -> TaskContext:
        resolved_dir = self._legacy_task_dir(legacy_task, task_path=task_path, task_dir=task_dir, output_dir=output_dir)
        request = StandardTaskRequest.from_legacy_task(
            legacy_task,
            source=source,
            task_path=task_path,
            task_dir=resolved_dir,
            output_dir=output_dir or legacy_task.get("output_dir"),
            dry_run=dry_run,
        )
        request.metadata.setdefault("context_dir", str(resolved_dir))
        context = self.create_context(request)
        self.write_task_request(request, resolved_dir)
        return context

    def safe_ensure_context_for_legacy_task(self, *args: Any, **kwargs: Any) -> TaskContext | None:
        try:
            return self.ensure_context_for_legacy_task(*args, **kwargs)
        except Exception as exc:
            _warn(f"failed to ensure task context: {exc}")
            return None

    def _task_dir_from_request(self, request: StandardTaskRequest) -> Path:
        metadata = request.metadata if isinstance(request.metadata, dict) else {}
        for key in ("context_dir", "task_dir", "output_dir"):
            value = str(metadata.get(key) or "").strip()
            if value and value != "auto":
                return _as_path(value, self.project_root)
        return self.project_root / "tasks" / request.task_id

    def _task_dir_from_context(self, context: TaskContext) -> Path:
        metadata = context.metadata if isinstance(context.metadata, dict) else {}
        for key in ("context_dir", "task_dir", "output_dir"):
            value = str(metadata.get(key) or "").strip()
            if value and value != "auto":
                return _as_path(value, self.project_root)
        found = self._find_context_path_by_task_id(context.task_id)
        if found is not None:
            return found.parent
        return self.project_root / "tasks" / context.task_id

    def _legacy_task_dir(
        self,
        legacy_task: dict[str, Any],
        *,
        task_path: str | Path | None = None,
        task_dir: str | Path | None = None,
        output_dir: str | Path | None = None,
    ) -> Path:
        if task_dir is not None:
            return _as_path(task_dir, self.project_root)
        if output_dir is not None and str(output_dir).strip() and str(output_dir).strip() != "auto":
            return _as_path(output_dir, self.project_root)
        for key in ("task_dir", "output_dir"):
            value = str(legacy_task.get(key) or "").strip()
            if value and value != "auto":
                return _as_path(value, self.project_root)
        if task_path is not None:
            path = _as_path(task_path, self.project_root)
            if path.name in {"task.json", "workflow_task.json"}:
                return path.parent
        task_id = str(legacy_task.get("task_id") or legacy_task.get("workflow_id") or "").strip()
        if task_id and task_id != "auto":
            return self.project_root / "outputs" / "hermes_runs" / task_id
        return self.project_root / "outputs" / "hermes_runs" / "unknown"

    def _resolve_context_path(self, task_id_or_dir: str | Path) -> Path:
        text = str(task_id_or_dir)
        path = _as_path(task_id_or_dir, self.project_root)
        if path.name == "context.json":
            return path
        if path.exists():
            if path.is_dir():
                return path / "context.json"
            if path.is_file():
                payload = _load_json(path)
                context_dir = self._legacy_task_dir(payload, task_path=path)
                return context_dir / "context.json"
        if any(sep in text for sep in ("/", "\\")):
            return path / "context.json"
        found = self._find_context_path_by_task_id(text)
        if found is not None:
            return found
        legacy = self._find_legacy_task_by_task_id(text)
        if legacy is not None:
            return self._legacy_task_dir(legacy["payload"], task_path=legacy["task_path"]) / "context.json"
        return self.project_root / "tasks" / text / "context.json"

    def _find_context_path_by_task_id(self, task_id: str) -> Path | None:
        candidates = [
            self.project_root / "tasks" / task_id / "context.json",
            self.project_root / "output" / "hermes" / task_id / "context.json",
            self.project_root / "outputs" / "hermes_runs" / task_id / "context.json",
            self.project_root / "hermes_workspace" / "outputs" / task_id / "context.json",
            self.project_root / "workspace" / "tasks" / task_id / "context.json",
            self.project_root / "hermes_workspace" / "workflows" / task_id / "context.json",
        ]
        existing = [path for path in candidates if path.is_file()]
        if existing:
            existing.sort(key=lambda item: item.stat().st_mtime, reverse=True)
            return existing[0]
        return None

    def _find_legacy_task_by_task_id(self, task_id: str) -> dict[str, Any] | None:
        direct_files = [
            self.project_root / "tasks" / task_id / "task.json",
            self.project_root / "workspace" / "tasks" / task_id / "workflow_task.json",
            self.project_root / "hermes_workspace" / "workflows" / task_id / "workflow_task.json",
        ]
        workspace = self.project_root / "hermes_workspace"
        for location in ("inbox", "running", "done", "failed"):
            direct_files.append(workspace / location / f"{task_id}.json")
        for path in direct_files:
            if path.is_file():
                payload = _load_json(path)
                return {"payload": payload, "task_path": path}
        return None

    def _legacy_task_for_context_path(self, context_path: Path) -> dict[str, Any] | None:
        for name in ("task.json", "workflow_task.json", "task.normalized.json", "task.raw.json"):
            path = context_path.parent / name
            if path.is_file():
                return {"payload": _load_json(path), "task_path": path}
        return None


def safe_context_call(label: str, callback: Any, *args: Any, **kwargs: Any) -> Any:
    try:
        return callback(*args, **kwargs)
    except Exception as exc:
        _warn(f"{label} failed: {exc}")
        return None
