from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from hermes.adapters.batch_image_tool_adapter import (
    build_skill_task_from_execution_plan,
    create_adapter_result,
    run_batch_image_skill_dry_run,
    run_batch_image_skill_real_run,
    write_skill_task,
)


WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
PLAN_VERSION = "hermes_v0.5_image_generation_plan"


def _resolve_workspace_path(path: str | Path) -> Path:
    resolved = Path(path)
    if resolved.is_absolute():
        return resolved
    return WORKSPACE_ROOT / resolved


def _load_reference_images(task_dir: str) -> list[dict[str, Any]]:
    if not task_dir:
        return []

    manifest_path = _resolve_workspace_path(task_dir) / "reference_manifest.json"
    if not manifest_path.is_file():
        return []

    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise ValueError(f"reference_manifest.json 解析失败: {manifest_path}: {exc}") from exc

    if not isinstance(manifest, dict):
        return []

    files = manifest.get("files") or []
    if not isinstance(files, list):
        return []

    reference_images = []
    for item in files:
        if not isinstance(item, dict):
            continue
        reference_images.append(
            {
                "filename": item.get("filename", ""),
                "path": item.get("path", ""),
                "role": item.get("role", "reference"),
            }
        )
    return reference_images


def _image_items(values: Any, role: str) -> list[dict[str, Any]]:
    if not isinstance(values, list):
        return []
    items: list[dict[str, Any]] = []
    for value in values:
        if isinstance(value, dict):
            path = str(value.get("path") or "").strip()
            item_role = str(value.get("role") or role).strip() or role
            filename = str(value.get("filename") or Path(path).name).strip()
        else:
            path = str(value or "").strip()
            item_role = role
            filename = Path(path).name
        if not path:
            continue
        items.append({"filename": filename, "path": path, "role": item_role})
    return items


def _load_task_reference_images(task: dict[str, Any], task_dir: str) -> list[dict[str, Any]]:
    direct_items = [
        *_image_items(task.get("source_images"), "source"),
        *_image_items(task.get("reference_images"), "reference"),
    ]
    if direct_items:
        return direct_items
    return _load_reference_images(task_dir)


def _load_task_assets(task: dict[str, Any]) -> list[dict[str, Any]]:
    return _image_items(task.get("assets"), "asset")


def _build_intended_outputs(count: int) -> list[dict[str, Any]]:
    return [
        {
            "index": index,
            "filename": f"image_{index:03d}.png",
            "status": "planned",
        }
        for index in range(1, count + 1)
    ]


