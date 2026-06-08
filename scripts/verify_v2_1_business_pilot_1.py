from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
OUTPUT_DIR = WORKSPACE_ROOT / "data" / "business_pilot" / "business_pilot_1" / "output"
RUN_SCRIPT = WORKSPACE_ROOT / "scripts" / "run_v2_1_business_pilot_1_dry_run.py"
GOLDEN_MEMORY_PATH = WORKSPACE_ROOT / "data" / "golden_memory.json"
FAILURE_MEMORY_PATH = WORKSPACE_ROOT / "hermes_workspace" / "failure_memory.json"

REQUIRED_FILES = [
    "task.json",
    "execution_plan.json",
    "prompt_list.json",
    "reference_mapping.json",
    "apply_preview.json",
    "risk_notes.json",
    "naming_rules.json",
]


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def load_json(path: Path) -> dict:
    payload = json.loads(path.read_text(encoding="utf-8"))
    require(isinstance(payload, dict), f"JSON should be an object: {path}")
    return payload


def file_text_or_empty(path: Path) -> str:
    return path.read_text(encoding="utf-8") if path.is_file() else ""


def run_command(command: list[str]) -> subprocess.CompletedProcess[str]:
    completed = subprocess.run(command, cwd=str(WORKSPACE_ROOT), capture_output=True, text=True)
    require(completed.returncode == 0, f"{' '.join(command)} failed:\n{completed.stdout}\n{completed.stderr}")
    return completed


def verify_run_script_boundaries() -> None:
    source = RUN_SCRIPT.read_text(encoding="utf-8")
    forbidden = [
        "get_video_provider",
        "get_reviewer_provider",
        "PlanExecutor",
        "ApplyPreviewGenerator",
        "StepExecutor",
        "PlanGenerator",
        "execute_plan",
        "create_plan",
        "create_candidate_apply_preview_for_candidate",
        "update_candidate_apply_preview_status",
        "append_failure_memory",
        "approve_draft",
        "deprecate_memory",
        "Direct Apply",
        "retry",
        "replan",
        "vector",
        "embedding",
    ]
    for token in forbidden:
        require(token not in source, f"run script must not include forbidden execution behavior: {token}")


def verify_run_does_not_modify_memory_stores() -> None:
    golden_before = file_text_or_empty(GOLDEN_MEMORY_PATH)
    failure_before = file_text_or_empty(FAILURE_MEMORY_PATH)
    completed = run_command([sys.executable, "scripts\\run_v2_1_business_pilot_1_dry_run.py"])
    require("provider_call=false" in completed.stdout, "run script should print provider_call=false")
    require("real_image_generation=false" in completed.stdout, "run script should print real_image_generation=false")
    require("execution_allowed=false" in completed.stdout, "run script should print execution_allowed=false")
    require(golden_before == file_text_or_empty(GOLDEN_MEMORY_PATH), "run script must not modify Golden Memory")
    require(failure_before == file_text_or_empty(FAILURE_MEMORY_PATH), "run script must not modify Failure Memory")


def verify_required_files() -> None:
    for name in REQUIRED_FILES:
        require((OUTPUT_DIR / name).is_file(), f"{name} should exist")


def verify_task() -> None:
    task = load_json(OUTPUT_DIR / "task.json")
    require(task.get("dry_run") is True, "task dry_run should be true")
    require(task.get("real_run") is False, "task real_run should be false")
    require(task.get("output_count") == 1, "task output_count should be 1")
    require(task.get("aspect_ratio") == "9:16", "task aspect_ratio should be 9:16")
    boundaries = task.get("boundaries") if isinstance(task.get("boundaries"), dict) else {}
    require(boundaries.get("execution_allowed") is False, "task boundary execution_allowed should be false")
    require(boundaries.get("provider_call_allowed") is False, "task boundary provider_call_allowed should be false")


def verify_execution_plan() -> None:
    plan = load_json(OUTPUT_DIR / "execution_plan.json")
    steps = plan.get("steps") if isinstance(plan.get("steps"), list) else []
    require(plan.get("dry_run") is True, "plan dry_run should be true")
    require(plan.get("real_run") is False, "plan real_run should be false")
    require(plan.get("preview_only") is True, "plan should be preview only")
    require(plan.get("execution_allowed") is False, "plan execution_allowed should be false")
    require(plan.get("provider_call_allowed") is False, "plan provider_call_allowed should be false")
    require(len(steps) == 8, "plan should include eight dry-run steps")
    require(steps[-1].get("step_id") == "wait_for_human_review", "last step should wait for human review")
    for step in steps:
        require(step.get("execution_allowed") is False, f"step execution_allowed should be false: {step.get('step_id')}")


