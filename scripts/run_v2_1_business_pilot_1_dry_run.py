from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
PILOT_ROOT = WORKSPACE_ROOT / "data" / "business_pilot" / "business_pilot_1"
ASSET_DIR = PILOT_ROOT / "assets"
OUTPUT_DIR = PILOT_ROOT / "output"

CREATED_AT = "2026-06-02T18:30:00+08:00"
TASK_ID = "business_pilot_1_task_001"
PLAN_ID = "business_pilot_1_plan_001"
PREVIEW_ID = "business_pilot_1_preview_001"


def relative_path(path: Path) -> str:
    return path.relative_to(WORKSPACE_ROOT).as_posix()


def write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def find_asset(preferred: str, fallback_keywords: tuple[str, ...]) -> Path:
    preferred_path = ASSET_DIR / preferred
    if preferred_path.is_file():
        return preferred_path
    candidates = sorted(
        path for path in ASSET_DIR.iterdir()
        if path.is_file() and path.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}
    )
    for path in candidates:
        name = path.name.lower()
        if any(keyword in name for keyword in fallback_keywords):
            return path
    raise FileNotFoundError(f"reference asset not found: {preferred}")


def reference_paths() -> dict[str, str]:
    scene = find_asset("ref_01_scene_style.jpg", ("ref_01", "scene", "style"))
    product = find_asset("ref_02_product_bag.jpg", ("ref_02", "product", "bag"))
    return {
        "scene_style": relative_path(scene),
        "product_bag": relative_path(product),
    }


def build_task(refs: dict[str, str]) -> dict[str, Any]:
    user_prompt = "帮我准备 1 张高尔夫人物广告图 dry-run：参考图1的高级室内拱门场景与商业摄影风格，人物改为30岁白人男性、黑色短袖、黑色长裤、黑色鞋子；球包主体严格锁定参考图2 ASK ECHO 球包，不真实调用图片模型。"
    return {
        "task_id": TASK_ID,
        "task_type": "image_generation_dry_run",
        "title": "Single-person premium golf ad image dry-run",
        "user_prompt": user_prompt,
        "business_mode": "real_work_dry_run",
        "dry_run": True,
        "real_run": False,
        "output_count": 1,
        "aspect_ratio": "9:16",
        "created_at": CREATED_AT,
        "updated_at": CREATED_AT,
        "status": "preview_ready",
        "source": "business_pilot_1",
        "reference_assets": refs,
        "boundaries": {
            "provider_call_allowed": False,
            "direct_apply_allowed": False,
            "selected_candidate_execution_allowed": False,
            "execution_allowed": False,
        },
    }


def build_execution_plan(refs: dict[str, str]) -> dict[str, Any]:
    steps = [
        (
            "parse_business_request",
            "Parse business request",
            "parse_business_request",
            "done",
            "Single 9:16 premium golf ad image dry-run request.",
            "Task intent, visual subject, product lock, and dry-run boundary captured.",
        ),
        (
            "identify_reference_roles",
            "Identify reference roles",
            "identify_reference_roles",
            "done",
            "Two reference images in business pilot asset folder.",
            "ref_01 assigned to scene/style only; ref_02 assigned to ASK ECHO bag product identity.",
        ),
        (
            "build_prompt",
            "Build prompt",
            "build_prompt",
            "done",
            "Business request and reference roles.",
            "One production-ready prompt created for future image generation use.",
        ),
        (
            "build_reference_mapping",
            "Build reference mapping",
            "build_reference_mapping",
            "done",
            "Reference image role definitions.",
            "Scene/style and product reference responsibilities separated.",
        ),
        (
            "build_apply_preview",
            "Build Apply Preview",
            "build_apply_preview",
            "done",
            "Prompt, mapping, and dry-run boundaries.",
            "Preview-only apply package generated with execution_allowed=false.",
        ),
        (
            "build_risk_notes",
            "Build risk notes",
            "build_risk_notes",
            "done",
            "Visual constraints and product lock requirements.",
            "Risk notes prepared for human review.",
        ),
        (
            "build_naming_rules",
            "Build naming rules",
            "build_naming_rules",
            "done",
            "Business pilot naming requirements.",
            "Stable naming pattern prepared for future approved prompt revisions.",
        ),
        (
            "wait_for_human_review",
            "Wait for Human Review",
            "wait_for_human_review",
            "waiting_review",
            "Dry-run artifacts are ready.",
            "No provider call; waiting for human confirmation before any future real execution phase.",
        ),
    ]
    return {
        "plan_id": PLAN_ID,
        "source_task_id": TASK_ID,
        "task_type": "image_generation_dry_run",
        "business_mode": "real_work_dry_run",
        "dry_run": True,
        "real_run": False,
        "preview_only": True,
        "execution_allowed": False,
        "provider_call_allowed": False,
        "status": "waiting_review",
        "created_at": CREATED_AT,
        "updated_at": CREATED_AT,
        "reference_assets": refs,
        "steps": [
            {
                "step_id": step_id,
                "title": title,
                "action_type": action_type,
                "status": status,
                "input_summary": input_summary,
                "output_summary": output_summary,
                "execution_allowed": False,
            }
            for step_id, title, action_type, status, input_summary, output_summary in steps
        ],
    }


