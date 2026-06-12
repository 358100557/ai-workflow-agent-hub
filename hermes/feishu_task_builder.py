from __future__ import annotations

import json
import secrets
from datetime import datetime
from pathlib import Path
from typing import Any

from hermes.context.task_context_store import TaskContextStore


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
PHASE_17A_VERSION = "phase_17a_feishu_controlled_entry"
DEMO_SUMMARY = "虚构新能源高级汽车户外广告图"
DEFAULT_ASPECT_RATIO = "16:9"


def _now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def _timestamp() -> str:
    return datetime.now().strftime("%Y%m%d_%H%M%S")


def _resolve_workspace_path(path: str | Path) -> Path:
    resolved = Path(path)
    if resolved.is_absolute():
        return resolved
    return WORKSPACE_ROOT / resolved


def _mask_identifier(value: Any) -> str:
    text = str(value or "").strip()
    if not text:
        return ""
    if len(text) <= 4:
        return "***"
    return f"{text[:4]}...{text[-4:]}"


def _safe_metadata(metadata: dict[str, Any] | None) -> dict[str, Any]:
    payload = dict(metadata or {})
    for key in ("chat_id", "open_id", "user_id", "message_id"):
        if key in payload:
            payload[key] = _mask_identifier(payload.get(key))
    return payload


def _source_meta(metadata: dict[str, Any]) -> dict[str, str]:
    return {
        "channel": "feishu",
        "chat_id": str(metadata.get("chat_id") or ""),
        "user_id": str(metadata.get("user_id") or metadata.get("open_id") or ""),
        "message_id": str(metadata.get("message_id") or ""),
    }


def _aspect_ratio_from_text(text: str, metadata: dict[str, Any]) -> str:
    explicit = str(metadata.get("aspect_ratio") or "").strip()
    if explicit:
        return explicit
    return DEFAULT_ASPECT_RATIO if "16:9" in text else DEFAULT_ASPECT_RATIO


def _safe_preview_text(value: Any, limit: int = 160) -> str:
    text = str(value or "").strip()
    if not text:
        return ""
    lowered = text.lower()
    unsafe_markers = (
        "api_key",
        "token",
        "secret",
        "authorization",
        "bearer ",
        "provider raw",
        "raw response",
        "traceback",
        "stack",
        "://",
        ":\\",
        "/users/",
        "/home/",
        "output_dir",
        "task_file",
        ".env",
    )
    if any(marker in lowered for marker in unsafe_markers):
        return ""
    safe = "".join(ch if ch.isalnum() or ch in {"_", "-", " ", "/", ":", "，", "。", "："} else " " for ch in text)
    return " ".join(safe.split())[:limit]


def build_phase20c_preview_display(task: dict[str, Any]) -> dict[str, Any]:
    user_request = _safe_preview_text(task.get("user_request")) or "I will create a task preview from the Feishu request."
    metadata = task.get("metadata") if isinstance(task.get("metadata"), dict) else {}
    aspect_ratio = _aspect_ratio_from_text(str(task.get("user_request") or ""), metadata)
    preview_display = {
        "safe_user_summary": user_request,
        "output_summary": f"Output: {aspect_ratio}, single image",
        "confirmation_hint": "Confirm before execution.",
        "requires_manual_gate": True,
    }
    return {
        "phase": "20C",
        "preview_display": preview_display,
        "manual_gate_preview": {
            "title": "Task preview generated, waiting for confirmation",
            **preview_display,
        },
        "review_preview": {
            "task_id": str(task.get("task_id") or ""),
            "scenario": "scenario_aware_image_task",
            "task_type": "image_generation",
            "parsed_intent": {"summary": preview_display["safe_user_summary"]},
            "will_execute": {
                "skill": "single_image_generation",
                "output_type": "image",
                "max_outputs": 1,
            },
            "risk_hints": [
                "manual_confirmation_required",
                "phase_20c_single_image_test_limit",
            ],
            "requires_approval": True,
        },
    }