def verify_prompt_list() -> None:
    payload = load_json(OUTPUT_DIR / "prompt_list.json")
    prompts = payload.get("prompts") if isinstance(payload.get("prompts"), list) else []
    require(len(prompts) == 1, "prompt_list should contain one main prompt")
    prompt = prompts[0].get("prompt", "")
    required_tokens = [
        "ref_01_scene_style.jpg",
        "scene",
        "style",
        "arch",
        "ref_02_product_bag.jpg",
        "ASK ECHO",
        "30岁白人男性",
        "black short-sleeve",
        "black long pants",
        "black shoes",
        "9:16",
        "preserve the exact overall silhouette",
        "beige + khaki + black",
        "do not use or inherit the original grey golf bag",
        "do not change the structure",
        "do not add wheels",
        "LOGO",
        "smeared",
    ]
    for token in required_tokens:
        require(token in prompt, f"prompt missing required semantic token: {token}")


def verify_reference_mapping() -> None:
    mapping = load_json(OUTPUT_DIR / "reference_mapping.json")
    scene_refs = mapping.get("scene_style_refs") if isinstance(mapping.get("scene_style_refs"), list) else []
    product_refs = mapping.get("product_refs") if isinstance(mapping.get("product_refs"), list) else []
    require(scene_refs, "scene_style_refs should exist")
    require(product_refs, "product_refs should exist")
    scene = scene_refs[0]
    product = product_refs[0]
    require("ref_01_scene_style.jpg" in scene.get("path", ""), "scene ref should use ref_01")
    require("ref_02_product_bag.jpg" in product.get("path", ""), "product ref should use ref_02")
    require("golf bag subject" in " ".join(scene.get("do_not_use_for", [])), "scene ref should explicitly not define golf bag subject")
    require(product.get("do_not_change") is True, "product ref should be locked")
    require("ASK ECHO lettering" in " ".join(product.get("lock_requirements", [])), "product ref should lock ASK ECHO lettering")


def verify_apply_preview() -> None:
    preview = load_json(OUTPUT_DIR / "apply_preview.json")
    require(preview.get("execution_allowed") is False, "apply preview execution_allowed should be false")
    require(preview.get("human_review_required") is True, "apply preview human_review_required should be true")
    require(preview.get("dry_run") is True, "apply preview should be dry-run")
    require(preview.get("preview_only") is True, "apply preview should be preview-only")
    require(preview.get("provider_call_allowed") is False, "apply preview provider_call_allowed should be false")
    summary = preview.get("summary", "")
    for token in ["ref_01_scene_style.jpg", "ref_02_product_bag.jpg", "30-year-old white male", "9:16", "No provider call"]:
        require(token in summary, f"apply preview summary missing token: {token}")


def verify_risk_notes_and_naming_rules() -> None:
    risks = load_json(OUTPUT_DIR / "risk_notes.json")
    notes = risks.get("risk_notes") if isinstance(risks.get("risk_notes"), list) else []
    require(len(notes) >= 7, "risk_notes should include at least seven risks")
    combined = json.dumps(notes, ensure_ascii=False)
    for token in ["grey golf bag", "ASK ECHO", "Shoulder strap", "9:16", "premium indoor arch"]:
        require(token in combined, f"risk notes missing token: {token}")

    naming = load_json(OUTPUT_DIR / "naming_rules.json")
    require(naming.get("project_name") == "ask_echo_business_pilot_1", "naming project_name should match")
    require(naming.get("asset_group") == "single_person_premium_ad", "naming asset_group should match")
    require(naming.get("output_name_pattern") == "ask_echo_single_person_ad_v001_9x16", "naming output pattern should match")
    require("incremental version suffix" in naming.get("versioning_hint", ""), "naming versioning hint should be present")


def verify_regressions() -> None:
    commands = [
        [sys.executable, "scripts\\verify_v2_1_candidate_apply_preview.py"],
        [sys.executable, "scripts\\verify_v2_1_failure_memory.py"],
        [sys.executable, "scripts\\verify_v2_1_golden_memory.py"],
        [sys.executable, "scripts\\verify_v2_1_golden_memory_console.py"],
        [sys.executable, "scripts\\verify_v2_1_golden_memory_relevant.py"],
    ]
    for command in commands:
        run_command(command)


def main() -> int:
    verify_run_script_boundaries()
    verify_run_does_not_modify_memory_stores()
    verify_required_files()
    verify_task()
    verify_execution_plan()
    verify_prompt_list()
    verify_reference_mapping()
    verify_apply_preview()
    verify_risk_notes_and_naming_rules()
    verify_regressions()
    print("[PASS] Business Pilot 1 required artifacts exist")
    print("[PASS] task, plan, prompt, mapping, apply preview, risk notes, and naming rules satisfy dry-run requirements")
    print("[PASS] run script does not modify Failure Memory or Golden Memory")
    print("[PASS] forbidden execution behavior is absent from the run script")
    print("[PASS] Phase 7-9 regressions remain green")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
