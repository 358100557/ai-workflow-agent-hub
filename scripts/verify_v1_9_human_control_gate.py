from __future__ import annotations

import json
import sys
from pathlib import Path


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from hermes.control.execution_scope import apply_execution_scope_to_plan, get_allowed_step_types, mark_critical_steps
from hermes.context.task_context_store import TaskContextStore
from hermes.executor.plan_executor import PlanExecutor
from hermes.planner.planner import HermesPlanner
from hermes.schemas.execution_plan import ExecutionPlan, ExecutionStep, load_execution_plan, save_execution_plan
from hermes.schemas.task_request import StandardTaskRequest, now_iso


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def trace_contains(trace_id: str, step_name: str, status: str | None = None) -> bool:
    trace_path = WORKSPACE_ROOT / "logs" / "traces.jsonl"
    if not trace_path.is_file():
        return False
    for line in trace_path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        try:
            payload = json.loads(line)
        except json.JSONDecodeError:
            continue
        if payload.get("trace_id") != trace_id or payload.get("step_name") != step_name:
            continue
        if status is None or payload.get("status") == status:
            return True
    return False


def build_request(
    task_id: str,
    task_type: str,
    task_dir: Path,
    *,
    raw_input: str,
    dry_run: bool = True,
    **control: object,
) -> StandardTaskRequest:
    return StandardTaskRequest(
        task_id=task_id,
        source="cli",
        raw_input=raw_input,
        task_type=task_type,
        preferred_provider="mock",
        created_at=now_iso(),
        metadata={"context_dir": str(task_dir), "output_dir": str(task_dir), "provider": "mock"},
        files=[],
        dry_run=dry_run,
        **control,
    )


def create_context_and_request(task_type: str, *, prefix: str, raw_input: str, **control: object) -> tuple[TaskContextStore, Path, StandardTaskRequest]:
    store = TaskContextStore(WORKSPACE_ROOT)
    task_id = StandardTaskRequest.generate_task_id(prefix)
    task_dir = WORKSPACE_ROOT / "workspace" / "tasks" / task_id
    task_dir.mkdir(parents=True, exist_ok=True)
    request = build_request(task_id, task_type, task_dir, raw_input=raw_input, **control)
    write_json(
        task_dir / "task.json",
        {
            "task_id": task_id,
            "task_type": task_type,
            "prompt": request.raw_input,
            "run_mode": "dry_run",
            "output_dir": str(task_dir),
            "metadata": {"provider": "mock"},
        },
    )
    store.write_task_request(request, task_dir)
    store.create_context(request)
    return store, task_dir, request


class RaisingHealthChecker:
    def check_step(self, *_args, **_kwargs):  # noqa: ANN001
        raise AssertionError("HealthChecker must not be called for disabled or pending approval steps")


def image_step() -> ExecutionStep:
    return ExecutionStep(
        step_id="step_image_generation_001",
        step_name="image_generation",
        step_type="image_generation",
        adapter="image_generation",
        provider="mock",
        input={"raw_input": "image", "metadata": {}},
        expected_output={"type": "image_file"},
    )


def video_step(*, enabled: bool = True, requires_approval: bool = False, approval_status: str = "not_required") -> ExecutionStep:
    return ExecutionStep(
        step_id="step_video_generation_001",
        step_name="video_generation",
        step_type="video_generation",
        adapter="workflow_runner",
        provider="mock",
        input={"raw_input": "video", "metadata": {}},
        expected_output={"type": "video_file"},
        enabled=enabled,
        requires_approval=requires_approval,
        approval_status=approval_status,
        is_critical=True,
    )


def publish_step() -> ExecutionStep:
    return ExecutionStep(
        step_id="step_publish_001",
        step_name="publish",
        step_type="publish",
        adapter=None,
        provider="mock",
        input={"raw_input": "publish", "metadata": {}},
        expected_output={"type": "publish_result"},
        is_critical=True,
    )


def plan_with_steps(store: TaskContextStore, task_dir: Path, steps: list[ExecutionStep], *, task_type: str = "image_generation") -> ExecutionPlan:
    context = store.load_context(task_dir)
    plan = ExecutionPlan(
        task_id=context.task_id,
        trace_id=context.trace_id,
        source=context.source,
        task_type=task_type,
        dry_run=True,
        preferred_provider="mock",
        steps=steps,
        metadata={"test": "v1_9"},
    )
    save_execution_plan(plan, task_dir)
    store.write_execution_plan(task_dir, plan.to_dict())
    return plan