def build_feishu_waiting_approval_artifacts(task: dict[str, Any]) -> dict[str, dict[str, Any]]:
    task_id = str(task.get("task_id") or "")
    user_request = str(task.get("user_request") or "")
    metadata = task.get("metadata") if isinstance(task.get("metadata"), dict) else {}
    aspect_ratio = _aspect_ratio_from_text(user_request, metadata)
    now = _now_iso()
    phase20c_preview = build_phase20c_preview_display(task)
    skill_task = {
        "version": PHASE_17A_VERSION,
        "task_id": task_id,
        "source": "feishu",
        "task_type": "image_generation",
        "prompt": user_request,
        "aspect_ratio": aspect_ratio,
        "expected_outputs": {"images": 1},
        "execution_mode": "waiting_approval",
        "requires_approval": True,
        "approval_status": "pending",
        "real_run_allowed": False,
        "manual_gate": {
            "required": True,
            "status": "pending",
            "confirm_in": "Hermes Console",
        },
        "preview_display": phase20c_preview["preview_display"],
        "safety": {
            "demo_summary": DEMO_SUMMARY,
            "safe_to_notify_feishu": True,
            "show_provider_raw_response": False,
            "show_local_paths": False,
        },
    }
    apply_preview = {
        "version": PHASE_17A_VERSION,
        "preview_id": f"apply_preview_{task_id}",
        "task_id": task_id,
        "source": "feishu",
        "status": "waiting_approval",
        "created_at": now,
        "requiresManualConfirm": True,
        "requires_approval": True,
        "approval_status": "pending",
        "review_state": "preview_generated",
        "execution_allowed": False,
        "real_run_allowed": False,
        "dry_run_compatible": True,
        "preview_display": phase20c_preview["preview_display"],
        "manual_gate_preview": phase20c_preview["manual_gate_preview"],
        "review_preview": phase20c_preview["review_preview"],
        "summary": "飞书任务已创建，等待 Console 人工确认后才允许真实生成。",
        "actions": [
            {
                "type": "review_task",
                "label": "在 Console 查看结构化任务和 Apply Preview",
                "status": "ready",
            },
            {
                "type": "manual_gate",
                "label": "Console 人工确认后才允许 real-run",
                "status": "waiting_approval",
            },
        ],
        "blocked_actions": [
            "飞书入口不得直接进入 running。",
            "飞书入口不得直接调用真实 Provider。",
            "飞书中的 real-run / 立即执行 / 直接生成 指令不能绕过 Manual Gate。",
        ],
    }
    execution_plan = {
        "plan_version": PHASE_17A_VERSION,
        "task_id": task_id,
        "source": "feishu",
        "task_type": "image_generation",
        "created_at": now,
        "status": "waiting_approval",
        "run_mode": "dry_run",
        "execution_mode": "waiting_approval",
        "requires_approval": True,
        "approval_status": "pending",
        "review_state": "preview_generated",
        "real_run_allowed": False,
        "auto_continue": False,
        "blocked_steps": ["real_run_provider_execution"],
        "prompt": user_request,
        "aspect_ratio": aspect_ratio,
        "expected_outputs": {"images": 1},
        "preview_display": phase20c_preview["preview_display"],
        "steps": [
            {
                "step_id": "feishu_parse_text",
                "step_name": "parse_feishu_text",
                "status": "done",
                "requires_approval": False,
                "approval_status": "not_required",
            },
            {
                "step_id": "create_apply_preview",
                "step_name": "create_apply_preview",
                "status": "waiting_approval",
                "requires_approval": True,
                "approval_status": "pending",
            },
            {
                "step_id": "provider_real_run",
                "step_name": "run_provider_after_console_approval",
                "status": "waiting_approval",
                "enabled": False,
                "requires_approval": True,
                "approval_status": "pending",
                "control_reason": "source=feishu requires Console Manual Gate before real-run",
            },
        ],
    }
    return {
        "execution_plan": execution_plan,
        "skill_task": skill_task,
        "apply_preview": apply_preview,
        "apply_preview_display": {
            "phase": "20C",
            "preview_display": phase20c_preview["preview_display"],
        },
        "manual_gate_preview": {
            "phase": "20C",
            "manual_gate_preview": phase20c_preview["manual_gate_preview"],
        },
    }


def build_task_from_feishu_text(text: str, metadata: dict[str, Any] | None = None) -> dict[str, Any]:
    user_request = str(text or "").strip()
    if not user_request:
        raise ValueError("飞书文本不能为空。")

    merged_metadata = {
        "created_from": "feishu_text",
        "source": "feishu",
        "priority": "normal",
        "forced_dry_run_by_v0_7": True,
        "controlled_entry_phase": "17A",
        "forced_waiting_approval_by_phase_17a": True,
    }
    safe_metadata = _safe_metadata(metadata)
    if safe_metadata:
        merged_metadata.update(safe_metadata)
    merged_metadata["forced_dry_run_by_v0_7"] = True
    merged_metadata["forced_waiting_approval_by_phase_17a"] = True
    aspect_ratio = _aspect_ratio_from_text(user_request, merged_metadata)

    return {
        "version": "0.6",
        "task_id": "auto",
        "task_type": "auto",
        "user_request": user_request,
        "source": "feishu",
        "source_meta": _source_meta(merged_metadata),
        "status": "waiting_approval",
        "execution_mode": "waiting_approval",
        "requires_approval": True,
        "approval_status": "pending",
        "real_run_allowed": False,
        "apply_preview_status": "waiting_approval",
        "aspect_ratio": aspect_ratio,
        "source_images": [],
        "reference_images": [],
        "assets": [],
        "output_dir": "auto",
        "run_mode": "dry_run",
        "notify_feishu": True,
        "metadata": merged_metadata,
    }