def build_prompt_list(refs: dict[str, str]) -> dict[str, Any]:
    prompt = (
        "Create one high-end minimalist commercial photography image in vertical 9:16 format. "
        f"Use {refs['scene_style']} only for scene, style, composition logic, spatial atmosphere, premium indoor arch background, clean restrained lighting, and single-person product presentation logic. "
        f"Use {refs['product_bag']} only as the locked ASK ECHO golf bag product reference: preserve the exact overall silhouette and proportions, beige + khaki + black detail colorway, pocket segmentation, zippers and black edge lines, ASK ECHO lettering, side graphic, top opening/head frame, shoulder strap structure, base structure, and golf club state. "
        "Replace the person with a 30岁白人男性 / 30-year-old white male wearing a black short-sleeve shirt, black long pants, and black shoes. "
        "He stands alone in a natural restrained pose, presented as a premium golf commercial ad subject. "
        "The final image should feel like real photography, high-end minimal commercial photography, clean and controlled, with no smeared or painterly texture. "
        "Strict negative constraints: do not use or inherit the original grey golf bag from ref_01_scene_style.jpg; do not keep the original grey bag brand information from ref_01_scene_style.jpg; do not change the structure, silhouette, proportions, color palette, pocket layout, zipper positions, black trim, ASK ECHO text, side graphic, shoulder straps, base, top opening, or golf club state of the bag from ref_02_product_bag.jpg; do not convert the bag into another bag type; do not add wheels, extra handles, charms, tags, or attachments; do not make the LOGO, lettering, or side graphic wrong, warped, smeared, or unreadable; do not over-crop the golf bag; do not create abnormal hands, limbs, or body proportions."
    )
    return {
        "source_task_id": TASK_ID,
        "created_at": CREATED_AT,
        "prompts": [
            {
                "id": "prompt_001",
                "name": "single_person_premium_golf_ad",
                "aspect_ratio": "9:16",
                "output_count": 1,
                "prompt": prompt,
            }
        ],
    }


def build_reference_mapping(refs: dict[str, str]) -> dict[str, Any]:
    return {
        "source_task_id": TASK_ID,
        "created_at": CREATED_AT,
        "scene_style_refs": [
            {
                "path": refs["scene_style"],
                "role": "scene_style_composition_reference",
                "use_for": [
                    "scene",
                    "style",
                    "composition logic",
                    "space atmosphere",
                    "indoor arch background",
                    "commercial photography texture",
                    "single-person display logic",
                ],
                "do_not_use_for": [
                    "golf bag subject",
                    "bag color",
                    "bag brand",
                    "bag structure",
                    "bag logo",
                ],
            }
        ],
        "product_refs": [
            {
                "path": refs["product_bag"],
                "role": "locked_ask_echo_golf_bag_product_reference",
                "lock_requirements": [
                    "overall silhouette and proportions",
                    "beige + khaki + black detail colorway",
                    "pocket segmentation",
                    "zippers and black edge lines",
                    "ASK ECHO lettering",
                    "side graphic",
                    "top opening / head frame",
                    "shoulder strap structure",
                    "base structure",
                    "golf club state",
                ],
                "do_not_change": True,
            }
        ],
    }


