from __future__ import annotations

import json
import sys
from pathlib import Path


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from hermes.context.task_context_store import TaskContextStore
from hermes.observability.trace_writer import write_trace_event
from hermes.schemas.task_context import TaskContext
from hermes.schemas.task_request import StandardTaskRequest, now_iso
from hermes.validators.task_validator import validate_task_outputs


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def main() -> int:
    store = TaskContextStore(WORKSPACE_ROOT)
    task_id = StandardTaskRequest.generate_task_id("verify_v16")
    task_dir = WORKSPACE_ROOT / "workspace" / "tasks" / task_id
    task_dir.mkdir(parents=True, exist_ok=True)

    legacy_task = {
        "task_id": task_id,
        "task_type": "image_generation",
        "user_request": "V1.6 dry-run context store verification",
        "run_mode": "dry_run",
        "output_dir": str(task_dir),
        "metadata": {"source": "cli", "provider": "mock"},
        "created_at": now_iso(),
    }
    write_json(task_dir / "task.json", legacy_task)

    request = StandardTaskRequest.from_legacy_task(legacy_task, task_path=task_dir / "task.json", task_dir=task_dir)
    require(request.task_id == task_id, "StandardTaskRequest task_id mismatch")
    require(request.source == "cli", "StandardTaskRequest source mismatch")
    require(request.dry_run is True, "StandardTaskRequest dry_run mismatch")

    context = store.ensure_context_for_legacy_task(
        legacy_task,
        source="cli",
        task_path=task_dir / "task.json",
        task_dir=task_dir,
        output_dir=task_dir,
        dry_run=True,
    )
    require((task_dir / "standard_task_request.json").is_file(), "standard_task_request.json missing")
    require((task_dir / "context.json").is_file(), "context.json missing")
    require(context.status == "created", "initial context status is not created")

    loaded = TaskContext.load(task_dir / "context.json")
    require(loaded.task_id == task_id, "TaskContext load failed")

    store.update_status(task_dir, "running", current_step="mock_adapter")
    store.append_step(
        task_dir,
        {
            "step_name": "mock_adapter",
            "status": "done",
            "input_summary": "mock input",
            "output_summary": "mock output",
        },
    )
    adapter_result = {
        "adapter": "mock_adapter",
        "status": "success",
        "message": "mock adapter completed",
    }
    result = {
        "task_id": task_id,
        "status": "success",
        "executor": "mock_executor",
        "outputs": [],
    }
    write_json(task_dir / "adapter_result.json", adapter_result)
    write_json(task_dir / "result.json", result)
    store.append_adapter_result(task_dir, adapter_result)
    store.write_execution_result(task_dir, result)
    store.write_output_files(task_dir, [str(task_dir / "result.json"), str(task_dir / "adapter_result.json")])

    validation = validate_task_outputs(
        task_id=task_id,
        task_dir=task_dir,
        output_dir=task_dir,
        output_files=[str(task_dir / "result.json"), str(task_dir / "adapter_result.json")],
        require_adapter_result=True,
        write_context=True,
        store=store,
    )
    require(validation["ok"] is True, f"validator failed: {validation}")
    store.update_status(task_dir, "done")
    done_context = store.load_context(task_dir)
    require(done_context.status == "done", "done context status mismatch")

    trace_path = write_trace_event(
        trace_id=done_context.trace_id,
        task_id=task_id,
        stage="executor",
        step_name="execution_done",
        status="done",
        input_summary="verify dry-run",
        output_summary=str(task_dir / "result.json"),
        metadata={"script": "verify_v1_6_context_store"},
    )
    require(Path(trace_path).is_file(), "traces.jsonl missing")

    failure_id = StandardTaskRequest.generate_task_id("verify_v16_failed")
    failure_dir = WORKSPACE_ROOT / "workspace" / "tasks" / failure_id
    failure_task = {
        "task_id": failure_id,
        "task_type": "image_generation",
        "user_request": "V1.6 failure context verification",
        "run_mode": "dry_run",
        "output_dir": str(failure_dir),
    }
    write_json(failure_dir / "task.json", failure_task)
    store.ensure_context_for_legacy_task(failure_task, task_path=failure_dir / "task.json", task_dir=failure_dir, output_dir=failure_dir)
    store.write_error(failure_dir, "mock failure", {"reason": "verify failure path"})
    failed_context = store.load_context(failure_dir)
    require(failed_context.status == "failed", "failed context status mismatch")
    require(bool(failed_context.error_reason), "failed context error_reason missing")

    old_id = StandardTaskRequest.generate_task_id("verify_v16_old")
    old_dir = WORKSPACE_ROOT / "workspace" / "tasks" / old_id
    old_task = {
        "task_id": old_id,
        "task_type": "image_generation",
        "raw_request": "legacy task without context",
        "output_dir": str(old_dir),
    }
    write_json(old_dir / "task.json", old_task)
    require(not (old_dir / "context.json").exists(), "old context unexpectedly exists before load")
    old_context = store.load_context(old_dir)
    require(old_context.task_id == old_id, "legacy task compatibility load failed")
    require((old_dir / "context.json").is_file(), "legacy context was not created")

    print("[PASS] StandardTaskRequest created")
    print("[PASS] TaskContext saved and loaded")
    print("[PASS] TaskContextStore load/save/update_status/write_error")
    print("[PASS] standard_task_request.json and context.json generated")
    print("[PASS] success context.status=done")
    print("[PASS] failure context.status=failed with error_reason")
    print(f"[PASS] trace written: {trace_path}")
    print("[PASS] legacy task.json without context is compatible")
    print(f"verify_task_dir: {task_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

