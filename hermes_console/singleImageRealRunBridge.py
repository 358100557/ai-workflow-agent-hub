from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any


PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from hermes.context.task_context_store import TaskContextStore
from hermes.executor.plan_executor import PlanExecutor
from hermes.schemas.execution_plan import ExecutionPlan, ExecutionStep
from hermes.schemas.task_context import TaskContext


class NoRetryPolicy:
    def decide(self, *_args: Any, **_kwargs: Any) -> dict[str, Any]:
        return {
            "policy": "no_retry",
            "should_retry": False,
            "max_attempts": 0,
            "reason": "Phase 12-3A single image run disables automatic retry.",
        }


def _safe_response(payload: dict[str, Any]) -> None:
    sys.stdout.write(json.dumps(payload, ensure_ascii=False))


def _load_input(path: str) -> dict[str, Any]:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError("input must be an object")
    return data


def _required_text(data: dict[str, Any], key: str) -> str:
    value = str(data.get(key) or "").strip()
    if not value:
        raise ValueError(f"{key} is required")
    return value


def _image_outputs(output_dir: Path) -> list[Path]:
    suffixes = {".png", ".jpg", ".jpeg", ".webp"}
    if not output_dir.is_dir():
        return []
    return sorted(
        item
        for item in output_dir.rglob("*")
        if item.is_file() and item.suffix.lower() in suffixes and item.stat().st_size > 0
    )


def _run(input_data: dict[str, Any]) -> dict[str, Any]:
    task_id = _required_text(input_data, "taskId")
    prompt = _required_text(input_data, "prompt")
    ratio = _required_text(input_data, "ratio")
    provider = _required_text(input_data, "provider")
    output_dir = Path(_required_text(input_data, "outputDir")).resolve()
    task_dir = Path(_required_text(input_data, "taskDir")).resolve()

    output_dir.mkdir(parents=True, exist_ok=True)
    task_dir.mkdir(parents=True, exist_ok=True)

    legacy_task = {
        "task_id": task_id,
        "task_type": "image_generation",
        "count": 1,
        "aspect_ratio": ratio,
        "final_prompt": prompt,
        "user_request": prompt,
        "output_dir": str(output_dir),
        "task_dir": str(task_dir),
        "metadata": {
            "source": "hermes_console_phase_12_3a",
            "original_task_type": "image_generation",
        },
    }
    step = ExecutionStep(
        step_name="single_image_generation",
        step_type="image_generation",
        adapter="image_generation",
        provider=provider,
        input={
            "count": 1,
            "aspect_ratio": ratio,
            "output_dir": str(output_dir),
        },
        expected_output={
            "count": 1,
            "type": "image",
        },
        enabled=True,
        requires_approval=False,
        approval_status="approved",
        is_critical=False,
    )
    context = TaskContext(
        task_id=task_id,
        source="hermes_console",
        task_type="image_generation",
        raw_input=prompt,
        preferred_provider=provider,
        status="created",
        metadata={
            "context_dir": str(task_dir),
            "task_dir": str(task_dir),
            "output_dir": str(output_dir),
            "execution_scope": "single_image",
            "output_count": 1,
        },
    )
    plan = ExecutionPlan(
        task_id=task_id,
        trace_id=context.trace_id,
        source="hermes_console",
        task_type="image_generation",
        dry_run=False,
        preferred_provider=provider,
        steps=[step],
        execution_scope="single_image_real_run",
        allowed_steps=["image_generation"],
        blocked_steps=["batch_image", "video_generation"],
        auto_continue=True,
        requires_approval=True,
        approval_status="approved",
    )
    store = TaskContextStore(PROJECT_ROOT)
    store.save_context(context)
    result = PlanExecutor(store=store, retry_policy=NoRetryPolicy()).execute_plan(
        plan,
        context,
        task_dir=task_dir,
        legacy_task=legacy_task,
        dry_run=False,
        provider=provider,
    )

    images = _image_outputs(output_dir)
    if len(images) != 1:
        return {
            "ok": False,
            "status": "failed",
            "message": "generation failed; safe summary written",
            "failureType": "empty_output" if not images else "unexpected_output_count",
            "imageCount": len(images),
        }

    return {
        "ok": True,
        "status": "succeeded",
        "message": "generation completed",
        "imagePath": str(images[0]),
        "executionResultPath": str(result.get("execution_result_path") or ""),
    }


def main() -> int:
    if len(sys.argv) != 2:
        _safe_response({
            "ok": False,
            "status": "failed",
            "message": "generation failed; safe summary written",
            "failureType": "invalid_input",
        })
        return 2

    try:
        result = _run(_load_input(sys.argv[1]))
    except Exception:
        result = {
            "ok": False,
            "status": "failed",
            "message": "generation failed; safe summary written",
            "failureType": "provider_unavailable",
        }
    _safe_response(result)
    return 0 if result.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
