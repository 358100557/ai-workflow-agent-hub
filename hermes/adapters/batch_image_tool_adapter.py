from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path
from typing import Any


WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
BATCH_IMAGE_TOOL_ROOT = WORKSPACE_ROOT / "projects" / "batch_image_tool"
BATCH_IMAGE_SKILL_CLI = BATCH_IMAGE_TOOL_ROOT / "cli" / "run_batch_image_skill.py"
ADAPTER_VERSION = "hermes_v0.5_batch_image_tool_adapter"
SUPPORTED_CLI_PROVIDERS = {"apimart", "banana", "banana2", "openai_compatible", "gpt-image", "jimeng"}
PROVIDER_DEFAULT_MODELS = {
    "apimart": "gpt-image-2",
    "gpt-image": "gpt-image-2",
    "banana": "gemini-3.1-flash-image-preview",
    "banana2": "gemini-3.1-flash-image-preview",
    "openai_compatible": "gpt-image-2",
    "jimeng": "",
}


def _resolve_workspace_path(path: str | Path) -> Path:
    resolved = Path(path)
    if resolved.is_absolute():
        return resolved
    return WORKSPACE_ROOT / resolved


def _normalize_cli_provider(provider: str) -> str:
    normalized = str(provider or "").strip()
    if normalized in SUPPORTED_CLI_PROVIDERS:
        return normalized
    return "apimart"


def _default_model_for_provider(provider: str) -> str:
    return PROVIDER_DEFAULT_MODELS.get(_normalize_cli_provider(provider), "gpt-image-2")


def _reference_paths(reference_images: list[dict[str, Any]]) -> list[str]:
    paths: list[str] = []
    for item in reference_images:
        if not isinstance(item, dict):
            continue
        path = str(item.get("path") or "").strip()
        if path:
            paths.append(path)
    return paths


def build_skill_task_from_execution_plan(
    execution_plan: dict[str, Any],
    real_run: bool = False,
    provider: str = "apimart",
) -> dict[str, Any]:
    task_id = str(execution_plan.get("task_id") or "").strip()
    if not task_id:
        raise ValueError("execution_plan.task_id 不能为空。")

    reference_images = execution_plan.get("reference_images") or []
    if not isinstance(reference_images, list):
        reference_images = []

    count = int(execution_plan.get("count") or 1)
    aspect_ratio = str(execution_plan.get("aspect_ratio") or "4:5").strip()
    prompt = str(execution_plan.get("prompt") or "").strip()
    negative_prompt = str(execution_plan.get("negative_prompt") or "").strip()
    output_dir = str(execution_plan.get("output_dir") or f"output/hermes/{task_id}").strip()
    requested_provider = str(provider or execution_plan.get("provider") or "apimart").strip() or "apimart"
    cli_provider = _normalize_cli_provider(requested_provider)
    mode = "image2image" if _reference_paths(reference_images) else "text2image"

    return {
        "source": "hermes_v0.5_adapter",
        "task_id": task_id,
        "hermes_mode": "image_generation",
        "prompt": prompt,
        "provider": cli_provider,
        "reference_images": reference_images,
        "project_name": "hermes",
        "task_name": task_id,
        "api_provider": cli_provider,
        "model_name": _default_model_for_provider(cli_provider),
        "mode": mode,
        "prompt_template": "",
        "rules": "",
        "aspect_ratio": aspect_ratio,
        "count": count,
        "output_dir": output_dir,
        "naming_rule": {
            "prefix": "image",
            "suffix": "planned",
            "start_index": 1,
            "padding": 3,
            "extension": "png",
        },
        "retry_count": 0,
        "dry_run": not real_run,
        "allow_real_execution": bool(real_run),
        "allow_small_batch": bool(real_run),
        "global_options": {
            "resolution": "1k",
            "auto_open_output_dir": False,
            "fidelity_mode": "standard",
            "single_validation_mode": False,
            "parser": "hermes_v0.5_adapter",
        },
        "tasks": [
            {
                "task_id": f"{task_id}_001",
                "prompt": prompt,
                "references": _reference_paths(reference_images),
                "negative_prompt": negative_prompt,
                "output_name": "",
                "metadata": {
                    "source": "hermes",
                    "hermes_execution_plan": str(execution_plan.get("execution_plan_path") or ""),
                    "adapter_version": ADAPTER_VERSION,
                    "requested_provider": requested_provider,
                    "cli_provider": cli_provider,
                    "real_run": bool(real_run),
                    "reference_images": reference_images,
                },
                "overrides": {},
            }
        ],
        "metadata": {
            "hermes_execution_plan": str(execution_plan.get("execution_plan_path") or ""),
            "adapter_version": ADAPTER_VERSION,
            "requested_provider": requested_provider,
            "cli_provider": cli_provider,
            "real_run": bool(real_run),
        },
    }


