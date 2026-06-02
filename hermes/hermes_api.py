from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from hermes.adapters.reviewers.base import disabled_review_result, normalize_review_request
from hermes.adapters.reviewers.reviewer_registry import (
    get_reviewer_provider,
    list_reviewer_provider_capabilities,
)
from hermes.adapters.video.base import capabilities_snapshot, normalize_video_request
from hermes.adapters.video.provider_registry import (
    get_video_provider,
    get_video_provider_capabilities,
    list_video_provider_capabilities,
)
from hermes.context.task_context_store import TaskContextStore, safe_context_call
from hermes.schemas.candidate_apply_preview import normalize_candidate_apply_preview as normalize_candidate_apply_preview_payload
from hermes.schemas.replan_candidate import (
    normalize_replan_candidate as normalize_replan_candidate_payload,
    summarize_replan_candidates as summarize_replan_candidate_payloads,
)
from hermes.store.golden_memory_store import GoldenMemoryStore
from hermes.task_state import ensure_workspace, generate_v09_task_id, now_iso, save_task_json


APP_VERSION = "1.5.0"
PROJECT_ROOT = Path(__file__).resolve().parents[1]
WORKSPACE_DIR = PROJECT_ROOT / "hermes_workspace"
TASK_PACKAGE_ROOT = PROJECT_ROOT / "workspace" / "tasks"
REVIEW_PACKAGE_ROOT = PROJECT_ROOT / "workspace" / "reviews"
TASK_LOCATIONS = ("inbox", "running", "done", "failed")
SAFE_TASK_FILES = {"result.json", "adapter_result.json", "logs.txt", "context.json", "standard_task_request.json", "execution_plan.json"}
SAFE_WORKFLOW_FILE_SUFFIXES = {".json", ".txt", ".md"}

app = FastAPI(title="Hermes Local API", version=APP_VERSION)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


class CreateTaskRequest(BaseModel):
    task_id: str | None = None
    type: str = "image_generation"
    prompt: str
    real_run: bool = False
    params: dict[str, Any] = Field(default_factory=dict)
    execution_scope: str = "task_default"
    allowed_steps: list[str] = Field(default_factory=list)
    blocked_steps: list[str] = Field(default_factory=list)
    auto_continue: bool = False
    requires_approval: bool = False
    approval_status: str = "not_required"


class RunTaskRequest(BaseModel):
    real_run: bool = False


class VideoPreviewRequest(BaseModel):
    provider: str = "mock_video"
    model: str = "mock-video-v1"
    mode: str = "dry-run"
    prompt: str = ""
    negative_prompt: str = ""
    duration_sec: int = 6
    aspect_ratio: str = "9:16"
    resolution: str = "1080x1920"
    fps: int = 24
    input_images: list[Any] = Field(default_factory=list)
    input_videos: list[Any] = Field(default_factory=list)
    first_frame: Any | None = None
    last_frame: Any | None = None
    reference_video: Any | None = None
    seed: Any | None = None
    extra: dict[str, Any] = Field(default_factory=dict)


class CreateWorkflowRequest(BaseModel):
    workflow_id: str = "workflow_demo_video_001"
    template: str = "video_pipeline_basic"
    mode: str = "dry-run"
    prompt: str = "根据参考视频和分镜图生成一条 9:16 的 6 秒高尔夫广告视频"
    write_file: bool = False
    preview_only: bool = True
    video: VideoPreviewRequest = Field(default_factory=VideoPreviewRequest)


class ReviewRequest(BaseModel):
    review_id: str | None = None
    review_enabled: bool = False
    review_mode: str = "disabled"
    auto_trigger: bool = False
    risk_level: str = "low"
    provider: str = "mock_reviewer"
    model: str = "mock-reviewer-v1"
    review_type: str = "architecture_review"
    target_type: str = "codex_plan"
    target_name: str = ""
    rules: list[str] = Field(default_factory=list)
    content: str = ""
    created_by: str = "hermes_cross_review_skeleton_v1"
    extra: dict[str, Any] = Field(default_factory=dict)


class FailureReviewActionRequest(BaseModel):
    task_id: str
    review_id: str
    action: str
    reason: str = ""
    operator: str = "local_user"
    metadata: dict[str, Any] = Field(default_factory=dict)


class ReplanCandidateStatusRequest(BaseModel):
    task_id: str
    candidate_id: str
    status: str
    reason: str = ""
    operator: str = "local_user"


class CandidateApplyPreviewCreateRequest(BaseModel):
    task_id: str
    candidate_id: str
    trace_id: str = ""
    source_review_id: str = ""
    source_decision_id: str = ""
    plan_id: str = ""
    step_id: str = ""
    reason: str = ""
    operator: str = "local_user"


class CandidateApplyPreviewStatusRequest(BaseModel):
    task_id: str
    preview_id: str
    status: str
    reason: str = ""
    operator: str = "local_user"


class FailureMemoryAppendRequest(BaseModel):
    memory_id: str = ""
    source_task_id: str = ""
    source_review_id: str = ""
    source_decision_id: str = ""
    source_candidate_id: str = ""
    source_preview_id: str = ""
    trace_id: str = ""
    plan_id: str = ""
    step_id: str = ""
    error_type: str = ""
    error_severity: str = ""
    error_summary: str = ""
    failure_reason: str = ""
    candidate_action_type: str = ""
    candidate_risk: str = ""
    candidate_status: str = ""
    apply_preview_status: str = ""
    human_decision: str = ""
    final_handling_status: str = ""
    notes: str = ""
    metadata: dict[str, Any] = Field(default_factory=dict)


class GoldenMemoryDraftUpdateRequest(BaseModel):
    title: str | None = None
    problem_pattern: str | None = None
    root_cause: str | None = None
    recommended_practice: str | None = None
    avoid_next_time: str | None = None
    tags: list[str] | None = None
    scope: str | None = None
    match_condition: dict[str, Any] | None = None
    pinned: bool | None = None


class GoldenMemoryDeprecateRequest(BaseModel):
    deprecated_reason: str = ""


def _relative_path(path: Path) -> str:
    try:
        return str(path.relative_to(PROJECT_ROOT))
    except ValueError:
        return str(path)


def _golden_memory_store() -> GoldenMemoryStore:
    return GoldenMemoryStore(project_root=PROJECT_ROOT)


def _golden_memory_boundary_flags() -> dict[str, bool]:
    return {
        "memory_only": True,
        "retry_executed": False,
        "replan_executed": False,
        "execution_performed": False,
        "execution_allowed": False,
    }


def _query_text_list(values: list[str] | None) -> list[str]:
    result: list[str] = []
    for raw in values or []:
        for part in str(raw or "").split(","):
            text = part.strip()
            if text and text not in result:
                result.append(text)
    return result


def _golden_memory_error(exc: ValueError) -> HTTPException:
    message = str(exc)
    if "not_found" in message:
        return HTTPException(status_code=404, detail=message)
    if "requires_draft" in message or "already_deprecated" in message or "supersedes" in message:
        return HTTPException(status_code=409, detail=message)
    return HTTPException(status_code=400, detail=message)


