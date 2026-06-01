from __future__ import annotations

import argparse
import shutil
from pathlib import Path
from typing import Any

from hermes.context.task_context_store import TaskContextStore, safe_context_call
from hermes.observability.trace_writer import safe_write_trace_event
from hermes.task_router import run_task as route_task_file
from hermes.task_state import (
    append_task_log,
    ensure_task_identity,
    ensure_workspace,
    load_task_json,
    make_v06_compatible_task,
    save_task_json,
    update_task_status,
)


def _unique_destination(directory: Path, filename: str) -> Path:
    destination = directory / filename
    if not destination.exists():
        return destination
    stem = destination.stem
    suffix = destination.suffix
    index = 1
    while True:
        candidate = directory / f"{stem}_{index}{suffix}"
        if not candidate.exists():
            return candidate
        index += 1


def _move_task_file(source: Path, destination_dir: Path) -> Path:
    destination_dir.mkdir(parents=True, exist_ok=True)
    destination = _unique_destination(destination_dir, source.name)
    shutil.move(str(source), str(destination))
    return destination


def process_task_file(task_path: Path, workspace_paths: dict[str, Path], force_real_run: bool = False) -> dict[str, Any]:
    running_path: Path | None = None
    task: dict[str, Any] = {}
    task_id = "unknown"
    log_dir = workspace_paths["logs"]
    context_store = TaskContextStore()
    context_key: str | Path | None = None
    context = None

    try:
        task = load_task_json(task_path)
        task = ensure_task_identity(task)
        task_id = str(task["task_id"])
        task = update_task_status(task, "created")
        save_task_json(task, task_path)
        append_task_log(log_dir, task_id, f"picked from inbox: {task_path}")

        running_path = _move_task_file(task_path, workspace_paths["running"])
        append_task_log(log_dir, task_id, f"moved to running: {running_path}")

        is_workflow_task = str(task.get("task_type") or "").strip() == "workflow_task"
        if not is_workflow_task:
            task = make_v06_compatible_task(task, workspace_paths, force_real_run=force_real_run)
        context_key = Path(str(task.get("output_dir") or running_path.parent)) if not is_workflow_task else running_path.parent
        context = safe_context_call(
            "ensure watcher task context",
            context_store.ensure_context_for_legacy_task,
            task,
            source=str((task.get("metadata") or {}).get("source") or "system") if isinstance(task.get("metadata"), dict) else "system",
            task_path=running_path,
            task_dir=context_key,
            output_dir=task.get("output_dir") or context_key,
            dry_run=str(task.get("run_mode") or task.get("mode") or "dry_run") != "real_run",
        )
        task = update_task_status(task, "running")
        save_task_json(task, running_path)
        append_task_log(log_dir, task_id, f"status=running run_mode={task.get('run_mode') or task.get('mode') or 'dry_run'}")
        if context_key is not None:
            safe_context_call("update context status", context_store.update_status, context_key, "running", "watcher_dispatch")
        if context is not None:
            safe_write_trace_event(
                trace_id=context.trace_id,
                task_id=context.task_id,
                stage="executor",
                step_name="execution_started",
                status="running",
                input_summary=task.get("user_request") or task.get("prompt") or "",
                output_summary=str(task.get("output_dir") or ""),
                metadata={"entry": "hermes_watch"},
            )

        result = route_task_file(str(running_path), notify_override=False, force_real_run=force_real_run)
        if result.get("status") == "failed":
            raise RuntimeError(str((result.get("error") or {}).get("message") or "workflow failed"))
        task["hermes_result"] = {
            "task_id": result.get("task_id"),
            "workflow_id": result.get("workflow_id"),
            "output_dir": result.get("output_dir") or result.get("workflow_dir"),
            "result_path": result.get("result_path") or result.get("workflow_result_path"),
            "run_mode": result.get("run_mode") or result.get("mode"),
        }
        task = update_task_status(task, "success")
        save_task_json(task, running_path)
        done_path = _move_task_file(running_path, workspace_paths["done"])
        append_task_log(log_dir, task_id, f"status=success moved to done: {done_path}")
        if context_key is not None:
            safe_context_call(
                "append watcher step",
                context_store.append_step,
                context_key,
                {
                    "step_name": "watcher_dispatch",
                    "status": "done",
                    "input_summary": str(task_path),
                    "output_summary": str(done_path),
                },
            )
            safe_context_call("update context status", context_store.update_status, context_key, "done", None)
        return {"ok": True, "task_id": task_id, "task_file": str(done_path), "result": result}

    except Exception as exc:
        error_text = str(exc)
        if not task:
            task = {"task_id": task_id}
        try:
            task = ensure_task_identity(task)
            task_id = str(task["task_id"])
            task = update_task_status(task, "failed", error=error_text)
            failure_source = running_path or task_path
            save_task_json(task, failure_source)
            failed_path = _move_task_file(failure_source, workspace_paths["failed"])
            append_task_log(log_dir, task_id, f"status=failed moved to failed: {failed_path}")
            append_task_log(log_dir, task_id, f"error={error_text}")
            if context_key is not None:
                safe_context_call(
                    "write watcher context error",
                    context_store.write_error,
                    context_key,
                    error_text,
                    {"entry": "hermes_watch", "task_file": str(failed_path)},
                )
            if context is not None:
                safe_write_trace_event(
                    trace_id=context.trace_id,
                    task_id=context.task_id,
                    stage="executor",
                    step_name="execution_failed",
                    status="failed",
                    output_summary=str(failed_path),
                    error_reason=error_text,
                    metadata={"entry": "hermes_watch"},
                )
            return {"ok": False, "task_id": task_id, "task_file": str(failed_path), "error": error_text}
        except Exception as move_exc:
            append_task_log(log_dir, task_id, f"failed to record task failure: {move_exc}; original error={error_text}")
            return {"ok": False, "task_id": task_id, "task_file": str(task_path), "error": error_text}


def run_once(workspace_dir: str = "hermes_workspace", force_real_run: bool = False) -> list[dict[str, Any]]:
    workspace_paths = ensure_workspace(workspace_dir)
    task_files = sorted(workspace_paths["inbox"].glob("*.json"))
    results: list[dict[str, Any]] = []
    if not task_files:
        print(f"[Hermes V0.9] inbox empty: {workspace_paths['inbox']}")
        return results

    for task_file in task_files:
        result = process_task_file(task_file, workspace_paths, force_real_run=force_real_run)
        results.append(result)
        status = "success" if result.get("ok") else "failed"
        print(f"[Hermes V0.9] {status}: {result.get('task_id')} -> {result.get('task_file')}")
        if result.get("error"):
            print(f"[Hermes V0.9] error: {result['error']}")
    return results


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Hermes V0.9 local task inbox watcher.")
    parser.add_argument("--once", action="store_true", help="Scan inbox once, process tasks, then exit.")
    parser.add_argument("--workspace", default="hermes_workspace", help="Hermes workspace directory.")
    parser.add_argument("--real-run", action="store_true", help="Force real-run for inbox tasks.")
    return parser.parse_args()


def main() -> int:
    args = _parse_args()
    if not args.once:
        print("Hermes V0.9 currently supports --once only.")
        print("Usage: python hermes_watch.py --once")
        return 2
    results = run_once(args.workspace, force_real_run=args.real_run)
    return 1 if any(not item.get("ok") for item in results) else 0


if __name__ == "__main__":
    raise SystemExit(main())
