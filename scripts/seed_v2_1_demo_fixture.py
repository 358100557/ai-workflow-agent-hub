from __future__ import annotations

import json
import shutil
import sys
import uuid
from pathlib import Path
from typing import Any


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from hermes.schemas.failure_memory import FAILURE_MEMORY_MAX_ENTRIES, normalize_failure_memory_entry
from hermes.schemas.golden_memory import normalize_golden_memory_entry
from hermes.schemas.task_request import sanitize_for_storage


FIXTURE_PATH = WORKSPACE_ROOT / "data" / "demo" / "hermes_v2_1_demo_fixture.json"
HERMES_WORKSPACE = WORKSPACE_ROOT / "hermes_workspace"
TASK_LOCATIONS = ("inbox", "running", "done", "failed")
GOLDEN_MEMORY_PATH = WORKSPACE_ROOT / "data" / "golden_memory.json"
FAILURE_MEMORY_PATH = HERMES_WORKSPACE / "failure_memory.json"
BACKUP_DIR = HERMES_WORKSPACE / "demo_backups"


def atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    temp_path.write_text(json.dumps(sanitize_for_storage(payload), ensure_ascii=False, indent=2), encoding="utf-8")
    temp_path.replace(path)


def load_json(path: Path, default: dict[str, Any] | None = None) -> dict[str, Any]:
    if not path.is_file():
        return dict(default or {})
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError(f"JSON must be an object: {path}")
    return payload


def load_fixture() -> dict[str, Any]:
    return load_json(FIXTURE_PATH)


def backup_once(path: Path, name: str) -> Path:
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    backup_path = BACKUP_DIR / name
    if path.is_file() and not backup_path.is_file():
        shutil.copy2(path, backup_path)
    return backup_path


def demo_ids(fixture: dict[str, Any]) -> dict[str, Any]:
    ids = fixture.get("demo_ids")
    if not isinstance(ids, dict):
        raise ValueError("fixture demo_ids is required")
    return ids


def reset_demo_task_namespace(task_id: str) -> None:
    for location in TASK_LOCATIONS:
        task_path = HERMES_WORKSPACE / location / f"{task_id}.json"
        if task_path.is_file():
            task_path.unlink()
    output_dir = HERMES_WORKSPACE / "outputs" / task_id
    if output_dir.is_dir():
        shutil.rmtree(output_dir)


def write_demo_task(fixture: dict[str, Any]) -> list[Path]:
    ids = demo_ids(fixture)
    task_id = str(ids["task_id"])
    reset_demo_task_namespace(task_id)

    task = dict(fixture["task"])
    output_dir = HERMES_WORKSPACE / "outputs" / task_id
    task["output_dir"] = str(output_dir)

    plan = dict(fixture["plan"])
    preview = dict(fixture["apply_preview"])
    human_review = dict(fixture["human_review"])
    failure_review = dict(fixture["failure_review"])
    selected_candidate = dict(fixture["selected_candidate"])

    context = {
        "task_id": task_id,
        "trace_id": ids["trace_id"],
        "source": "demo_console",
        "task_type": task["task_type"],
        "status": "waiting_review",
        "raw_input": task["user_prompt"],
        "created_at": task["created_at"],
        "updated_at": task["updated_at"],
        "current_step": "wait_for_human_review",
        "previous_steps": [
            {
                "step_id": step["step_id"],
                "step_name": step["step_name"],
                "status": "done" if step["status"] == "done" else step["status"],
                "input_summary": step["input_summary"],
                "output_summary": step["output_summary"],
                "approval_status": step.get("approval_status", "not_required"),
            }
            for step in plan.get("steps", [])
        ],
        "execution_plan": plan,
        "execution_result": {
            "status": "preview_only",
            "execution_performed": False,
            "message": "Demo fixture only. No execution was performed.",
        },
        "adapter_results": [
            {
                "adapter": "demo_image_adapter",
                "mode": "dry_run",
                "provider_call_performed": False,
                "status": "preview_only",
            }
        ],
        "health_checks": [
            {
                "adapter": "demo_image_adapter",
                "provider": "none",
                "status": "healthy",
                "warnings": ["demo fixture only"],
                "errors": [],
            }
        ],
        "control_events": [
            {
                "event_type": "apply_preview_gate",
                "reason": "execution_allowed=false",
                "execution_performed": False,
                "created_at": task["updated_at"],
            }
        ],
        "error_events": [
            {
                "error_id": "demo_error_001",
                "step_id": "apply_preview",
                "error_type": "execution_boundary",
                "severity": "medium",
                "message": failure_review["error_message"],
                "retryable": False,
                "suggested_action": "human_review",
                "created_at": failure_review["created_at"],
            }
        ],
        "retry_attempts": [],
        "failure_reviews": [failure_review],
        "human_decision_log": [human_review],
        "replan_candidates": [selected_candidate],
        "candidate_apply_previews": [preview],
        "error_reason": failure_review["error_message"],
        "related_files": ["data/demo/hermes_v2_1_demo_fixture.json"],
        "output_files": [
            "execution_plan.json",
            "candidate_apply_previews/demo_preview_001/apply_preview.json",
        ],
        "metadata": {
            "context_dir": str(output_dir),
            "task_dir": str(output_dir),
            "demo_fixture": True,
            "phase": "demo_prep_2",
            "execution_performed": False,
        },
    }

    standard_task_request = {
        "task_id": task_id,
        "source": "demo_console",
        "task_type": task["task_type"],
        "raw_input": task["user_prompt"],
        "dry_run": True,
        "real_run": False,
        "metadata": {
            "demo_fixture": True,
            "context_dir": str(output_dir),
        },
        "created_at": task["created_at"],
    }

    written: list[Path] = []
    task_path = HERMES_WORKSPACE / "inbox" / f"{task_id}.json"
    atomic_write_json(task_path, task)
    written.append(task_path)
    atomic_write_json(output_dir / "task.json", task)
    written.append(output_dir / "task.json")
    atomic_write_json(output_dir / "context.json", context)
    written.append(output_dir / "context.json")
    atomic_write_json(output_dir / "execution_plan.json", plan)
    written.append(output_dir / "execution_plan.json")
    atomic_write_json(output_dir / "standard_task_request.json", standard_task_request)
    written.append(output_dir / "standard_task_request.json")
    atomic_write_json(output_dir / "result.json", context["execution_result"])
    written.append(output_dir / "result.json")
    preview_path = output_dir / "candidate_apply_previews" / preview["preview_id"] / "apply_preview.json"
    atomic_write_json(preview_path, preview)
    written.append(preview_path)
    log_path = output_dir / "logs.txt"
    log_path.write_text(
        "\n".join(
            [
                "Hermes V2.1 demo fixture.",
                "Dry-run only.",
                "No provider call.",
                "No task execution.",
                "Apply Preview execution_allowed=false.",
            ]
        ),
        encoding="utf-8",
    )
    written.append(log_path)
    return written