def _load_json_file(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError("task json must be an object")
    return payload


def _file_sort_time(path: Path) -> str:
    return datetime.fromtimestamp(path.stat().st_mtime).astimezone().isoformat(timespec="seconds")


def _iter_task_records() -> list[tuple[str, Path, dict[str, Any]]]:
    paths = ensure_workspace(WORKSPACE_DIR)
    records: list[tuple[str, Path, dict[str, Any]]] = []
    for location in TASK_LOCATIONS:
        for path in paths[location].glob("*.json"):
            task = _load_json_file(path)
            records.append((location, path, task))
    return records


def _task_sort_time(path: Path, task: dict[str, Any]) -> str:
    return str(task.get("updated_at") or "") or _file_sort_time(path)


def _find_task(task_id: str) -> tuple[str, Path, dict[str, Any]] | None:
    matches: list[tuple[str, Path, dict[str, Any]]] = []
    for location, path, task in _iter_task_records():
        current_id = str(task.get("task_id") or path.stem)
        if current_id == task_id or path.stem == task_id:
            matches.append((location, path, task))
    if not matches:
        return None
    matches.sort(key=lambda item: _task_sort_time(item[1], item[2]), reverse=True)
    return matches[0]


def _resolve_output_dir(task_id: str, task: dict[str, Any]) -> Path:
    output_dir_text = str(task.get("output_dir") or "").strip()
    output_dir = Path(output_dir_text) if output_dir_text else WORKSPACE_DIR / "outputs" / task_id
    if not output_dir.is_absolute():
        output_dir = PROJECT_ROOT / output_dir
    return output_dir


def _load_context_file(path: Path) -> dict[str, Any]:
    if not path.is_file():
        return {}
    try:
        return _load_json_file(path)
    except Exception:
        return {}


def _task_context(task_id: str, task: dict[str, Any], task_path: Path) -> dict[str, Any]:
    output_dir = _resolve_output_dir(task_id, task)
    for context_path in (output_dir / "context.json", task_path.parent / "context.json"):
        context = _load_context_file(context_path)
        if context:
            return context
    return {}


def _workflow_context(workflow_dir: Path) -> dict[str, Any]:
    return _load_context_file(workflow_dir / "context.json")


def _health_detail(context: dict[str, Any]) -> dict[str, Any]:
    checks = context.get("health_checks") if isinstance(context.get("health_checks"), list) else []
    summary = {"total": len(checks), "healthy": 0, "warning": 0, "failed": 0, "skipped": 0, "status": ""}
    for item in checks:
        if not isinstance(item, dict):
            continue
        status = str(item.get("status") or "")
        if status in summary:
            summary[status] += 1
    if summary["failed"]:
        summary["status"] = "failed"
    elif summary["warning"]:
        summary["status"] = "warning"
    elif summary["skipped"]:
        summary["status"] = "skipped"
    elif summary["healthy"]:
        summary["status"] = "healthy"
    latest = checks[-1] if checks and isinstance(checks[-1], dict) else {}
    return {
        "health_summary": summary,
        "latest_health_check": latest,
    }


def _control_detail(context: dict[str, Any]) -> dict[str, Any]:
    plan = context.get("execution_plan") if isinstance(context.get("execution_plan"), dict) else {}
    steps = plan.get("steps") if isinstance(plan.get("steps"), list) else []
    events = context.get("control_events") if isinstance(context.get("control_events"), list) else []
    skipped_steps = [step for step in steps if isinstance(step, dict) and str(step.get("status") or "") == "skipped"]
    waiting_steps = [step for step in steps if isinstance(step, dict) and str(step.get("status") or "") == "waiting_approval"]
    disabled_steps = [step for step in steps if isinstance(step, dict) and step.get("enabled") is False]
    latest_skip = skipped_steps[-1] if skipped_steps else {}
    latest_event = events[-1] if events and isinstance(events[-1], dict) else {}
    return {
        "control_summary": {
            "execution_scope": str(plan.get("execution_scope") or "task_default"),
            "auto_continue": bool(plan.get("auto_continue", False)),
            "approval_status": str(plan.get("approval_status") or "not_required"),
            "blocked_steps": plan.get("blocked_steps") if isinstance(plan.get("blocked_steps"), list) else [],
            "skipped_steps": len(skipped_steps),
            "disabled_steps": len(disabled_steps),
            "waiting_approval_steps": len(waiting_steps),
            "latest_skip_reason": str(latest_skip.get("skip_reason") or ""),
            "control_events": len(events),
        },
        "latest_control_event": latest_event,
    }


def _error_retry_detail(context: dict[str, Any]) -> dict[str, Any]:
    error_events = context.get("error_events") if isinstance(context.get("error_events"), list) else []
    retry_attempts = context.get("retry_attempts") if isinstance(context.get("retry_attempts"), list) else []
    latest_error = error_events[-1] if error_events and isinstance(error_events[-1], dict) else {}
    latest_retry = retry_attempts[-1] if retry_attempts and isinstance(retry_attempts[-1], dict) else {}
    return {
        "error_summary": {
            "total": len(error_events),
            "latest_error_type": str(latest_error.get("error_type") or ""),
            "latest_severity": str(latest_error.get("severity") or ""),
            "latest_retryable": bool(latest_error.get("retryable", False)),
            "latest_suggested_action": str(latest_error.get("suggested_action") or ""),
        },
        "latest_error_event": latest_error,
        "retry_summary": {
            "total": len(retry_attempts),
            "latest_status": str(latest_retry.get("status") or ""),
            "latest_error_type": str(latest_retry.get("error_type") or ""),
        },
        "latest_retry_attempt": latest_retry,
    }


def _failure_review_detail(context: dict[str, Any]) -> dict[str, Any]:
    raw_reviews = context.get("failure_reviews") if isinstance(context.get("failure_reviews"), list) else []
    reviews = [item for item in raw_reviews if isinstance(item, dict)]
    decision_log = context.get("human_decision_log") if isinstance(context.get("human_decision_log"), list) else []
    raw_candidates = context.get("replan_candidates") if isinstance(context.get("replan_candidates"), list) else []
    candidates = [
        normalize_replan_candidate_payload(item, context=context)
        for item in raw_candidates
        if isinstance(item, dict)
    ]
    candidate_summary = summarize_replan_candidate_payloads(candidates)
    raw_previews = context.get("candidate_apply_previews") if isinstance(context.get("candidate_apply_previews"), list) else []
    previews = [
        normalize_candidate_apply_preview_payload(item)
        for item in raw_previews
        if isinstance(item, dict)
    ]
    waiting_reviews = [
        item
        for item in reviews
        if str(item.get("status") or "") == "waiting_review" or str(item.get("decision") or "") == "need_human_review"
    ]
    latest = reviews[-1] if reviews else {}
    latest_candidate = candidates[-1] if candidates else {}
    latest_preview = previews[-1] if previews else {}
    latest_query = latest_preview or latest_candidate or latest
    failure_memory: list[dict[str, Any]] = []
    similar_failure_memory: list[dict[str, Any]] = []
    failure_memory_error = ""
    try:
        store = TaskContextStore(PROJECT_ROOT)
        failure_memory = store.get_recent_failure_memory()
        if latest_query:
            similar_failure_memory = store.find_similar_failure_memory_minimal(latest_query, limit=3)
    except Exception as exc:
        failure_memory_error = str(exc)
    return {
        "failure_review_summary": {
            "total": len(reviews),
            "waiting_review": len(waiting_reviews),
            "latest_review_id": str(latest.get("review_id") or ""),
            "latest_status": str(latest.get("status") or ""),
            "latest_decision": str(latest.get("decision") or ""),
            "latest_error_type": str(latest.get("error_type") or ""),
            "human_decisions": len([item for item in decision_log if isinstance(item, dict)]),
            "replan_candidates": candidate_summary["total"],
        },
        "replan_candidate_summary": candidate_summary,
        "failure_reviews": reviews,
        "human_decision_log": [item for item in decision_log if isinstance(item, dict)],
        "replan_candidates": candidates,
        "candidate_apply_previews": previews,
        "failure_memory": failure_memory,
        "similar_failure_memory": similar_failure_memory,
        "failure_memory_summary": {
            "total": len(failure_memory),
            "max_entries": 5,
            "phase": "v2.1_phase8",
            "memory_only": True,
            "execution_performed": False,
            "error": failure_memory_error,
        },
    }


def _task_log_path(task_id: str, output_dir: Path) -> Path:
    output_log = output_dir / "logs.txt"
    if output_log.exists():
        return output_log
    return WORKSPACE_DIR / "logs" / f"{task_id}.log"


def _task_file_path(task_id: str, task: dict[str, Any], name: str) -> Path:
    if name not in SAFE_TASK_FILES:
        raise HTTPException(status_code=400, detail=f"unsupported task file: {name}")
    output_dir = _resolve_output_dir(task_id, task)
    if name == "logs.txt":
        return _task_log_path(task_id, output_dir)
    output_path = output_dir / name
    if output_path.is_file():
        return output_path
    context_dir = str((task.get("metadata") or {}).get("context_dir") or (task.get("metadata") or {}).get("task_dir") or "") if isinstance(task.get("metadata"), dict) else ""
    if context_dir:
        context_path = Path(context_dir)
        if not context_path.is_absolute():
            context_path = PROJECT_ROOT / context_path
        if (context_path / name).is_file():
            return context_path / name
    return output_path


def _workflow_root() -> Path:
    path = WORKSPACE_DIR / "workflows"
    path.mkdir(parents=True, exist_ok=True)
    return path


def _task_package_root() -> Path:
    TASK_PACKAGE_ROOT.mkdir(parents=True, exist_ok=True)
    return TASK_PACKAGE_ROOT


def _task_package_dir(workflow_id: str) -> Path:
    return _task_package_root() / workflow_id


def _is_task_package(path: Path) -> bool:
    return (path / "package_index.json").is_file() and (path / "workflow_task.json").is_file()


def _workflow_dir(workflow_id: str) -> Path:
    if not workflow_id or "/" in workflow_id or "\\" in workflow_id or ".." in workflow_id:
        raise HTTPException(status_code=400, detail=f"invalid workflow_id: {workflow_id}")
    for path in (_workflow_root() / workflow_id, _task_package_root() / workflow_id):
        if path.is_dir():
            return path
    raise HTTPException(status_code=404, detail=f"Workflow not found: {workflow_id}")


def _workflow_json(path: Path) -> dict[str, Any]:
    if not path.is_file():
        return {}
    return _load_json_file(path)


def _workflow_status(workflow_dir: Path, workflow_result: dict[str, Any], workflow_state: dict[str, Any]) -> str:
    return str(workflow_result.get("status") or workflow_state.get("status") or "created")


def _workflow_updated_at(workflow_dir: Path) -> str:
    candidates = [
        workflow_dir / "workflow_result.json",
        workflow_dir / "workflow_state.json",
        workflow_dir / "workflow_task.json",
        workflow_dir / "package_index.json",
        workflow_dir / "result.json",
        workflow_dir / "logs.txt",
    ]
    existing = [path for path in candidates if path.exists()]
    if not existing:
        return _file_sort_time(workflow_dir)
    newest = max(existing, key=lambda item: item.stat().st_mtime)
    return _file_sort_time(newest)


def _workflow_package_dir(workflow_dir: Path) -> Path:
    return workflow_dir / "stages" / "08_package_outputs" / "final_package"


def _workflow_package_index_path(workflow_dir: Path) -> Path:
    package_index = workflow_dir / "package_index.json"
    if package_index.is_file():
        return package_index
    return _workflow_package_dir(workflow_dir) / "package_index.json"


def _workflow_summary(workflow_dir: Path) -> dict[str, Any]:
    workflow_result = _workflow_json(workflow_dir / "workflow_result.json")
    workflow_state = _workflow_json(workflow_dir / "workflow_state.json")
    workflow_task = _workflow_json(workflow_dir / "workflow_task.json")
    package_index = _workflow_json(_workflow_package_index_path(workflow_dir))
    workflow_id = str(
        workflow_result.get("workflow_id")
        or workflow_state.get("workflow_id")
        or workflow_task.get("workflow_id")
        or package_index.get("workflow_id")
        or workflow_dir.name
    )
    package_dir = _workflow_package_dir(workflow_dir)
    summary = package_index.get("summary") if isinstance(package_index.get("summary"), dict) else {}
    source = "workspace/tasks" if _is_task_package(workflow_dir) else "hermes_workspace/workflows"
    context = _workflow_context(workflow_dir)
    context_status = str(context.get("status") or "").strip()
    plan = context.get("execution_plan") if isinstance(context.get("execution_plan"), dict) else {}
    plan_steps = plan.get("steps") if isinstance(plan.get("steps"), list) else []
    failure_review_detail = _failure_review_detail(context)
    return {
        "workflow_id": workflow_id,
        "workflow_type": str(
            workflow_result.get("workflow_type")
            or workflow_state.get("workflow_type")
            or workflow_task.get("workflow_type")
            or workflow_task.get("template")
            or summary.get("template")
            or ""
        ),
        "task_type": "workflow_task",
        "status": context_status or str(workflow_result.get("status") or workflow_state.get("status") or workflow_task.get("status") or package_index.get("status") or "created"),
        "trace_id": str(context.get("trace_id") or ""),
        "plan_id": str(plan.get("plan_id") or ""),
        "planner_version": str(plan.get("planner_version") or ""),
        "plan_steps_count": len(plan_steps),
        **_health_detail(context),
        **_control_detail(context),
        **_error_retry_detail(context),
        "failure_review_summary": failure_review_detail["failure_review_summary"],
        "current_step": str(context.get("current_step") or ""),
        "error_reason": str(context.get("error_reason") or ""),
        "mode": str(workflow_result.get("mode") or workflow_task.get("mode") or summary.get("mode") or ""),
        "path": _relative_path(workflow_dir),
        "source": source,
        "package_path": _relative_path(workflow_dir) if source == "workspace/tasks" else "",
        "template": str(workflow_task.get("template") or workflow_task.get("workflow_type") or summary.get("template") or ""),
        "provider": str((workflow_task.get("video") or {}).get("provider") or summary.get("provider") or ""),
        "model": str((workflow_task.get("video") or {}).get("model") or summary.get("model") or ""),
        "created_at": str(workflow_task.get("created_at") or package_index.get("created_at") or ""),
        "updated_at": _workflow_updated_at(workflow_dir),
        "has_workflow_result": (workflow_dir / "workflow_result.json").is_file(),
        "has_workflow_state": (workflow_dir / "workflow_state.json").is_file(),
        "has_logs": (workflow_dir / "logs.txt").is_file(),
        "has_final_package": package_dir.is_dir(),
        "has_package_index": _workflow_package_index_path(workflow_dir).is_file(),
    }


def _stage_duration(stage_result: dict[str, Any]) -> str:
    started = str(stage_result.get("started_at") or "")
    finished = str(stage_result.get("finished_at") or "")
    if not started or not finished:
        return ""
    try:
        start_dt = datetime.fromisoformat(started)
        finish_dt = datetime.fromisoformat(finished)
        return f"{(finish_dt - start_dt).total_seconds():.3f}s"
    except ValueError:
        return ""


def _stage_duration_ms(stage_result: dict[str, Any]) -> int | None:
    started = str(stage_result.get("started_at") or "")
    finished = str(stage_result.get("finished_at") or "")
    if not started or not finished:
        return None
    try:
        start_dt = datetime.fromisoformat(started)
        finish_dt = datetime.fromisoformat(finished)
        return int((finish_dt - start_dt).total_seconds() * 1000)
    except ValueError:
        return None


def _summarize_mapping(value: Any) -> str:
    if not isinstance(value, dict) or not value:
        return "-"
    keys = list(value.keys())
    if len(keys) <= 4:
        return ", ".join(keys)
    return ", ".join(keys[:4]) + f", +{len(keys) - 4} more"


def _workflow_stage_details(workflow_dir: Path, workflow_result: dict[str, Any], workflow_state: dict[str, Any]) -> list[dict[str, Any]]:
    stage_items: list[dict[str, Any]] = []
    workflow_task = _workflow_json(workflow_dir / "workflow_task.json")
    task_stages = workflow_task.get("stages") if isinstance(workflow_task.get("stages"), list) else []
    if _is_task_package(workflow_dir) and task_stages:
        for index, item in enumerate(task_stages, start=1):
            if not isinstance(item, dict):
                continue
            name = str(item.get("name") or item.get("stage_type") or item.get("stage_id") or f"stage_{index}")
            status = str(item.get("status") or "pending")
            inputs = item.get("inputs") if isinstance(item.get("inputs"), dict) else {}
            outputs = item.get("outputs") if isinstance(item.get("outputs"), dict) else {}
            stage_items.append(
                {
                    "stage_index": int(item.get("index") if item.get("index") is not None else index),
                    "stage_id": str(item.get("stage_id") or name),
                    "stage_name": name,
                    "stage_type": str(item.get("stage_type") or name),
                    "status": status,
                    "duration": "",
                    "duration_ms": item.get("duration_ms"),
                    "retry_count": int(item.get("retry_count") or 0),
                    "stage_result": False,
                    "inputs": inputs,
                    "outputs": outputs,
                    "input_summary": str(item.get("input_summary") or _summarize_mapping(inputs)),
                    "output_summary": str(item.get("output_summary") or _summarize_mapping(outputs)),
                    "error": item.get("error"),
                }
            )
        return stage_items

    stages_dir = workflow_dir / "stages"
    result_stages = workflow_result.get("stages") if isinstance(workflow_result.get("stages"), list) else []
    known_ids = [str(item.get("stage_id") or "") for item in result_stages if isinstance(item, dict)]
    if stages_dir.is_dir():
        for path in sorted(stages_dir.iterdir()):
            if path.is_dir() and path.name not in known_ids:
                known_ids.append(path.name)

    state_stages = workflow_state.get("stages") if isinstance(workflow_state.get("stages"), dict) else {}
    for index, stage_id in enumerate(known_ids, start=1):
        if not stage_id:
            continue
        stage_result_path = stages_dir / stage_id / "stage_result.json"
        stage_result = _workflow_json(stage_result_path)
        fallback = next((item for item in result_stages if isinstance(item, dict) and item.get("stage_id") == stage_id), {})
        inputs = stage_result.get("inputs") if isinstance(stage_result.get("inputs"), dict) else {}
        outputs = stage_result.get("outputs") if isinstance(stage_result.get("outputs"), dict) else {}
        stage_type = str(stage_result.get("stage_type") or fallback.get("stage_type") or "")
        stage_items.append(
            {
                "stage_index": index,
                "stage_id": stage_id,
                "stage_name": stage_type,
                "stage_type": stage_type,
                "status": str(stage_result.get("status") or fallback.get("status") or state_stages.get(stage_id) or "pending"),
                "duration": _stage_duration(stage_result),
                "duration_ms": _stage_duration_ms(stage_result),
                "retry_count": int(stage_result.get("retry_count") or 0),
                "stage_result": stage_result_path.is_file(),
                "inputs": inputs,
                "outputs": outputs,
                "input_summary": _summarize_mapping(inputs),
                "output_summary": _summarize_mapping(outputs),
                "error": stage_result.get("error"),
            }
        )
    return stage_items


def _workflow_failures(workflow_dir: Path) -> dict[str, Any]:
    workflow_result = _workflow_json(workflow_dir / "workflow_result.json")
    workflow_state = _workflow_json(workflow_dir / "workflow_state.json")
    stages = _workflow_stage_details(workflow_dir, workflow_result, workflow_state)
    failures = []
    for stage in stages:
        if str(stage.get("status") or "").lower() == "failed" or stage.get("error"):
            error = stage.get("error") if isinstance(stage.get("error"), dict) else {}
            failures.append(
                {
                    "stage_index": stage.get("stage_index"),
                    "stage_id": stage.get("stage_id"),
                    "stage_name": stage.get("stage_name"),
                    "stage_type": stage.get("stage_type"),
                    "status": stage.get("status"),
                    "error_type": str(error.get("type") or error.get("detail") or "Error"),
                    "error_message": str(error.get("message") or error or ""),
                    "stage_result_path": f"stages/{stage.get('stage_id')}/stage_result.json",
                }
            )
    workflow_error = workflow_result.get("error") if isinstance(workflow_result.get("error"), dict) else {}
    return {
        "workflow_id": workflow_result.get("workflow_id") or workflow_state.get("workflow_id") or workflow_dir.name,
        "workflow_type": workflow_result.get("workflow_type") or workflow_state.get("workflow_type") or "",
        "status": _workflow_status(workflow_dir, workflow_result, workflow_state),
        "failed_stage": workflow_result.get("failed_stage"),
        "error_type": str(workflow_error.get("type") or workflow_error.get("detail") or ("Error" if workflow_error else "")),
        "error_message": str(workflow_error.get("message") or ""),
        "failures": failures,
        "has_failures": bool(failures),
    }


def _safe_workflow_file_path(workflow_dir: Path, relative_file_path: str) -> Path:
    requested = str(relative_file_path or "").strip()
    if not requested:
        raise HTTPException(status_code=400, detail="path is required")
    path_obj = Path(requested)
    if path_obj.is_absolute() or path_obj.drive:
        raise HTTPException(status_code=400, detail=f"absolute workflow file paths are not allowed: {requested}")
    if any(part == ".." for part in path_obj.parts):
        raise HTTPException(status_code=400, detail=f"path traversal is not allowed: {requested}")
    if path_obj.suffix.lower() not in SAFE_WORKFLOW_FILE_SUFFIXES:
        raise HTTPException(status_code=400, detail=f"unsupported workflow file type: {path_obj.suffix or '(none)'}")
    workflow_resolved = workflow_dir.resolve()
    resolved = (workflow_dir / path_obj).resolve()
    try:
        resolved.relative_to(workflow_resolved)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"workflow file path escapes workflow directory: {requested}") from exc
    return resolved