def write_skill_task(skill_task: dict[str, Any], output_dir: str) -> str:
    resolved_output_dir = _resolve_workspace_path(output_dir)
    resolved_output_dir.mkdir(parents=True, exist_ok=True)
    path = resolved_output_dir / "skill_task.json"
    path.write_text(json.dumps(skill_task, ensure_ascii=False, indent=2), encoding="utf-8")
    return str(path)


def run_batch_image_skill_dry_run(
    skill_task_path: str,
    output_dir: str,
    provider: str = "apimart",
) -> dict[str, Any]:
    if not BATCH_IMAGE_SKILL_CLI.is_file():
        raise FileNotFoundError(f"找不到 batch_image_tool CLI: {BATCH_IMAGE_SKILL_CLI}")

    cli_provider = _normalize_cli_provider(provider)
    resolved_skill_task_path = _resolve_workspace_path(skill_task_path)
    resolved_output_dir = _resolve_workspace_path(output_dir)
    resolved_output_dir.mkdir(parents=True, exist_ok=True)

    command = [
        sys.executable,
        str(BATCH_IMAGE_SKILL_CLI),
        "--config",
        str(resolved_skill_task_path),
        "--dry-run",
        "--output",
        str(resolved_output_dir),
        "--provider",
        cli_provider,
    ]
    completed = subprocess.run(
        command,
        cwd=str(WORKSPACE_ROOT),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    return {
        "command": " ".join(command),
        "requested_provider": provider,
        "effective_provider": cli_provider,
        "returncode": completed.returncode,
        "stdout": completed.stdout,
        "stderr": completed.stderr,
        "success": completed.returncode == 0,
    }


def run_batch_image_skill_real_run(
    skill_task_path: str,
    output_dir: str,
    provider: str = "apimart",
) -> dict[str, Any]:
    if not BATCH_IMAGE_SKILL_CLI.is_file():
        raise FileNotFoundError(f"找不到 batch_image_tool CLI: {BATCH_IMAGE_SKILL_CLI}")

    cli_provider = _normalize_cli_provider(provider)
    resolved_skill_task_path = _resolve_workspace_path(skill_task_path)
    resolved_output_dir = _resolve_workspace_path(output_dir)
    resolved_output_dir.mkdir(parents=True, exist_ok=True)

    command = [
        sys.executable,
        str(BATCH_IMAGE_SKILL_CLI),
        "--config",
        str(resolved_skill_task_path),
        "--output",
        str(resolved_output_dir),
        "--provider",
        cli_provider,
    ]
    completed = subprocess.run(
        command,
        cwd=str(WORKSPACE_ROOT),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    return {
        "command": " ".join(command),
        "requested_provider": provider,
        "effective_provider": cli_provider,
        "returncode": completed.returncode,
        "stdout": completed.stdout,
        "stderr": completed.stderr,
        "success": completed.returncode == 0,
    }


def create_adapter_result(
    execution_plan_path: str,
    skill_task_path: str,
    cli_result: dict[str, Any],
    mode: str = "dry_run",
    provider: str = "apimart",
) -> dict[str, Any]:
    success = bool(cli_result.get("success"))
    return {
        "adapter": "batch_image_tool_adapter",
        "adapter_version": "hermes_v0.5",
        "mode": mode,
        "provider": provider,
        "execution_plan_path": execution_plan_path,
        "skill_task_path": skill_task_path,
        "cli_result": {
            "command": cli_result.get("command", ""),
            "returncode": cli_result.get("returncode"),
            "success": success,
            "stdout": cli_result.get("stdout", ""),
            "stderr": cli_result.get("stderr", ""),
        },
        "message": f"batch_image_tool {mode} completed." if success else f"batch_image_tool {mode} failed.",
    }