def upsert_golden_memory(fixture: dict[str, Any]) -> list[str]:
    backup_once(GOLDEN_MEMORY_PATH, "golden_memory.before_demo.json")
    existing = load_json(GOLDEN_MEMORY_PATH, {"schema_version": "1.0", "entries": []})
    raw_entries = existing.get("entries") if isinstance(existing.get("entries"), list) else []
    demo_entries = [normalize_golden_memory_entry(item) for item in fixture["golden_memory"]]
    demo_ids_set = {item["id"] for item in demo_entries}
    preserved = [
        normalize_golden_memory_entry(item)
        for item in raw_entries
        if isinstance(item, dict) and str(item.get("id") or "") not in demo_ids_set
    ]
    atomic_write_json(
        GOLDEN_MEMORY_PATH,
        {
            "schema_version": "1.0",
            "entries": preserved + demo_entries,
        },
    )
    return sorted(demo_ids_set)


def upsert_failure_memory(fixture: dict[str, Any]) -> str:
    backup_once(FAILURE_MEMORY_PATH, "failure_memory.before_demo.json")
    existing = load_json(
        FAILURE_MEMORY_PATH,
        {"version": "hermes_failure_memory_v1", "phase": "v2.1_phase8", "max_entries": FAILURE_MEMORY_MAX_ENTRIES, "entries": []},
    )
    raw_entries = existing.get("entries") if isinstance(existing.get("entries"), list) else []
    demo_entry = normalize_failure_memory_entry(fixture["failure_memory"])
    preserved = [
        normalize_failure_memory_entry(item)
        for item in raw_entries
        if isinstance(item, dict) and str(item.get("memory_id") or "") != demo_entry["memory_id"]
    ]
    entries = preserved[-(FAILURE_MEMORY_MAX_ENTRIES - 1):] + [demo_entry]
    atomic_write_json(
        FAILURE_MEMORY_PATH,
        {
            "version": "hermes_failure_memory_v1",
            "phase": "v2.1_phase8",
            "max_entries": FAILURE_MEMORY_MAX_ENTRIES,
            "updated_at": demo_entry["updated_at"],
            "entries": entries,
        },
    )
    return str(demo_entry["memory_id"])


def main() -> int:
    fixture = load_fixture()
    written = write_demo_task(fixture)
    golden_ids = upsert_golden_memory(fixture)
    failure_memory_id = upsert_failure_memory(fixture)
    ids = demo_ids(fixture)
    print("[OK] Hermes V2.1 demo fixture seeded")
    print(f"task_id={ids['task_id']}")
    print(f"plan_id={ids['plan_id']}")
    print(f"preview_id={ids['preview_id']}")
    print(f"human_review_id={ids['human_review_id']}")
    print(f"failure_review_id={ids['failure_review_id']}")
    print(f"failure_memory_id={failure_memory_id}")
    print(f"golden_memory_ids={','.join(golden_ids)}")
    print(f"fixture={FIXTURE_PATH.relative_to(WORKSPACE_ROOT)}")
    print(f"golden_memory_store={GOLDEN_MEMORY_PATH.relative_to(WORKSPACE_ROOT)}")
    print(f"failure_memory_store={FAILURE_MEMORY_PATH.relative_to(WORKSPACE_ROOT)}")
    for path in written:
        print(f"wrote={path.relative_to(WORKSPACE_ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