def _open_folder(folder: Path, missing_message: str) -> None:
    if not folder.is_dir():
        raise HTTPException(status_code=404, detail=missing_message)
    try:
        if hasattr(os, "startfile"):
            os.startfile(str(folder))  # type: ignore[attr-defined]
        else:
            opener = shutil.which("xdg-open") or shutil.which("open")
            if not opener:
                raise RuntimeError("opening folders is not supported in this environment")
            subprocess.Popen([opener, str(folder)])
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"failed to open folder: {exc}") from exc


def _workflow_preview_payload(request: CreateWorkflowRequest) -> dict[str, Any]:
    video_payload = request.video.dict()
    video_request = normalize_video_request({**video_payload, "prompt": request.prompt or request.video.prompt})
    timestamp = now_iso()
    return {
        "task_type": "workflow_task",
        "workflow_type": request.template,
        "workflow_id": request.workflow_id,
        "template": request.template,
        "mode": request.mode,
        "status": "created",
        "prompt": request.prompt,
        "inputs": {
            "reference_video": None,
            "product_images": [],
            "user_goal": request.prompt,
            "duration": video_request["duration_sec"],
            "aspect_ratio": video_request["aspect_ratio"],
        },
        "video": video_request,
        "created_by": "hermes_console_v1.4",
        "created_at": timestamp,
        "updated_at": timestamp,
        "stages": [
            {
                "index": 0,
                "name": "create_workflow_task",
                "status": "success",
                "input_summary": "Console form submission",
                "output_summary": "workflow_task.json created",
                "duration_ms": 0,
                "retry_count": 0,
            },
            {
                "index": 1,
                "name": "video_provider_preview",
                "status": "pending",
                "input_summary": f"{video_request['provider']} request pending",
                "output_summary": "-",
                "duration_ms": None,
                "retry_count": 0,
            },
        ],
        "fail_policy": {"type": "stop_on_fail"},
        "final_notify": {"type": "console"},
    }