def verify_image_only_blocks_video() -> None:
    store, task_dir, request = create_context_and_request(
        "image_generation",
        prefix="verify_v19_image_only",
        raw_input="我需要生图，但不要生成视频",
    )
    plan = HermesPlanner(store=store).create_plan(request, store.load_context(task_dir), task_dir=task_dir)
    context = store.load_context(task_dir)
    require(plan.execution_scope == "image_only", f"unexpected scope: {plan.execution_scope}")
    require("video_generation" in plan.blocked_steps, f"video_generation not blocked: {plan.blocked_steps}")
    enabled_video = [step for step in plan.steps if step.step_type == "video_generation" and step.enabled]
    require(not enabled_video, "Planner produced enabled video_generation despite user block")
    for step in plan.steps:
        if step.step_type == "video_generation":
            require(step.skip_reason == "blocked_by_user_request", f"wrong video skip_reason: {step.skip_reason}")
    events = context.control_events
    require(any(item.get("event_type") in {"scope_resolved", "step_blocked"} for item in events), "control event missing")


def verify_blocked_priority_over_scope() -> None:
    store, task_dir, request = create_context_and_request(
        "image_generation",
        prefix="verify_v19_blocked_priority",
        raw_input="manual plan",
        blocked_steps=["video_generation"],
    )
    plan = plan_with_steps(store, task_dir, [image_step(), video_step()])
    mark_critical_steps(plan)
    apply_execution_scope_to_plan(plan, request)
    image = next(step for step in plan.steps if step.step_type == "image_generation")
    video = next(step for step in plan.steps if step.step_type == "video_generation")
    require(image.enabled is True, "image_generation should remain enabled")
    require(video.enabled is False, "blocked video_generation should be disabled")
    require(video.skip_reason == "blocked_by_user_request", f"wrong blocked skip_reason: {video.skip_reason}")


def verify_executor_skips_disabled_without_health_check() -> None:
    store, task_dir, _request = create_context_and_request(
        "video_generation",
        prefix="verify_v19_disabled_executor",
        raw_input="disabled video step",
    )
    disabled = video_step(enabled=False)
    disabled.skip_reason = "blocked_by_user_request"
    disabled.control_reason = "step explicitly blocked by user"
    plan = plan_with_steps(store, task_dir, [disabled], task_type="video_generation")
    result = PlanExecutor(store=store, health_checker=RaisingHealthChecker()).execute_plan(
        plan,
        store.load_context(task_dir),
        task_dir=task_dir,
        dry_run=True,
    )
    context = store.load_context(task_dir)
    loaded_plan = load_execution_plan(task_dir)
    require(loaded_plan.steps[0].status == "skipped", "disabled step was not skipped")
    require(not context.health_checks, "HealthChecker ran for disabled step")
    require(not result["steps"][0].get("adapter_result_path"), "disabled step generated adapter result")
    require(trace_contains(plan.trace_id, "executor_step_skipped", "skipped"), "executor_step_skipped trace missing")
    require(any(step.get("status") == "skipped" for step in context.previous_steps), "skipped previous_step missing")


def verify_pending_approval_does_not_execute() -> None:
    store, task_dir, _request = create_context_and_request(
        "video_generation",
        prefix="verify_v19_pending_approval",
        raw_input="pending approval",
    )
    plan = plan_with_steps(store, task_dir, [video_step(requires_approval=True, approval_status="pending")], task_type="video_generation")
    plan.requires_approval = True
    plan.approval_status = "pending"
    save_execution_plan(plan, task_dir)
    store.write_execution_plan(task_dir, plan.to_dict())
    result = PlanExecutor(store=store, health_checker=RaisingHealthChecker()).execute_plan(
        plan,
        store.load_context(task_dir),
        task_dir=task_dir,
        dry_run=True,
    )
    context = store.load_context(task_dir)
    loaded_plan = load_execution_plan(task_dir)
    require(loaded_plan.steps[0].status == "waiting_approval", f"unexpected step status: {loaded_plan.steps[0].status}")
    require(result["status"] == "waiting_approval", f"unexpected result status: {result['status']}")
    require(context.status == "waiting_approval", f"context should wait approval, got {context.status}")
    require(not context.health_checks, "HealthChecker ran for pending approval step")
    require(trace_contains(plan.trace_id, "executor_step_waiting_approval", "waiting_approval"), "waiting approval trace missing")