def save_feishu_task(task: dict[str, Any], inbox_dir: str | Path = "tasks/feishu_inbox") -> str:
    task = dict(task)
    task_id = str(task.get("task_id") or "").strip()
    if not task_id or task_id == "auto":
        task_id = f"hermes_{_timestamp()}_{secrets.token_hex(2)}"
        task["task_id"] = task_id
    output_dir = str(task.get("output_dir") or "").strip()
    if not output_dir or output_dir == "auto":
        output_dir = f"outputs/hermes_runs/{task_id}"
        task["output_dir"] = output_dir
    task["source"] = "feishu"
    task["status"] = "waiting_approval"
    task["execution_mode"] = "waiting_approval"
    task["requires_approval"] = True
    task["approval_status"] = "pending"
    task["review_state"] = "preview_generated"
    task["real_run_allowed"] = False
    task["run_mode"] = "dry_run"

    resolved_inbox = _resolve_workspace_path(inbox_dir)
    resolved_inbox.mkdir(parents=True, exist_ok=True)
    resolved_output_dir = _resolve_workspace_path(output_dir)
    resolved_output_dir.mkdir(parents=True, exist_ok=True)

    artifacts = build_feishu_waiting_approval_artifacts(task)
    task["execution_plan_path"] = f"{output_dir}/execution_plan.json"
    task["skill_task_path"] = f"{output_dir}/skill_task.json"
    task["apply_preview_path"] = f"{output_dir}/apply_preview.json"
    task["apply_preview_display_path"] = f"{output_dir}/apply_preview_display.json"
    task["manual_gate_preview_path"] = f"{output_dir}/manual_gate_preview.json"
    task["apply_preview"] = artifacts["apply_preview"]
    task["preview_display"] = artifacts["apply_preview_display"]["preview_display"]

    path = resolved_inbox / f"feishu_task_{_timestamp()}_{secrets.token_hex(2)}.json"
    path.write_text(json.dumps(task, ensure_ascii=False, indent=2), encoding="utf-8")
    (resolved_output_dir / "task.json").write_text(json.dumps(task, ensure_ascii=False, indent=2), encoding="utf-8")
    (resolved_output_dir / "execution_plan.json").write_text(
        json.dumps(artifacts["execution_plan"], ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    (resolved_output_dir / "skill_task.json").write_text(
        json.dumps(artifacts["skill_task"], ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    (resolved_output_dir / "apply_preview.json").write_text(
        json.dumps(artifacts["apply_preview"], ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    (resolved_output_dir / "apply_preview_display.json").write_text(
        json.dumps(artifacts["apply_preview_display"], ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    (resolved_output_dir / "manual_gate_preview.json").write_text(
        json.dumps(artifacts["manual_gate_preview"], ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    store = TaskContextStore()
    context = store.safe_ensure_context_for_legacy_task(
        task,
        source="feishu",
        task_path=path,
        task_dir=resolved_output_dir,
        output_dir=resolved_output_dir,
        dry_run=True,
    )
    if context is not None:
        context.status = "waiting_approval"
        context.execution_plan = artifacts["execution_plan"]
        context.control_events.append(
            {
                "event": "feishu_task_waiting_approval",
                "source": "feishu",
                "approval_status": "pending",
                "real_run_allowed": False,
                "message": "Feishu entry created a task that must be approved in Console before real-run.",
            }
        )
        context.metadata.update(
            {
                "source": "feishu",
                "execution_mode": "waiting_approval",
                "requires_approval": True,
                "approval_status": "pending",
                "review_state": "preview_generated",
                "real_run_allowed": False,
                "apply_preview_path": task["apply_preview_path"],
                "apply_preview_display_path": task["apply_preview_display_path"],
                "manual_gate_preview_path": task["manual_gate_preview_path"],
                "skill_task_path": task["skill_task_path"],
            }
        )
        store.save_context(context)
    return str(path)