def _write_json_file(path: Path, payload: dict[str, Any]) -> str:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return _relative_path(path)


def _validate_create_workflow_request(request: CreateWorkflowRequest, normalized_video: dict[str, Any]) -> None:
    workflow_id = str(request.workflow_id or "").strip()
    if not workflow_id:
        raise HTTPException(status_code=400, detail="workflow_id is required")
    if "/" in workflow_id or "\\" in workflow_id or ".." in workflow_id:
        raise HTTPException(status_code=400, detail=f"invalid workflow_id: {workflow_id}")
    if not str(request.prompt or "").strip():
        raise HTTPException(status_code=400, detail="prompt is required")
    if int(normalized_video.get("duration_sec") or 0) <= 0:
        raise HTTPException(status_code=400, detail="duration_sec must be positive")
    if not str(normalized_video.get("aspect_ratio") or "").strip():
        raise HTTPException(status_code=400, detail="aspect_ratio is required")


def _capability_error_response(errors: Any) -> dict[str, Any]:
    if isinstance(errors, list) and errors:
        first = errors[0] if isinstance(errors[0], dict) else {"message": str(errors[0])}
        return {
            "type": "CapabilityValidationError",
            "message": str(first.get("message") or first),
            "errors": errors,
        }
    return {"type": "CapabilityValidationError", "message": "Video provider capability validation failed."}


def _create_workflow_task_package(
    request: CreateWorkflowRequest,
    workflow_task: dict[str, Any],
    provider_payload: dict[str, Any],
    capability_snapshot: dict[str, Any],
) -> dict[str, Any]:
    workflow_id = str(workflow_task["workflow_id"])
    package_dir = _task_package_dir(workflow_id)
    if package_dir.exists() or (_workflow_root() / workflow_id).exists():
        raise HTTPException(status_code=409, detail=f"workflow_id already exists: {workflow_id}")

    timestamp = str(workflow_task["created_at"])
    video_request = workflow_task["video"]
    package_dir.mkdir(parents=True, exist_ok=False)

    execution_plan = {
        "workflow_id": workflow_id,
        "status": "pending",
        "plan": [],
        "created_at": timestamp,
        "updated_at": timestamp,
        "note": "Execution plan has not been generated yet.",
    }
    skill_task = {
        "workflow_id": workflow_id,
        "status": "pending",
        "skill": None,
        "task": None,
        "created_at": timestamp,
        "updated_at": timestamp,
        "note": "Skill task has not been generated yet.",
    }
    provider_request = {
        "workflow_id": workflow_id,
        "status": "created",
        "provider_type": "video",
        "request": video_request,
        "capabilities_snapshot": capability_snapshot,
        "created_at": timestamp,
        "updated_at": timestamp,
    }
    provider_payload_file = {
        "workflow_id": workflow_id,
        "status": str(provider_payload.get("status") or "preview"),
        "provider": video_request["provider"],
        "payload_preview": provider_payload.get("payload_preview", provider_payload),
        "validation": provider_payload.get("validation"),
        "created_at": timestamp,
        "updated_at": timestamp,
    }
    adapter_result = {
        "workflow_id": workflow_id,
        "provider": video_request["provider"],
        "model": video_request["model"],
        "status": "created",
        "job_id": None,
        "video_url": None,
        "local_path": None,
        "raw_result": {},
        "error": None,
        "created_at": timestamp,
        "updated_at": timestamp,
    }
    result = {
        "workflow_id": workflow_id,
        "status": "created",
        "artifacts": [],
        "error": None,
        "created_at": timestamp,
        "updated_at": timestamp,
        "note": "Workflow task package created. Execution has not started yet.",
    }
    package_index = {
        "workflow_id": workflow_id,
        "package_path": _relative_path(package_dir),
        "status": "created",
        "created_at": timestamp,
        "updated_at": timestamp,
        "files": {
            "workflow_task": "workflow_task.json",
            "execution_plan": "execution_plan.json",
            "skill_task": "skill_task.json",
            "provider_request": "provider_request.json",
            "provider_payload": "provider_payload.json",
            "adapter_result": "adapter_result.json",
            "result": "result.json",
            "logs": "logs.txt",
        },
        "summary": {
            "template": workflow_task["template"],
            "mode": workflow_task["mode"],
            "provider": video_request["provider"],
            "model": video_request["model"],
            "prompt": workflow_task["prompt"],
        },
    }
    logs = "\n".join(
        [
            f"[{timestamp}] Hermes Console V1.4 created workflow task package.",
            f"[{timestamp}] workflow_id={workflow_id}",
            f"[{timestamp}] template={workflow_task['template']}",
            f"[{timestamp}] mode={workflow_task['mode']}",
            f"[{timestamp}] provider={video_request['provider']}",
            f"[{timestamp}] status=created",
            "",
        ]
    )

    files = {
        "workflow_task": _write_json_file(package_dir / "workflow_task.json", workflow_task),
        "package_index": _write_json_file(package_dir / "package_index.json", package_index),
        "execution_plan": _write_json_file(package_dir / "execution_plan.json", execution_plan),
        "skill_task": _write_json_file(package_dir / "skill_task.json", skill_task),
        "provider_request": _write_json_file(package_dir / "provider_request.json", provider_request),
        "provider_payload": _write_json_file(package_dir / "provider_payload.json", provider_payload_file),
        "adapter_result": _write_json_file(package_dir / "adapter_result.json", adapter_result),
        "result": _write_json_file(package_dir / "result.json", result),
    }
    (package_dir / "logs.txt").write_text(logs, encoding="utf-8")
    files["logs"] = _relative_path(package_dir / "logs.txt")
    safe_context_call(
        "create workflow task context",
        TaskContextStore().ensure_context_for_legacy_task,
        workflow_task,
        source="console",
        task_path=package_dir / "workflow_task.json",
        task_dir=package_dir,
        output_dir=package_dir,
        dry_run=str(workflow_task.get("mode") or "").lower() != "real_run",
    )
    if (package_dir / "standard_task_request.json").is_file():
        files["standard_task_request"] = _relative_path(package_dir / "standard_task_request.json")
    if (package_dir / "context.json").is_file():
        files["context"] = _relative_path(package_dir / "context.json")
    return {"package_dir": package_dir, "files": files}


def _review_package_root() -> Path:
    REVIEW_PACKAGE_ROOT.mkdir(parents=True, exist_ok=True)
    return REVIEW_PACKAGE_ROOT


def _validate_review_id(review_id: str) -> str:
    value = str(review_id or "").strip()
    if not value:
        raise HTTPException(status_code=400, detail="review_id is required")
    if "/" in value or "\\" in value or ".." in value:
        raise HTTPException(status_code=400, detail=f"invalid review_id: {value}")
    return value


def _generate_review_id() -> str:
    return f"review_{datetime.now().strftime('%Y%m%d_%H%M%S_%f')}"


def _review_package_dir(review_id: str) -> Path:
    return _review_package_root() / _validate_review_id(review_id)


def _review_request_payload(request: ReviewRequest) -> dict[str, Any]:
    payload = normalize_review_request(request.dict())
    if not payload.get("review_id"):
        payload["review_id"] = _generate_review_id()
    if payload.get("auto_trigger"):
        raise HTTPException(status_code=400, detail="auto_trigger must be false in Cross-Review Skeleton V1.0")
    if not payload.get("review_enabled"):
        payload["review_mode"] = "disabled"
    elif payload.get("review_mode") == "disabled":
        payload["review_mode"] = "optional"
    return payload


def _merge_review_result(review_result: dict[str, Any]) -> dict[str, Any]:
    timestamp = now_iso()
    return {
        "review_id": str(review_result.get("review_id") or ""),
        "status": str(review_result.get("status") or "success"),
        "reviewers": [
            {
                "provider": str(review_result.get("provider") or ""),
                "model": str(review_result.get("model") or ""),
                "decision": str(review_result.get("decision") or ""),
            }
        ],
        "merged_decision": str(review_result.get("decision") or "skipped"),
        "merged_summary": str(review_result.get("summary") or ""),
        "merged_must_fix": review_result.get("must_fix") if isinstance(review_result.get("must_fix"), list) else [],
        "merged_risk_items": review_result.get("risk_items") if isinstance(review_result.get("risk_items"), list) else [],
        "merged_can_defer": review_result.get("can_defer") if isinstance(review_result.get("can_defer"), list) else [],
        "created_at": str(review_result.get("created_at") or timestamp),
        "updated_at": timestamp,
    }


