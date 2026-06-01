from __future__ import annotations

import json
import shutil
from datetime import datetime
from pathlib import Path
from typing import Any

from hermes.context.task_context_store import TaskContextStore, safe_context_call
from hermes.observability.trace_writer import safe_write_trace_event
from hermes.planner.planner import HermesPlanner
from hermes.schemas.task_request import StandardTaskRequest
from hermes.workflow.stage_registry import get_stage_class
from hermes.workflow.stage_result import now_iso, write_stage_result
from hermes.workflow.workflow_context import WorkflowContext
from hermes.workflow.workflow_registry import PROJECT_ROOT, get_workflow_definition
from hermes.workflow.workflow_result import write_workflow_result
from hermes.workflow.workflow_state import create_workflow_state, save_workflow_state


class WorkflowRunner:
    def __init__(self, workspace_root: str | Path | None = None) -> None:
        self.project_root = PROJECT_ROOT
        self.workspace_root = Path(workspace_root) if workspace_root else self.project_root / "hermes_workspace"

    def run(self, task_path: str | Path) -> dict[str, Any]:
        source_task_path = self._resolve_path(task_path)
        task = self._load_json(source_task_path)
        workflow_type = str(task.get("workflow_type") or "").strip()
        if not workflow_type:
            raise ValueError("workflow_task missing workflow_type")

        definition = get_workflow_definition(workflow_type)
        template = self._load_json(Path(definition["template_path"]))
        workflow_id = str(task.get("workflow_id") or self._generate_workflow_id()).strip()
        mode = str(task.get("mode") or template.get("default_mode") or "dry_run").strip()
        stages = self._resolve_stages(task, template)
        fail_policy = task.get("fail_policy") if isinstance(task.get("fail_policy"), dict) else template.get("fail_policy", {})
        fail_policy_type = str((fail_policy or {}).get("type") or "stop_on_fail")

        workflow_dir = self.workspace_root / "workflows" / workflow_id
        workflow_dir.mkdir(parents=True, exist_ok=True)
        normalized_task = dict(task)
        normalized_task["workflow_id"] = workflow_id
        normalized_task["mode"] = mode
        normalized_task["inputs"] = self._prepare_inputs(task.get("inputs") or {}, source_task_path, workflow_dir)
        (workflow_dir / "workflow_task.json").write_text(
            json.dumps(normalized_task, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        context_store = TaskContextStore()
        task_context = safe_context_call(
            "ensure workflow context",
            context_store.ensure_context_for_legacy_task,
            normalized_task,
            source=str((normalized_task.get("metadata") or {}).get("source") or "cli") if isinstance(normalized_task.get("metadata"), dict) else "cli",
            task_path=workflow_dir / "workflow_task.json",
            task_dir=workflow_dir,
            output_dir=workflow_dir,
            dry_run=mode != "real_run",
        )
        if task_context is not None:
            workflow_request = StandardTaskRequest.from_legacy_task(
                normalized_task,
                task_path=workflow_dir / "workflow_task.json",
                task_dir=workflow_dir,
                output_dir=workflow_dir,
                dry_run=mode != "real_run",
            )
            safe_context_call(
                "create workflow execution plan",
                HermesPlanner(store=context_store).create_plan,
                workflow_request,
                task_context,
                workflow_dir,
            )

        state = create_workflow_state(workflow_id, workflow_type, stages)
        save_workflow_state(workflow_dir, state)
        started_at = now_iso()
        context = WorkflowContext(
            project_root=self.project_root,
            workflow_dir=workflow_dir,
            workflow_task=normalized_task,
            workflow_id=workflow_id,
            workflow_type=workflow_type,
            mode=mode,
            inputs=normalized_task["inputs"],
        )
        context.log(f"[{started_at}] workflow started: {workflow_id} type={workflow_type} mode={mode}")

        failed_stage: str | None = None
        workflow_error: dict[str, Any] | None = None
        state["status"] = "running"
        save_workflow_state(workflow_dir, state)
        if task_context is not None:
            safe_context_call("update workflow context status", context_store.update_status, workflow_dir, "running", "workflow_started")
            safe_write_trace_event(
                trace_id=task_context.trace_id,
                task_id=task_context.task_id,
                stage="executor",
                step_name="execution_started",
                status="running",
                input_summary=str(normalized_task.get("prompt") or normalized_task.get("workflow_type") or ""),
                output_summary=str(workflow_dir),
                metadata={"workflow_type": workflow_type, "mode": mode},
            )

        for stage in stages:
            stage_id = str(stage["stage_id"])
            stage_type = str(stage["stage_type"])
            if not bool(stage.get("enabled", True)):
                state["stages"][stage_id] = "skipped"
                save_workflow_state(workflow_dir, state)
                continue

            state["current_stage"] = stage_id
            state["stages"][stage_id] = "running"
            save_workflow_state(workflow_dir, state)
            safe_context_call("update workflow context stage", context_store.update_status, workflow_dir, "running", stage_id)
            started_stage_at = now_iso()
            context.stage_dir(stage_id)
            stage_class = get_stage_class(stage_type)
            if stage_class is None:
                finished_stage_at = now_iso()
                stage_result = write_stage_result(
                    workflow_dir,
                    stage_id,
                    stage_type,
                    "failed",
                    started_stage_at,
                    finished_stage_at,
                    error={"message": f"Unsupported stage_type: {stage_type}"},
                )
                context.stage_results.append(stage_result)
                failed_stage = stage_id
                workflow_error = stage_result["error"]
                state["stages"][stage_id] = "failed"
                save_workflow_state(workflow_dir, state)
                safe_context_call(
                    "append workflow unsupported stage",
                    context_store.append_step,
                    workflow_dir,
                    {
                        "step_name": stage_id,
                        "status": "failed",
                        "started_at": started_stage_at,
                        "ended_at": finished_stage_at,
                        "input_summary": stage_type,
                        "output_summary": "",
                        "error_reason": f"Unsupported stage_type: {stage_type}",
                    },
                )
                if fail_policy_type == "stop_on_fail":
                    break
                continue

            try:
                outputs = stage_class().run(context, stage)
                finished_stage_at = now_iso()
                stage_result = write_stage_result(
                    workflow_dir,
                    stage_id,
                    stage_type,
                    "success",
                    started_stage_at,
                    finished_stage_at,
                    inputs=outputs.get("inputs", {}),
                    outputs=outputs.get("outputs", {}),
                )
                state["stages"][stage_id] = "success"
                context.log(f"[{finished_stage_at}] stage success: {stage_id}")
                safe_context_call(
                    "append workflow stage",
                    context_store.append_step,
                    workflow_dir,
                    {
                        "step_name": stage_id,
                        "status": "done",
                        "started_at": started_stage_at,
                        "ended_at": finished_stage_at,
                        "input_summary": stage_type,
                        "output_summary": json.dumps(outputs.get("outputs", {}), ensure_ascii=False)[:500],
                    },
                )
            except Exception as exc:
                finished_stage_at = now_iso()
                error = self._stage_error(exc)
                stage_result = write_stage_result(
                    workflow_dir,
                    stage_id,
                    stage_type,
                    "failed",
                    started_stage_at,
                    finished_stage_at,
                    error=error,
                )
                failed_stage = stage_id
                workflow_error = error
                state["stages"][stage_id] = "failed"
                context.log(f"[{finished_stage_at}] stage failed: {stage_id}: {error.get('message')}")
                safe_context_call(
                    "append workflow failed stage",
                    context_store.append_step,
                    workflow_dir,
                    {
                        "step_name": stage_id,
                        "status": "failed",
                        "started_at": started_stage_at,
                        "ended_at": finished_stage_at,
                        "input_summary": stage_type,
                        "output_summary": "",
                        "error_reason": str(error.get("message") or error),
                    },
                )

            context.stage_results.append(stage_result)
            save_workflow_state(workflow_dir, state)
            if stage_result["status"] == "failed" and fail_policy_type == "stop_on_fail":
                break

        finished_at = now_iso()
        status = "failed" if failed_stage else "success"
        state["status"] = status
        state["current_stage"] = None
        save_workflow_state(workflow_dir, state)
        workflow_result = {
            "workflow_id": workflow_id,
            "workflow_type": workflow_type,
            "task_type": "workflow_task",
            "mode": mode,
            "status": status,
            "started_at": started_at,
            "finished_at": finished_at,
            "stages": [
                {
                    "stage_id": item["stage_id"],
                    "stage_type": item["stage_type"],
                    "status": item["status"],
                }
                for item in context.stage_results
            ],
            "outputs": self._collect_outputs(context.stage_results) if status == "success" else {},
            "failed_stage": failed_stage,
            "error": workflow_error,
            "workflow_dir": str(workflow_dir),
        }
        result_path = write_workflow_result(workflow_dir, workflow_result)
        workflow_result["workflow_result_path"] = result_path
        context.log(f"[{finished_at}] workflow finished: status={status}")
        context_status = "failed" if failed_stage else "done"
        safe_context_call("write workflow result", context_store.write_execution_result, workflow_dir, workflow_result)
        safe_context_call(
            "write workflow output files",
            context_store.write_output_files,
            workflow_dir,
            self._workflow_output_files(workflow_result),
        )
        if workflow_error:
            safe_context_call(
                "write workflow context error",
                context_store.write_error,
                workflow_dir,
                str(workflow_error.get("message") or workflow_error),
                workflow_error,
            )
        else:
            safe_context_call("update workflow context status", context_store.update_status, workflow_dir, context_status, None)
        if task_context is not None:
            safe_write_trace_event(
                trace_id=task_context.trace_id,
                task_id=task_context.task_id,
                stage="executor",
                step_name="execution_failed" if failed_stage else "execution_done",
                status=context_status,
                input_summary=workflow_type,
                output_summary=result_path,
                error_reason=str((workflow_error or {}).get("message") or ""),
                metadata={"failed_stage": failed_stage, "mode": mode},
            )
        return workflow_result

    def _resolve_path(self, path: str | Path) -> Path:
        resolved = Path(path)
        if resolved.is_absolute():
            return resolved
        return self.project_root / resolved

    def _load_json(self, path: Path) -> dict[str, Any]:
        payload = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(payload, dict):
            raise ValueError(f"JSON must be an object: {path}")
        return payload

    def _generate_workflow_id(self) -> str:
        return f"workflow_{datetime.now().strftime('%Y%m%d_%H%M%S')}"

    def _resolve_stages(self, task: dict[str, Any], template: dict[str, Any]) -> list[dict[str, Any]]:
        raw_stages = task.get("stages") if isinstance(task.get("stages"), list) and task.get("stages") else template.get("stages")
        if not isinstance(raw_stages, list) or not raw_stages:
            raise ValueError("workflow has no stages")
        stages: list[dict[str, Any]] = []
        for item in raw_stages:
            if not isinstance(item, dict):
                raise ValueError("workflow stage must be an object")
            if not str(item.get("stage_id") or "").strip() or not str(item.get("stage_type") or "").strip():
                raise ValueError("workflow stage missing stage_id or stage_type")
            stages.append(dict(item))
        return stages

    def _prepare_inputs(self, raw_inputs: Any, source_task_path: Path, workflow_dir: Path) -> dict[str, Any]:
        if not isinstance(raw_inputs, dict):
            raise ValueError("workflow inputs must be an object")
        inputs = dict(raw_inputs)
        inputs_dir = workflow_dir / "inputs"
        inputs_dir.mkdir(parents=True, exist_ok=True)

        if str(inputs.get("reference_video") or "").strip():
            inputs["reference_video"] = self._copy_input_file(str(inputs["reference_video"]), source_task_path, inputs_dir)

        product_images = inputs.get("product_images")
        if isinstance(product_images, list):
            inputs["product_images"] = [
                self._copy_input_file(str(item), source_task_path, inputs_dir) if str(item or "").strip() else str(item)
                for item in product_images
            ]
        return inputs

    def _copy_input_file(self, value: str, source_task_path: Path, inputs_dir: Path) -> str:
        source = Path(value)
        candidates = [
            source if source.is_absolute() else source_task_path.parent / source,
            source if source.is_absolute() else self.project_root / source,
        ]
        existing = next((candidate for candidate in candidates if candidate.is_file()), None)
        destination = inputs_dir / Path(value).name
        if existing is not None:
            if existing.resolve() != destination.resolve():
                shutil.copy2(existing, destination)
            return f"inputs/{destination.name}"
        return f"inputs/{destination.name}"

    def _stage_error(self, exc: Exception) -> dict[str, Any]:
        text = str(exc)
        if isinstance(exc, ValueError) and exc.args and isinstance(exc.args[0], dict):
            return dict(exc.args[0])
        return {"message": text, "detail": exc.__class__.__name__}

    def _collect_outputs(self, stage_results: list[dict[str, Any]]) -> dict[str, Any]:
        outputs: dict[str, Any] = {}
        for item in stage_results:
            stage_outputs = item.get("outputs")
            if isinstance(stage_outputs, dict):
                outputs.update(stage_outputs)
        return outputs

    def _workflow_output_files(self, workflow_result: dict[str, Any]) -> list[str]:
        files = [str(workflow_result.get("workflow_result_path") or "").strip()]
        outputs = workflow_result.get("outputs")
        if isinstance(outputs, dict):
            for value in outputs.values():
                if isinstance(value, str) and value.strip():
                    files.append(value.strip())
                elif isinstance(value, list):
                    files.extend(str(item).strip() for item in value if str(item or "").strip())
        return [item for item in sorted(dict.fromkeys(files)) if item]