def run(
    task: dict[str, Any],
    real_run: bool = False,
    provider: str = "apimart",
) -> dict[str, Any]:
    task_id = str(task.get("task_id") or "").strip()
    if not task_id:
        raise ValueError("task.task_id 不能为空。")

    task_type = str(task.get("task_type") or "image_generation").strip()
    count = int(task.get("count") or 1)
    aspect_ratio = str(task.get("aspect_ratio") or "4:5").strip()
    final_prompt = str(task.get("final_prompt") or "").strip()
    user_request = str(task.get("user_request") or final_prompt).strip()
    reference_dir = task.get("reference_dir")
    output_dir = str(task.get("output_dir") or f"output/hermes/{task_id}").strip()
    task_dir = str(task.get("task_dir") or "").strip()
    metadata = task.get("metadata") if isinstance(task.get("metadata"), dict) else {}
    negative_prompt = str(metadata.get("negative_prompt") or "").strip()
    adapter_mode = "adapter_real_run" if real_run else "adapter_dry_run"
    adapter_result_mode = "real_run" if real_run else "dry_run"

    resolved_output_dir = _resolve_workspace_path(output_dir)
    resolved_output_dir.mkdir(parents=True, exist_ok=True)

    reference_images = _load_task_reference_images(task, task_dir)
    assets = _load_task_assets(task)
    execution_plan = {
        "plan_version": PLAN_VERSION,
        "task_id": task_id,
        "task_type": "image_generation",
        "original_task_type": metadata.get("original_task_type", task_type),
        "user_request": user_request,
        "executor": "image_generation_executor",
        "mode": adapter_mode,
        "provider": provider,
        "count": count,
        "aspect_ratio": aspect_ratio,
        "prompt": final_prompt,
        "negative_prompt": negative_prompt,
        "reference_dir": reference_dir,
        "reference_images": reference_images,
        "inputs": {
            "source_images": _image_items(task.get("source_images"), "source"),
            "reference_images": _image_items(task.get("reference_images"), "reference"),
            "assets": assets,
        },
        "output_dir": output_dir,
        "run_mode": "real_run" if real_run else "dry_run",
        "steps": [
            {"name": "parse_user_request", "status": "planned"},
            {"name": "create_skill_task", "status": "planned"},
            {"name": "run_adapter", "status": "planned"},
        ],
        "intended_outputs": _build_intended_outputs(count),
        "next_step": "Connect this execution_plan.json to the real batch image generation tool.",
    }

    legacy_plan_path = str(metadata.get("legacy_execution_plan_path") or "").strip()
    execution_plan_path = _resolve_workspace_path(legacy_plan_path) if legacy_plan_path else resolved_output_dir / "execution_plan.json"
    execution_plan["standard_execution_plan_path"] = str(metadata.get("standard_execution_plan_path") or "")
    execution_plan_path.write_text(
        json.dumps(execution_plan, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    execution_plan_for_adapter = dict(execution_plan)
    execution_plan_for_adapter["execution_plan_path"] = str(execution_plan_path)
    skill_task = build_skill_task_from_execution_plan(
        execution_plan_for_adapter,
        real_run=real_run,
        provider=provider,
    )
    skill_task_path = write_skill_task(skill_task, output_dir)
    if real_run:
        cli_result = run_batch_image_skill_real_run(skill_task_path, output_dir, provider=provider)
    else:
        cli_result = run_batch_image_skill_dry_run(skill_task_path, output_dir, provider=provider)
    adapter_result = create_adapter_result(
        str(execution_plan_path),
        skill_task_path,
        cli_result,
        mode=adapter_result_mode,
        provider=provider,
    )
    adapter_result_path = resolved_output_dir / "adapter_result.json"
    adapter_result_path.write_text(
        json.dumps(adapter_result, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    adapter_payload_path = resolved_output_dir / "adapter_payload.json"
    adapter_payload_path.write_text(
        json.dumps(adapter_result, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    adapter_cli_success = bool(cli_result.get("success"))
    result = {
        "task_id": task_id,
        "status": "success" if adapter_cli_success else "failed",
        "executor": "image_generation_executor",
        "real_run": bool(real_run),
        "provider": provider,
        "mode": adapter_mode,
        "message": "Image generation adapter real-run completed."
        if adapter_cli_success and real_run
        else "Image generation adapter dry-run completed. No real image generation was performed."
        if adapter_cli_success
        else "Image generation adapter real-run failed."
        if real_run
        else "Image generation adapter dry-run failed. No real image generation was performed.",
        "execution_plan_path": str(execution_plan_path),
        "skill_task_path": skill_task_path,
        "adapter_result_path": str(adapter_result_path),
        "adapter_payload_path": str(adapter_payload_path),
        "adapter_cli_returncode": cli_result.get("returncode"),
        "adapter_cli_success": adapter_cli_success,
        "outputs": [],
        "summary": {
            "task_type": task_type,
            "count": count,
            "aspect_ratio": aspect_ratio,
            "reference_image_count": len(reference_images),
            "output_dir": output_dir,
        },
    }

    result_path = resolved_output_dir / "result.json"
    result_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    result["result_path"] = str(result_path)

    if not adapter_cli_success:
        stderr = str(cli_result.get("stderr") or "").strip()
        stdout = str(cli_result.get("stdout") or "").strip()
        detail = stderr or stdout or f"returncode={cli_result.get('returncode')}"
        raise RuntimeError(f"batch_image_tool {adapter_result_mode} failed: {detail}")

    return result