def _write_review_package(
    review_request: dict[str, Any],
    review_payload: dict[str, Any],
    review_result: dict[str, Any],
    merged_review: dict[str, Any],
) -> dict[str, Any]:
    review_id = _validate_review_id(str(review_request.get("review_id") or ""))
    review_dir = _review_package_dir(review_id)
    if review_dir.exists():
        raise HTTPException(status_code=409, detail=f"review_id already exists: {review_id}")
    review_dir.mkdir(parents=True, exist_ok=False)
    timestamp = now_iso()
    files = {
        "review_request": _write_json_file(review_dir / "review_request.json", review_request),
        "review_payload": _write_json_file(review_dir / "review_payload.json", review_payload),
        "review_result": _write_json_file(review_dir / "review_result.json", review_result),
        "merged_review": _write_json_file(review_dir / "merged_review.json", merged_review),
    }
    logs = "\n".join(
        [
            f"[{timestamp}] Hermes Cross-Review Skeleton V1.0 created review package.",
            f"[{timestamp}] review_id={review_id}",
            f"[{timestamp}] provider={review_request.get('provider')}",
            f"[{timestamp}] review_enabled={review_request.get('review_enabled')}",
            f"[{timestamp}] auto_trigger=false",
            f"[{timestamp}] status={review_result.get('status')}",
            f"[{timestamp}] decision={review_result.get('decision')}",
            "",
        ]
    )
    (review_dir / "logs.txt").write_text(logs, encoding="utf-8")
    files["logs"] = _relative_path(review_dir / "logs.txt")
    return {"review_dir": review_dir, "files": files}


def _load_review_package(review_id: str) -> dict[str, Any]:
    review_dir = _review_package_dir(review_id)
    if not review_dir.is_dir():
        raise HTTPException(status_code=404, detail=f"Review not found: {review_id}")
    files = {
        "review_request": review_dir / "review_request.json",
        "review_payload": review_dir / "review_payload.json",
        "review_result": review_dir / "review_result.json",
        "merged_review": review_dir / "merged_review.json",
        "logs": review_dir / "logs.txt",
    }
    return {
        "review_id": review_id,
        "review_path": _relative_path(review_dir),
        "review_request": _workflow_json(files["review_request"]),
        "review_payload": _workflow_json(files["review_payload"]),
        "review_result": _workflow_json(files["review_result"]),
        "merged_review": _workflow_json(files["merged_review"]),
        "logs": files["logs"].read_text(encoding="utf-8") if files["logs"].is_file() else "",
        "files": {key: _relative_path(path) for key, path in files.items() if path.exists()},
    }


def _task_detail(task_id: str) -> dict[str, Any]:
    found = _find_task(task_id)
    if found is None:
        raise HTTPException(status_code=404, detail=f"task not found: {task_id}")

    location, task_path, task = found
    resolved_task_id = str(task.get("task_id") or task_path.stem)
    output_dir = _resolve_output_dir(resolved_task_id, task)
    result_path = output_dir / "result.json"
    adapter_result_path = output_dir / "adapter_result.json"
    execution_plan_path = output_dir / "execution_plan.json"
    log_path = _task_log_path(resolved_task_id, output_dir)
    context = _task_context(resolved_task_id, task, task_path)
    plan = context.get("execution_plan") if isinstance(context.get("execution_plan"), dict) else {}
    plan_steps = plan.get("steps") if isinstance(plan.get("steps"), list) else []
    failure_review_detail = _failure_review_detail(context)

    return {
        "task_id": resolved_task_id,
        "status": str(context.get("status") or task.get("status") or ""),
        "trace_id": str(context.get("trace_id") or ""),
        "current_step": context.get("current_step"),
        "error_reason": context.get("error_reason"),
        "output_files": context.get("output_files") if isinstance(context.get("output_files"), list) else [],
        **_health_detail(context),
        **_control_detail(context),
        **_error_retry_detail(context),
        **failure_review_detail,
        "plan_id": str(plan.get("plan_id") or ""),
        "planner_version": str(plan.get("planner_version") or ""),
        "execution_plan_path": _relative_path(execution_plan_path)
        if execution_plan_path.is_file()
        else _relative_path(task_path.parent / "execution_plan.json")
        if (task_path.parent / "execution_plan.json").is_file()
        else "",
        "plan_steps_count": len(plan_steps),
        "step_statuses": [
            {
                "step_id": str(step.get("step_id") or ""),
                "step_name": str(step.get("step_name") or ""),
                "status": str(step.get("status") or ""),
            }
            for step in plan_steps
            if isinstance(step, dict)
        ],
        "prompt": str(task.get("prompt") or task.get("user_request") or ""),
        "path": _relative_path(task_path),
        "location": location,
        "created_at": str(task.get("created_at") or "unknown"),
        "updated_at": str(context.get("updated_at") or task.get("updated_at") or "unknown"),
        "output_dir": _relative_path(output_dir),
        "files": {
            "result_json": result_path.is_file(),
            "adapter_result_json": adapter_result_path.is_file(),
            "execution_plan_json": execution_plan_path.is_file() or (task_path.parent / "execution_plan.json").is_file(),
            "logs_txt": log_path.is_file(),
            "context_json": (output_dir / "context.json").is_file() or (task_path.parent / "context.json").is_file(),
            "standard_task_request_json": (output_dir / "standard_task_request.json").is_file()
            or (task_path.parent / "standard_task_request.json").is_file(),
            "outputs_dir": output_dir.is_dir(),
        },
    }


@app.get("/health")
def health() -> dict[str, Any]:
    return {"ok": True, "service": "hermes_api", "version": APP_VERSION}


@app.post("/api/tasks")
@app.post("/tasks")
def create_task(request: CreateTaskRequest) -> dict[str, Any]:
    paths = ensure_workspace(WORKSPACE_DIR)
    task_id = str(request.task_id or "").strip() or generate_v09_task_id()
    timestamp = now_iso()
    output_dir = paths["outputs"] / task_id
    task = {
        "task_id": task_id,
        "status": "created",
        "task_type": request.type,
        "type": request.type,
        "prompt": request.prompt,
        "real_run": bool(request.real_run),
        "run_mode": "real_run" if request.real_run else "dry_run",
        "output_dir": str(output_dir),
        "params": request.params,
        "execution_scope": request.execution_scope,
        "allowed_steps": request.allowed_steps,
        "blocked_steps": request.blocked_steps,
        "auto_continue": request.auto_continue,
        "requires_approval": request.requires_approval,
        "approval_status": request.approval_status,
        "metadata": {
            "source": "console",
            "params": {
                **request.params,
                "execution_scope": request.execution_scope,
                "allowed_steps": request.allowed_steps,
                "blocked_steps": request.blocked_steps,
                "auto_continue": request.auto_continue,
                "requires_approval": request.requires_approval,
                "approval_status": request.approval_status,
            },
        },
        "created_at": timestamp,
        "updated_at": timestamp,
    }
    task_path = paths["inbox"] / f"{task_id}.json"
    if task_path.exists():
        raise HTTPException(status_code=409, detail=f"task already exists: {task_id}")
    save_task_json(task, task_path)
    output_dir.mkdir(parents=True, exist_ok=True)
    save_task_json(task, output_dir / "task.json")
    safe_context_call(
        "create console task context",
        TaskContextStore().ensure_context_for_legacy_task,
        task,
        source="console",
        task_path=task_path,
        task_dir=output_dir,
        output_dir=output_dir,
        dry_run=not bool(request.real_run),
    )
    return {
        "ok": True,
        "task_id": task_id,
        "status": "created",
        "path": _relative_path(task_path),
        "context_path": _relative_path(output_dir / "context.json") if (output_dir / "context.json").is_file() else "",
    }


@app.get("/api/tasks")
@app.get("/tasks")
def list_tasks() -> dict[str, Any]:
    tasks_by_id: dict[str, dict[str, Any]] = {}
    errors: list[dict[str, str]] = []

    paths = ensure_workspace(WORKSPACE_DIR)
    for location in TASK_LOCATIONS:
        for path in paths[location].glob("*.json"):
            try:
                task = _load_json_file(path)
                task_id = str(task.get("task_id") or path.stem)
                updated_at = _task_sort_time(path, task)
                context = _task_context(task_id, task, path)
                failure_review_detail = _failure_review_detail(context)
                item = {
                    "task_id": task_id,
                    "status": str(context.get("status") or task.get("status") or ""),
                    "trace_id": str(context.get("trace_id") or ""),
                    "current_step": str(context.get("current_step") or ""),
                    "error_reason": str(context.get("error_reason") or ""),
                    "failure_review_summary": failure_review_detail["failure_review_summary"],
                    "location": location,
                    "updated_at": updated_at,
                    "path": _relative_path(path),
                    "_sort_time": updated_at or _file_sort_time(path),
                }
                previous = tasks_by_id.get(task_id)
                if previous is None or str(item["_sort_time"]) > str(previous.get("_sort_time") or ""):
                    tasks_by_id[task_id] = item
            except Exception as exc:
                errors.append({"path": _relative_path(path), "error": str(exc)})

    tasks = list(tasks_by_id.values())
    tasks.sort(key=lambda item: str(item.get("_sort_time") or ""), reverse=True)
    for item in tasks:
        item.pop("_sort_time", None)
    return {"ok": True, "tasks": tasks, "errors": errors}


@app.get("/api/tasks/{task_id}")
@app.get("/tasks/{task_id}")
def get_task(task_id: str) -> dict[str, Any]:
    return {"ok": True, "task": _task_detail(task_id)}