def build_apply_preview(refs: dict[str, str]) -> dict[str, Any]:
    return {
        "preview_id": PREVIEW_ID,
        "source_task_id": TASK_ID,
        "source_plan_id": PLAN_ID,
        "preview_type": "business_pilot_dry_run_apply_preview",
        "summary": (
            f"Dry-run only: prepare prompt, reference mapping, risk notes, and naming rules for one 9:16 premium golf ad image. "
            f"{refs['scene_style']} is used for scene/style/arch interior/commercial photography logic only. "
            f"{refs['product_bag']} is used as the locked ASK ECHO golf bag subject reference. "
            "The person is a 30-year-old white male wearing a black short-sleeve shirt, black long pants, and black shoes. "
            "No provider call or real image generation is allowed in this preview."
        ),
        "selected_candidate_summary": "One preview-only candidate for a single-person ASK ECHO golf ad image dry-run.",
        "aspect_ratio": "9:16",
        "output_count": 1,
        "human_review_required": True,
        "execution_allowed": False,
        "dry_run": True,
        "preview_only": True,
        "provider_call_allowed": False,
        "status": "preview_created",
        "created_at": CREATED_AT,
        "updated_at": CREATED_AT,
        "waiting_for": "human_confirmation",
    }


def build_risk_notes() -> dict[str, Any]:
    return {
        "source_task_id": TASK_ID,
        "created_at": CREATED_AT,
        "risk_notes": [
            {
                "id": "risk_001",
                "risk": "ref_01_scene_style.jpg original grey golf bag may contaminate the product subject.",
                "mitigation": "Explicitly exclude the grey bag and its brand information; use ref_01 only for scene and style.",
            },
            {
                "id": "risk_002",
                "risk": "ref_02_product_bag.jpg bag may be changed into another bag type.",
                "mitigation": "Lock the product silhouette, proportions, pocket layout, straps, base, top frame, and club state.",
            },
            {
                "id": "risk_003",
                "risk": "ASK ECHO lettering and side graphic may be wrong or distorted.",
                "mitigation": "Call out lettering and side graphic preservation in the prompt and human review checklist.",
            },
            {
                "id": "risk_004",
                "risk": "Shoulder strap and base structure may be over-simplified.",
                "mitigation": "Include strap and base as locked product attributes.",
            },
            {
                "id": "risk_005",
                "risk": "The black outfit must blend naturally with the bright premium interior.",
                "mitigation": "Ask for restrained lighting, realistic shadows, and clean commercial photography.",
            },
            {
                "id": "risk_006",
                "risk": "9:16 framing can over-crop the golf bag.",
                "mitigation": "Require full product readability and avoid excessive crop on the bag.",
            },
            {
                "id": "risk_007",
                "risk": "The image can degrade into a generic studio shot.",
                "mitigation": "Keep the premium indoor arch space and high-end commercial atmosphere from ref_01.",
            },
        ],
    }


def build_naming_rules() -> dict[str, Any]:
    return {
        "source_task_id": TASK_ID,
        "created_at": CREATED_AT,
        "project_name": "ask_echo_business_pilot_1",
        "asset_group": "single_person_premium_ad",
        "output_name_pattern": "ask_echo_single_person_ad_v001_9x16",
        "versioning_hint": "use incremental version suffix for approved prompt revisions",
        "examples": [
            "ask_echo_single_person_ad_v001_9x16",
            "ask_echo_single_person_ad_v002_9x16",
        ],
    }


def run() -> list[Path]:
    refs = reference_paths()
    artifacts = {
        "task.json": build_task(refs),
        "execution_plan.json": build_execution_plan(refs),
        "prompt_list.json": build_prompt_list(refs),
        "reference_mapping.json": build_reference_mapping(refs),
        "apply_preview.json": build_apply_preview(refs),
        "risk_notes.json": build_risk_notes(),
        "naming_rules.json": build_naming_rules(),
    }
    written: list[Path] = []
    for filename, payload in artifacts.items():
        path = OUTPUT_DIR / filename
        write_json(path, payload)
        written.append(path)
    return written


def main() -> int:
    written = run()
    print("[OK] Business Pilot 1 dry-run artifacts generated")
    for path in written:
        print(f"wrote={relative_path(path)}")
    print("provider_call=false")
    print("real_image_generation=false")
    print("execution_allowed=false")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