def verify_full_pipeline_pauses_on_critical_steps() -> None:
    store, task_dir, request = create_context_and_request(
        "image_generation",
        prefix="verify_v19_full_pipeline",
        raw_input="帮我做完整流程，但每一步我确认后再继续",
    )
    plan = HermesPlanner(store=store).create_plan(request, store.load_context(task_dir), task_dir=task_dir)
    step_types = [step.step_type for step in plan.steps]
    require({"image_generation", "video_generation", "publish"}.issubset(set(step_types)), f"full plan incomplete: {step_types}")
    video = next(step for step in plan.steps if step.step_type == "video_generation")
    publish = next(step for step in plan.steps if step.step_type == "publish")
    require(video.requires_approval and video.approval_status == "pending", "video critical step not pending approval")
    require(publish.requires_approval and publish.approval_status == "pending", "publish critical step not pending approval")
    result = PlanExecutor(store=store).execute_plan(plan, store.load_context(task_dir), task_dir=task_dir, dry_run=True)
    context = store.load_context(task_dir)
    loaded_plan = load_execution_plan(task_dir)
    require(loaded_plan.steps[0].status == "done", "first image step should execute")
    require(loaded_plan.steps[1].status == "waiting_approval", "video step should pause for approval")
    require(loaded_plan.steps[2].status == "planned", "publish should remain planned after pause")
    require(result["status"] == "waiting_approval", f"full pipeline did not pause: {result['status']}")
    require(context.status == "waiting_approval", f"context did not pause: {context.status}")
    require(trace_contains(plan.trace_id, "approval_pending"), "approval_pending trace missing")
    require(trace_contains(plan.trace_id, "executor_step_waiting_approval", "waiting_approval"), "executor waiting trace missing")
    require(any(item.get("event_type") == "approval_pending" for item in context.control_events), "approval_pending control event missing")


def verify_task_default_is_not_full_pipeline() -> None:
    store, task_dir, request = create_context_and_request(
        "image_generation",
        prefix="verify_v19_task_default",
        raw_input="default image task",
        execution_scope="task_default",
    )
    plan = plan_with_steps(store, task_dir, [image_step(), video_step(), publish_step()])
    mark_critical_steps(plan)
    apply_execution_scope_to_plan(plan, request)
    require(get_allowed_step_types("task_default", "image_generation") == ["image_generation", "validate", "notify"], "task_default image mapping changed")
    image = next(step for step in plan.steps if step.step_type == "image_generation")
    video = next(step for step in plan.steps if step.step_type == "video_generation")
    publish = next(step for step in plan.steps if step.step_type == "publish")
    require(image.enabled is True, "image_generation should be allowed by task_default")
    require(video.enabled is False and video.skip_reason == "blocked_by_execution_scope", "video_generation should be blocked by image task_default")
    require(publish.enabled is False and publish.skip_reason == "blocked_by_execution_scope", "publish should be blocked by image task_default")


def verify_old_plan_compatibility() -> None:
    store, task_dir, _request = create_context_and_request(
        "image_generation",
        prefix="verify_v19_old_plan",
        raw_input="old plan compatibility",
    )
    context = store.load_context(task_dir)
    old_payload = {
        "plan_id": "legacy_plan_v18",
        "task_id": context.task_id,
        "trace_id": context.trace_id,
        "source": "cli",
        "task_type": "image_generation",
        "dry_run": True,
        "preferred_provider": "mock",
        "status": "planned",
        "steps": [
            {
                "step_id": "legacy_step_image_001",
                "step_name": "image_generation",
                "step_type": "image_generation",
                "adapter": "image_generation",
                "provider": "mock",
                "input": {"raw_input": "legacy", "metadata": {"output_dir": str(task_dir)}},
                "expected_output": {"type": "image_file"},
                "status": "planned",
            }
        ],
    }
    write_json(task_dir / "execution_plan.json", old_payload)
    plan = load_execution_plan(task_dir)
    require(plan.execution_scope == "task_default", "old plan execution_scope default missing")
    require(plan.allowed_steps == [], "old plan allowed_steps default missing")
    require(plan.blocked_steps == [], "old plan blocked_steps default missing")
    require(plan.auto_continue is False, "old plan auto_continue default missing")
    require(plan.requires_approval is False, "old plan requires_approval default missing")
    require(plan.approval_status == "not_required", "old plan approval_status default missing")
    step = plan.steps[0]
    require(step.enabled is True, "old step enabled default missing")
    require(step.requires_approval is False, "old step requires_approval default missing")
    require(step.approval_status == "not_required", "old step approval_status default missing")
    require(step.skip_reason is None, "old step skip_reason default missing")
    result = PlanExecutor(store=store).execute_plan(plan, context, task_dir=task_dir, dry_run=True)
    require(result["status"] in {"done", "partial"}, f"old plan dry-run changed: {result['status']}")


def main() -> int:
    verify_image_only_blocks_video()
    verify_blocked_priority_over_scope()
    verify_executor_skips_disabled_without_health_check()
    verify_pending_approval_does_not_execute()
    verify_full_pipeline_pauses_on_critical_steps()
    verify_task_default_is_not_full_pipeline()
    verify_old_plan_compatibility()
    print("[PASS] image-only raw input blocks video generation")
    print("[PASS] blocked_steps overrides allowed/scope decisions")
    print("[PASS] disabled steps skip without HealthChecker or adapter mock")
    print("[PASS] pending approval steps pause without execution")
    print("[PASS] full_pipeline with auto_continue=false pauses at critical step")
    print("[PASS] task_default does not expand to full_pipeline")
    print("[PASS] old execution_plan defaults remain V1.8-compatible")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