@app.post("/api/failure-reviews/action")
@app.post("/failure-reviews/action")
def apply_failure_review_action(request: FailureReviewActionRequest) -> dict[str, Any]:
    task_id = str(request.task_id or "").strip()
    review_id = str(request.review_id or "").strip()
    if not task_id:
        raise HTTPException(status_code=400, detail="task_id is required")
    if not review_id:
        raise HTTPException(status_code=400, detail="review_id is required")
    store = TaskContextStore(PROJECT_ROOT)
    try:
        result = store.apply_human_review_action(
            task_id,
            review_id,
            request.action,
            reason=request.reason,
            operator=request.operator or "local_user",
            metadata=request.metadata,
        )
    except ValueError as exc:
        raise HTTPException(status_code=409 if "already handled" in str(exc) else 400, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    context = result["context"]
    candidates = store.list_replan_candidates(context.task_id)
    return {
        "ok": True,
        "task_id": context.task_id,
        "review_id": review_id,
        "action": request.action,
        "updated_review": result["updated_review"],
        "context_status": context.status,
        "human_decision_log_entry": result["human_decision_log_entry"],
        "replan_candidate": result["replan_candidate"],
        "replan_candidate_summary": store.summarize_replan_candidates(candidates),
        "retry_executed": False,
        "replan_executed": False,
    }


@app.get("/api/replan-candidates")
@app.get("/replan-candidates")
def list_replan_candidates(
    task_id: str = Query(...),
    status: str | None = Query(None),
    candidate_type: str | None = Query(None, alias="type"),
    source_review_id: str | None = Query(None),
    source_decision_id: str | None = Query(None),
) -> dict[str, Any]:
    task_id_text = str(task_id or "").strip()
    if not task_id_text:
        raise HTTPException(status_code=400, detail="task_id is required")
    store = TaskContextStore(PROJECT_ROOT)
    try:
        candidates = store.list_replan_candidates(
            task_id_text,
            status=status,
            candidate_type=candidate_type,
            source_review_id=source_review_id,
            source_decision_id=source_decision_id,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {
        "ok": True,
        "task_id": task_id_text,
        "candidates": candidates,
        "replan_candidate_summary": store.summarize_replan_candidates(candidates),
        "retry_executed": False,
        "replan_executed": False,
    }


@app.post("/api/replan-candidates/status")
@app.post("/replan-candidates/status")
def update_replan_candidate_status(request: ReplanCandidateStatusRequest) -> dict[str, Any]:
    task_id = str(request.task_id or "").strip()
    candidate_id = str(request.candidate_id or "").strip()
    if not task_id:
        raise HTTPException(status_code=400, detail="task_id is required")
    if not candidate_id:
        raise HTTPException(status_code=400, detail="candidate_id is required")
    store = TaskContextStore(PROJECT_ROOT)
    try:
        updated_candidate = store.update_replan_candidate_status(
            task_id,
            candidate_id,
            request.status,
            reason=request.reason,
            operator=request.operator or "local_user",
        )
        candidates = store.list_replan_candidates(task_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        message = str(exc)
        if "not found" in message:
            raise HTTPException(status_code=404, detail=message) from exc
        raise HTTPException(status_code=409 if "transition" in message or "already" in message else 400, detail=message) from exc
    return {
        "ok": True,
        "task_id": task_id,
        "candidate_id": candidate_id,
        "updated_candidate": updated_candidate,
        "replan_candidate_summary": store.summarize_replan_candidates(candidates),
        "retry_executed": False,
        "replan_executed": False,
        "execution_performed": False,
    }


@app.get("/api/candidate-apply-previews")
@app.get("/candidate-apply-previews")
def list_candidate_apply_previews(
    task_id: str = Query(...),
    candidate_id: str | None = Query(None),
    status: str | None = Query(None),
) -> dict[str, Any]:
    task_id_text = str(task_id or "").strip()
    if not task_id_text:
        raise HTTPException(status_code=400, detail="task_id is required")
    store = TaskContextStore(PROJECT_ROOT)
    try:
        previews = store.list_candidate_apply_previews(task_id_text, candidate_id=candidate_id, status=status)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=f"task_context_not_found: task_id={task_id_text} detail={exc}") from exc
    return {
        "ok": True,
        "task_id": task_id_text,
        "candidate_id": str(candidate_id or ""),
        "previews": previews,
        "execution_allowed": False,
        "retry_executed": False,
        "replan_executed": False,
        "execution_performed": False,
    }


@app.post("/api/candidate-apply-previews/create")
@app.post("/candidate-apply-previews/create")
def create_candidate_apply_preview(request: CandidateApplyPreviewCreateRequest) -> dict[str, Any]:
    task_id = str(request.task_id or "").strip()
    candidate_id = str(request.candidate_id or "").strip()
    if not task_id:
        raise HTTPException(status_code=400, detail="task_id is required")
    if not candidate_id:
        raise HTTPException(status_code=400, detail="candidate_id is required")
    store = TaskContextStore(PROJECT_ROOT)
    selector = {
        "trace_id": request.trace_id,
        "source_review_id": request.source_review_id,
        "source_decision_id": request.source_decision_id,
        "plan_id": request.plan_id,
        "step_id": request.step_id,
    }
    try:
        preview = store.create_candidate_apply_preview_for_candidate(
            task_id,
            candidate_id,
            reason=request.reason,
            operator=request.operator or "local_user",
            selector=selector,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        message = str(exc)
        if "candidate_not_found" in message:
            raise HTTPException(status_code=404, detail=message) from exc
        if "candidate_not_selected" in message:
            raise HTTPException(status_code=409, detail=message) from exc
        raise HTTPException(status_code=400, detail=message) from exc
    return {
        "ok": True,
        "task_id": task_id,
        "candidate_id": candidate_id,
        "preview": preview,
        "execution_allowed": False,
        "retry_executed": False,
        "replan_executed": False,
        "execution_performed": False,
    }


@app.post("/api/candidate-apply-previews/status")
@app.post("/candidate-apply-previews/status")
def update_candidate_apply_preview_status(request: CandidateApplyPreviewStatusRequest) -> dict[str, Any]:
    task_id = str(request.task_id or "").strip()
    preview_id = str(request.preview_id or "").strip()
    if not task_id:
        raise HTTPException(status_code=400, detail="task_id is required")
    if not preview_id:
        raise HTTPException(status_code=400, detail="preview_id is required")
    store = TaskContextStore(PROJECT_ROOT)
    try:
        preview = store.update_candidate_apply_preview_status(
            task_id,
            preview_id,
            request.status,
            reason=request.reason,
            operator=request.operator or "local_user",
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=f"task_context_not_found: task_id={task_id} detail={exc}") from exc
    except ValueError as exc:
        message = str(exc)
        if "not found" in message:
            raise HTTPException(status_code=404, detail=message) from exc
        raise HTTPException(status_code=409 if "terminal" in message or "transition" in message or "already" in message else 400, detail=message) from exc
    return {
        "ok": True,
        "task_id": task_id,
        "preview_id": preview_id,
        "preview": preview,
        "execution_allowed": False,
        "retry_executed": False,
        "replan_executed": False,
        "execution_performed": False,
    }


@app.get("/api/failure-memory")
@app.get("/failure-memory")
def list_failure_memory(limit: int = Query(5, ge=1, le=5)) -> dict[str, Any]:
    store = TaskContextStore(PROJECT_ROOT)
    try:
        entries = store.get_recent_failure_memory(limit=limit)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"failure_memory_read_failed: {exc}") from exc
    return {
        "ok": True,
        "entries": entries,
        "failure_memory_path": _relative_path(store.failure_memory_path()),
        "max_entries": 5,
        "memory_only": True,
        "retry_executed": False,
        "replan_executed": False,
        "execution_performed": False,
    }


@app.post("/api/failure-memory/append")
@app.post("/failure-memory/append")
def append_failure_memory(request: FailureMemoryAppendRequest) -> dict[str, Any]:
    store = TaskContextStore(PROJECT_ROOT)
    entry = request.dict()
    try:
        memory_entry = store.append_failure_memory(entry)
        entries = store.get_recent_failure_memory()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"failure_memory_append_invalid: {exc}") from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"failure_memory_append_failed: {exc}") from exc
    return {
        "ok": True,
        "memory_entry": memory_entry,
        "entries": entries,
        "failure_memory_path": _relative_path(store.failure_memory_path()),
        "max_entries": 5,
        "memory_only": True,
        "retry_executed": False,
        "replan_executed": False,
        "execution_performed": False,
    }


@app.get("/api/failure-memory/similar")
@app.get("/failure-memory/similar")
def find_similar_failure_memory(
    error_type: str | None = Query(None),
    step_id: str | None = Query(None),
    action_type: str | None = Query(None),
    candidate_action_type: str | None = Query(None),
    human_decision: str | None = Query(None),
    provider_error: bool = Query(False),
    timeout: bool = Query(False),
    validation_error: bool = Query(False),
    limit: int = Query(3, ge=1, le=3),
) -> dict[str, Any]:
    store = TaskContextStore(PROJECT_ROOT)
    query = {
        "error_type": str(error_type or ""),
        "step_id": str(step_id or ""),
        "action_type": str(action_type or ""),
        "candidate_action_type": str(candidate_action_type or ""),
        "human_decision": str(human_decision or ""),
        "provider_error": bool(provider_error),
        "timeout": bool(timeout),
        "validation_error": bool(validation_error),
    }
    try:
        matches = store.find_similar_failure_memory_minimal(query, limit=limit)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"failure_memory_similar_failed: {exc}") from exc
    return {
        "ok": True,
        "query": query,
        "matches": matches,
        "memory_only": True,
        "rule_based": True,
        "retry_executed": False,
        "replan_executed": False,
        "execution_performed": False,
    }


@app.get("/api/golden-memory")
@app.get("/golden-memory")
def list_golden_memory(
    status: str | None = Query(None),
    pinned: bool | None = Query(None),
) -> dict[str, Any]:
    status_text = str(status or "").strip().lower()
    if status_text == "all":
        status_text = ""
    if status_text and status_text not in {"draft", "approved", "deprecated"}:
        raise HTTPException(status_code=400, detail=f"unsupported_golden_memory_status_filter: {status_text}")
    store = _golden_memory_store()
    try:
        entries = store.list_memories(status=status_text or None)
        if pinned is not None:
            entries = [item for item in entries if bool(item.get("pinned")) == pinned]
        limit_warning = store.validate_limit_warning()
    except ValueError as exc:
        raise _golden_memory_error(exc) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"golden_memory_list_failed: {exc}") from exc
    entries.sort(key=lambda item: str(item.get("updated_at") or ""), reverse=True)
    return {
        "ok": True,
        "entries": entries,
        "count": len(entries),
        "limit_warning": limit_warning,
        "golden_memory_path": _relative_path(store.path),
        **_golden_memory_boundary_flags(),
    }


@app.get("/api/golden-memory/relevant")
@app.get("/golden-memory/relevant")
def find_relevant_golden_memory(
    source_type: str | None = Query(None),
    task_id: str | None = Query(None),
    review_id: str | None = Query(None),
    step_id: str | None = Query(None),
    error_type: str | None = Query(None),
    action_type: str | None = Query(None),
    candidate_action_type: str | None = Query(None),
    scope: str | None = Query(None),
    tags: list[str] | None = Query(None),
    human_decision: str | None = Query(None),
    limit: int = Query(2, ge=1),
) -> dict[str, Any]:
    context = {
        "source_type": str(source_type or "").strip(),
        "task_id": str(task_id or "").strip(),
        "review_id": str(review_id or "").strip(),
        "step_id": str(step_id or "").strip(),
        "error_type": str(error_type or "").strip(),
        "action_type": str(action_type or "").strip(),
        "candidate_action_type": str(candidate_action_type or "").strip(),
        "scope": str(scope or "").strip(),
        "tags": _query_text_list(tags),
        "human_decision": str(human_decision or "").strip(),
    }
    store = _golden_memory_store()
    try:
        items = store.find_relevant(context, limit=min(limit, 2))
    except ValueError as exc:
        raise _golden_memory_error(exc) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"golden_memory_relevant_failed: {exc}") from exc
    return {
        "ok": True,
        "memory_only": True,
        "execution_allowed": False,
        "auto_applied": False,
        "rule_based": True,
        "match_method": "rule_based",
        "items": items,
    }


@app.get("/api/golden-memory/{memory_id}")
@app.get("/golden-memory/{memory_id}")
def get_golden_memory(memory_id: str) -> dict[str, Any]:
    store = _golden_memory_store()
    try:
        entry = store.get_memory(memory_id)
    except ValueError as exc:
        raise _golden_memory_error(exc) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"golden_memory_get_failed: {exc}") from exc
    return {
        "ok": True,
        "entry": entry,
        "golden_memory_path": _relative_path(store.path),
        **_golden_memory_boundary_flags(),
    }


@app.patch("/api/golden-memory/{memory_id}/draft")
@app.patch("/golden-memory/{memory_id}/draft")
def update_golden_memory_draft(memory_id: str, request: GoldenMemoryDraftUpdateRequest) -> dict[str, Any]:
    updates = request.dict(exclude_unset=True)
    updates = {key: value for key, value in updates.items() if value is not None}
    if not updates:
        raise HTTPException(status_code=400, detail="golden_memory_draft_update_empty")
    store = _golden_memory_store()
    try:
        result = store.update_draft(memory_id, updates)
    except ValueError as exc:
        raise _golden_memory_error(exc) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"golden_memory_update_failed: {exc}") from exc
    return {
        "ok": True,
        **result,
        **_golden_memory_boundary_flags(),
    }


@app.post("/api/golden-memory/{memory_id}/approve")
@app.post("/golden-memory/{memory_id}/approve")
def approve_golden_memory(memory_id: str) -> dict[str, Any]:
    store = _golden_memory_store()
    try:
        result = store.approve_draft(memory_id)
    except ValueError as exc:
        raise _golden_memory_error(exc) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"golden_memory_approve_failed: {exc}") from exc
    return {
        "ok": True,
        **result,
        **_golden_memory_boundary_flags(),
    }


@app.post("/api/golden-memory/{memory_id}/deprecate")
@app.post("/golden-memory/{memory_id}/deprecate")
def deprecate_golden_memory(memory_id: str, request: GoldenMemoryDeprecateRequest) -> dict[str, Any]:
    reason = str(request.deprecated_reason or "").strip()
    if not reason:
        raise HTTPException(status_code=400, detail="golden_memory_deprecate_reason_required")
    store = _golden_memory_store()
    try:
        result = store.deprecate_memory(memory_id, reason)
    except ValueError as exc:
        raise _golden_memory_error(exc) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"golden_memory_deprecate_failed: {exc}") from exc
    return {
        "ok": True,
        **result,
        **_golden_memory_boundary_flags(),
    }


@app.get("/api/providers/video")
@app.get("/providers/video")
def list_video_provider_options() -> dict[str, Any]:
    return {
        "ok": True,
        "provider_type": "video",
        "providers": list_video_provider_capabilities(),
        "default_provider": "mock_video",
    }


@app.post("/api/providers/video/preview")
@app.post("/providers/video/preview")
def preview_video_provider(request: VideoPreviewRequest) -> dict[str, Any]:
    try:
        provider = get_video_provider(request.provider)
        capabilities = get_video_provider_capabilities(request.provider)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"type": "CapabilityValidationError", "message": str(exc)}) from exc
    request_payload = normalize_video_request(request.dict())
    validation = provider.validate_request(request_payload)
    if not bool(validation.get("ok")):
        raise HTTPException(status_code=400, detail=_capability_error_response(validation.get("errors", [])))
    payload = provider.build_payload(request_payload)
    return {
        "ok": True,
        "provider": request.provider,
        "capabilities": capabilities,
        "validation": validation,
        "payload": payload,
    }


@app.get("/api/reviewers")
@app.get("/reviewers")
def list_reviewer_options() -> dict[str, Any]:
    return {
        "ok": True,
        "provider_type": "reviewer",
        "default_provider": "mock_reviewer",
        "review_enabled_default": False,
        "auto_trigger_default": False,
        "providers": list_reviewer_provider_capabilities(),
    }


@app.post("/api/reviews/preview")
@app.post("/reviews/preview")
def preview_review(request: ReviewRequest) -> dict[str, Any]:
    review_request = _review_request_payload(request)
    if not review_request.get("review_enabled"):
        review_result = disabled_review_result(review_request)
        return {
            "ok": True,
            "mode": "preview",
            "status": "disabled",
            "review_id": review_request["review_id"],
            "review_request": review_request,
            "review_payload": None,
            "review_result": review_result,
            "message": "Preview only. Cross-review is disabled and no files were written.",
        }

    try:
        provider = get_reviewer_provider(str(review_request.get("provider") or "mock_reviewer"))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    validation = provider.validate_request(review_request)
    payload = provider.build_payload(review_request)
    if not bool(validation.get("ok")):
        raise HTTPException(status_code=400, detail={"message": "review request validation failed", "errors": validation.get("errors", [])})
    return {
        "ok": True,
        "mode": "preview",
        "status": "preview",
        "review_id": review_request["review_id"],
        "review_request": review_request,
        "review_payload": payload,
        "message": "Preview only. No review package was written.",
    }


@app.post("/api/reviews/create")
@app.post("/reviews/create")
def create_review(request: ReviewRequest) -> dict[str, Any]:
    review_request = _review_request_payload(request)
    if not review_request.get("review_enabled"):
        review_result = disabled_review_result(review_request)
        return {
            "ok": True,
            "mode": "disabled",
            "status": "disabled",
            "review_id": review_request["review_id"],
            "decision": review_result["decision"],
            "summary": review_result["summary"],
            "review_result": review_result,
            "message": "Cross-review is disabled. No review package was created.",
        }

    try:
        provider = get_reviewer_provider(str(review_request.get("provider") or "mock_reviewer"))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    validation = provider.validate_request(review_request)
    payload = provider.build_payload(review_request)
    if not bool(validation.get("ok")):
        raise HTTPException(status_code=400, detail={"message": "review request validation failed", "errors": validation.get("errors", [])})
    raw_result = provider.review(payload)
    raw_result["review_id"] = review_request["review_id"]
    review_result = provider.normalize_result(raw_result)
    merged_review = _merge_review_result(review_result)
    created = _write_review_package(review_request, payload, review_result, merged_review)
    return {
        "ok": True,
        "mode": "created",
        "review_id": review_request["review_id"],
        "review_path": _relative_path(created["review_dir"]),
        "files": created["files"],
        "decision": review_result.get("decision"),
        "summary": review_result.get("summary"),
        "review_result": review_result,
        "merged_review": merged_review,
        "message": "Mock review package created by explicit user/API request.",
    }


@app.get("/api/reviews/{review_id}/merged")
@app.get("/reviews/{review_id}/merged")
def get_review_merged(review_id: str) -> dict[str, Any]:
    review = _load_review_package(review_id)
    merged = review.get("merged_review") if isinstance(review.get("merged_review"), dict) else {}
    if not merged:
        raise HTTPException(status_code=404, detail=f"merged_review.json not found for review: {review_id}")
    return {"ok": True, "review_id": review_id, "merged_review": merged}


@app.get("/api/reviews/{review_id}")
@app.get("/reviews/{review_id}")
def get_review(review_id: str) -> dict[str, Any]:
    return {"ok": True, "review": _load_review_package(review_id)}


@app.post("/api/workflows/create")
@app.post("/workflows/create")
def create_workflow_preview(request: CreateWorkflowRequest) -> dict[str, Any]:
    provider_name = request.video.provider
    try:
        provider = get_video_provider(provider_name)
        capabilities = get_video_provider_capabilities(provider_name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"type": "CapabilityValidationError", "message": str(exc)}) from exc
    preview = _workflow_preview_payload(request)
    _validate_create_workflow_request(request, preview["video"])
    validation = provider.validate_request(preview["video"])
    provider_payload = provider.build_payload(preview["video"])
    if not bool(validation.get("ok")):
        raise HTTPException(status_code=400, detail=_capability_error_response(validation.get("errors", [])))
    snapshot = capabilities_snapshot(capabilities, preview["video"]["model"])

    should_preview_only = bool(request.preview_only) and not bool(request.write_file)
    if should_preview_only:
        return {
            "ok": True,
            "mode": "preview",
            "workflow_id": request.workflow_id,
            "preview": preview,
            "workflow_task": preview,
            "provider_validation": validation,
            "provider_payload_preview": provider_payload,
            "capabilities": capabilities,
            "capabilities_snapshot": snapshot,
            "message": "Preview only. No files were written.",
        }

    created = _create_workflow_task_package(request, preview, provider_payload, snapshot)
    return {
        "ok": True,
        "mode": "created",
        "workflow_id": request.workflow_id,
        "package_path": _relative_path(created["package_dir"]),
        "files": created["files"],
        "workflow_task": preview,
        "provider_validation": validation,
        "provider_payload_preview": provider_payload,
        "capabilities": capabilities,
        "capabilities_snapshot": snapshot,
        "message": "Workflow task package created.",
    }


@app.get("/api/workflows")
@app.get("/workflows")
def list_workflows() -> dict[str, Any]:
    workflows: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []
    for root in (_workflow_root(), _task_package_root()):
        for workflow_dir in sorted(root.iterdir()):
            if not workflow_dir.is_dir():
                continue
            try:
                workflows.append(_workflow_summary(workflow_dir))
            except Exception as exc:
                errors.append({"path": _relative_path(workflow_dir), "error": str(exc)})
    workflows.sort(key=lambda item: str(item.get("updated_at") or ""), reverse=True)
    return {"ok": True, "workflows": workflows, "errors": errors}


@app.get("/api/workflows/{workflow_id}")
@app.get("/workflows/{workflow_id}")
def get_workflow(workflow_id: str) -> dict[str, Any]:
    workflow_dir = _workflow_dir(workflow_id)
    workflow_result = _workflow_json(workflow_dir / "workflow_result.json")
    workflow_state = _workflow_json(workflow_dir / "workflow_state.json")
    summary = _workflow_summary(workflow_dir)
    context = _workflow_context(workflow_dir)
    plan = context.get("execution_plan") if isinstance(context.get("execution_plan"), dict) else {}
    plan_steps = plan.get("steps") if isinstance(plan.get("steps"), list) else []
    failure_review_detail = _failure_review_detail(context)
    package_dir = _workflow_package_dir(workflow_dir)
    detail = {
        **summary,
        "trace_id": str(context.get("trace_id") or summary.get("trace_id") or ""),
        "plan_id": str(plan.get("plan_id") or summary.get("plan_id") or ""),
        "planner_version": str(plan.get("planner_version") or summary.get("planner_version") or ""),
        "plan_steps_count": len(plan_steps),
        **_health_detail(context),
        **_control_detail(context),
        **_error_retry_detail(context),
        **failure_review_detail,
        "step_statuses": [
            {
                "step_id": str(step.get("step_id") or ""),
                "step_name": str(step.get("step_name") or ""),
                "status": str(step.get("status") or ""),
            }
            for step in plan_steps
            if isinstance(step, dict)
        ],
        "current_step": context.get("current_step") or summary.get("current_step") or "",
        "error_reason": context.get("error_reason") or summary.get("error_reason") or "",
        "output_files": context.get("output_files") if isinstance(context.get("output_files"), list) else [],
        "workflow_result": (workflow_dir / "workflow_result.json").is_file(),
        "workflow_state": (workflow_dir / "workflow_state.json").is_file(),
        "result_json": (workflow_dir / "result.json").is_file(),
        "adapter_result_json": (workflow_dir / "adapter_result.json").is_file(),
        "logs_txt": (workflow_dir / "logs.txt").is_file(),
        "final_package": package_dir.is_dir(),
        "package_index": _workflow_package_index_path(workflow_dir).is_file(),
        "package_index_path": _relative_path(_workflow_package_index_path(workflow_dir)) if _workflow_package_index_path(workflow_dir).is_file() else "",
        "workflow_task": _workflow_json(workflow_dir / "workflow_task.json"),
        "stages": _workflow_stage_details(workflow_dir, workflow_result, workflow_state),
    }
    return {"ok": True, "workflow": detail}


@app.get("/api/workflows/{workflow_id}/package-index")
@app.get("/workflows/{workflow_id}/package-index")
def get_workflow_package_index(workflow_id: str) -> dict[str, Any]:
    workflow_dir = _workflow_dir(workflow_id)
    package_index_path = _workflow_package_index_path(workflow_dir)
    if not package_index_path.is_file():
        raise HTTPException(status_code=404, detail=f"package_index.json not found for workflow: {workflow_id}")
    return {"ok": True, "workflow_id": workflow_id, "package_index": _load_json_file(package_index_path)}


@app.get("/api/workflows/{workflow_id}/failures")
@app.get("/workflows/{workflow_id}/failures")
def get_workflow_failures(workflow_id: str) -> dict[str, Any]:
    workflow_dir = _workflow_dir(workflow_id)
    return {"ok": True, "failure_panel": _workflow_failures(workflow_dir)}


@app.get("/api/workflows/{workflow_id}/file")
@app.get("/workflows/{workflow_id}/file")
def get_workflow_file(workflow_id: str, path: str = Query(...)) -> dict[str, Any]:
    workflow_dir = _workflow_dir(workflow_id)
    file_path = _safe_workflow_file_path(workflow_dir, path)
    if not file_path.is_file():
        raise HTTPException(status_code=404, detail=f"workflow file not found: {path}")
    return {
        "ok": True,
        "workflow_id": workflow_id,
        "path": _relative_path(file_path),
        "content": file_path.read_text(encoding="utf-8"),
    }


@app.post("/api/workflows/{workflow_id}/open-folder")
@app.post("/workflows/{workflow_id}/open-folder")
def open_workflow_folder(workflow_id: str) -> dict[str, Any]:
    workflow_dir = _workflow_dir(workflow_id)
    _open_folder(workflow_dir, f"workflow folder not found: {workflow_id}")
    return {"ok": True, "workflow_id": workflow_id, "path": _relative_path(workflow_dir)}


@app.post("/api/workflows/{workflow_id}/open-final-package")
@app.post("/workflows/{workflow_id}/open-final-package")
def open_workflow_final_package(workflow_id: str) -> dict[str, Any]:
    workflow_dir = _workflow_dir(workflow_id)
    package_dir = _workflow_package_dir(workflow_dir)
    _open_folder(package_dir, f"workflow final_package not found: {workflow_id}")
    return {"ok": True, "workflow_id": workflow_id, "path": _relative_path(package_dir)}


@app.get("/api/tasks/{task_id}/file")
@app.get("/tasks/{task_id}/file")
def get_task_file(task_id: str, name: str = Query(...)) -> dict[str, Any]:
    found = _find_task(task_id)
    if found is None:
        raise HTTPException(status_code=404, detail=f"task not found: {task_id}")
    _location, _task_path, task = found
    path = _task_file_path(task_id, task, name)
    if not path.is_file():
        raise HTTPException(status_code=404, detail=f"task file not found: {name}")
    return {
        "ok": True,
        "task_id": task_id,
        "name": name,
        "path": _relative_path(path),
        "content": path.read_text(encoding="utf-8"),
    }


@app.post("/api/tasks/{task_id}/run")
@app.post("/tasks/{task_id}/run")
def run_task(task_id: str, request: RunTaskRequest | None = None) -> dict[str, Any]:
    if _find_task(task_id) is None:
        raise HTTPException(status_code=404, detail=f"task not found: {task_id}")

    real_run = bool(request.real_run) if request is not None else False
    command = [sys.executable, "hermes_watch.py", "--once"]
    if real_run:
        command.append("--real-run")

    completed = subprocess.run(
        command,
        cwd=str(PROJECT_ROOT),
        capture_output=True,
        text=True,
    )
    return {
        "ok": completed.returncode == 0,
        "task_id": task_id,
        "real_run": real_run,
        "exit_code": completed.returncode,
        "stdout": completed.stdout,
        "stderr": completed.stderr,
    }


@app.post("/api/tasks/{task_id}/retry")
@app.post("/tasks/{task_id}/retry")
def retry_task(task_id: str, request: RunTaskRequest | None = None) -> dict[str, Any]:
    found = _find_task(task_id)
    if found is None:
        raise HTTPException(status_code=404, detail=f"task not found: {task_id}")

    _location, task_path, task = found
    status = str(task.get("status") or "").lower()
    if status not in {"done", "success", "failed"}:
        raise HTTPException(status_code=409, detail=f"task is not retryable in status: {status or 'unknown'}")

    paths = ensure_workspace(WORKSPACE_DIR)
    retry_path = paths["inbox"] / f"{task_id}.json"
    if retry_path.exists():
        raise HTTPException(status_code=409, detail=f"task is already queued for retry: {task_id}")

    retry_task_payload = dict(task)
    retry_task_payload["status"] = "created"
    retry_task_payload["updated_at"] = now_iso()
    retry_task_payload.pop("error", None)
    save_task_json(retry_task_payload, retry_path)

    real_run = bool(request.real_run) if request is not None else bool(retry_task_payload.get("real_run", False))
    run_result = run_task(task_id, RunTaskRequest(real_run=real_run))
    return {
        "ok": bool(run_result.get("ok")),
        "task_id": task_id,
        "queued_path": _relative_path(retry_path),
        "source_path": _relative_path(task_path),
        "run": run_result,
    }


@app.post("/api/tasks/{task_id}/open-folder")
@app.post("/tasks/{task_id}/open-folder")
def open_task_folder(task_id: str) -> dict[str, Any]:
    found = _find_task(task_id)
    if found is None:
        raise HTTPException(status_code=404, detail=f"task not found: {task_id}")
    _location, _task_path, task = found
    folder = _resolve_output_dir(task_id, task)
    if not folder.is_dir():
        raise HTTPException(status_code=404, detail=f"task output folder not found: {_relative_path(folder)}")

    try:
        if hasattr(os, "startfile"):
            os.startfile(str(folder))  # type: ignore[attr-defined]
        else:
            opener = shutil.which("xdg-open") or shutil.which("open")
            if not opener:
                raise RuntimeError("opening folders is not supported in this environment")
            subprocess.Popen([opener, str(folder)])
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"failed to open task folder: {exc}") from exc

    return {"ok": True, "task_id": task_id, "path": _relative_path(folder)}


def main() -> None:
    import uvicorn

    ensure_workspace(WORKSPACE_DIR)
    uvicorn.run(app, host="127.0.0.1", port=8788)


if __name__ == "__main__":
    main()
