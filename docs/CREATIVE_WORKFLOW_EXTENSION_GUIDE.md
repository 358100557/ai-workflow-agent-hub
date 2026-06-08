# Creative Workflow Extension Guide

## Purpose

Hermes is not a single image generation tool.

Hermes should evolve into a multi-skill AIGC workflow orchestration hub for commercial visual content production. Current Phase 14 batch image work is a stable business path, but future workflow design must avoid hard-coding the system around `image_generation`, `batch_image`, prompt-only tasks, or image-only outputs.

Phase 14-5D records guardrails and future schema direction only. It does not implement video, audio, frame extraction, shot analysis, workflow DAG execution, or new provider calls.

## Core Extension Principles

1. All outputs should eventually be abstracted as Assets, not hard-coded as images only.
2. Skill design should not be limited to `image_generation`; it should support image, video, audio, analysis, export, and other commercial visual workflow capabilities.
3. Provider is a capability execution backend, not a single model API.
4. Task schema should distinguish `prompt`, `constraints`, `references`, and `assets`.
5. Reference should not be only an image list. It should support `role`, `priority`, and `lock_level`.
6. UI should consume `display_result` or equivalent safe display data, not read `raw_result` directly.
7. Batch items must keep context isolated so prompt, reference, color, product, and subject information cannot leak between items.
8. Real execution must continue to require Apply Preview and Manual Gate.
9. Intermediate artifacts should eventually be traceable through `asset_id`.
10. Failure review should be traceable back to task, batch, item, skill, provider, and asset.

## Future Creative Intent Layer

Hermes needs a Creative Intent Layer before Task Builder in a future phase.

Target structure:

```text
User Request + Uploaded Assets

Creative Brief Parser

Reference Binding

Constraint Builder

Task Intent Router

Conflict Scan

Semantic Apply Preview

Task Builder

Execution Planner

Skill Executor

Provider Adapter

Result Normalizer

Console / Feishu / Failure Review
```

This pipeline is a future architecture direction. Phase 14-5D only records guardrails. It does not implement the full Creative Intent Layer.

## Creative Intent Layer Modules

### Creative Brief Parser

Parses visual production requirements, including target, aspect ratio, subject count, layout, style, variation points, and locked elements.

### Reference Binding

Identifies each reference asset role, such as product reference, human pose reference, composition or layout reference, scene reference, style reference, overlay or graphic element reference, and motion reference.

### Constraint Builder

Splits requirements into immutable elements, editable elements, negative constraints, and quality check items.

### Task Intent Router

Classifies task intent, such as single product lock, multi-product independent reference, single image multi-subject layout, instructional comparison graphic, video shot analysis, frame extraction, or frame-based image editing.

### Conflict Scan

Checks before real execution whether people count, product count, color, layout, overlay elements, locked elements, and final prompt semantics conflict.

### Semantic Apply Preview

Shows task type, reference roles, subject count, product count, layout, locked elements, editable elements, negative constraints, and risk warnings before execution.

## Future `task_intent` Types

These are recommended future task intent names. Phase 14-5D does not implement them.

- `single_product_lock`
- `single_subject_reference`
- `multi_product_independent_reference`
- `single_image_multi_subject_layout`
- `instructional_comparison_graphic`
- `video_shot_analysis`
- `frame_extraction`
- `frame_based_image_edit`
- `storyboard_generation`
- `video_generation`
- `audio_background_music`
- `subtitle_generation`
- `final_export`

### `single_image_multi_subject_layout`

A single reference image can contain multiple subjects. Hermes must not infer `subject_count = 1` only because the user uploaded one image.

### `instructional_comparison_graphic`

Instructional comparison graphics may include red X icons, green check icons, arrows, marker lines, side-by-side panels, labels, and other overlay elements. These are semantic elements, not visual clutter. Future workflows should preserve, rebuild, or explicitly transform them.

### `multi_product_independent_reference`

Multiple product reference images may represent multiple independent products. They must not be merged into one hybrid product unless the user explicitly asks for fusion.

## Future Reference Roles

Recommended future reference roles:

- `product_identity`
- `pose_reference`
- `layout_reference`
- `scene_reference`
- `style_reference`
- `overlay_reference`
- `motion_reference`

`references: [image1, image2]` is not enough for future commercial work. References should carry semantic binding fields such as `role`, `priority`, `lock_level`, `target_subject`, and `target_product`.

Example:

```json
{
  "reference_bindings": [
    {
      "ref_id": "ref_01",
      "role": ["layout_reference", "pose_reference", "overlay_reference"],
      "priority": "high",
      "lock_level": "high"
    },
    {
      "ref_id": "ref_02",
      "role": ["product_identity"],
      "priority": "critical",
      "lock_level": "strict"
    }
  ]
}
```

## Future Constraints Example

```json
{
  "constraints": {
    "locked_elements": [
      "product_structure",
      "logo_position",
      "character_pose",
      "side_by_side_layout",
      "red_x_icon",
      "green_check_icon",
      "vertical_marker_lines"
    ],
    "editable_elements": [
      "background",
      "lighting",
      "environment",
      "mood",
      "clothing"
    ],
    "negative_constraints": [
      "do_not_change_product_color",
      "do_not_change_logo",
      "do_not_collapse_into_one_person",
      "do_not_merge_independent_products",
      "do_not_remove_overlay_elements"
    ],
    "quality_checks": [
      "subject_count_must_match",
      "product_identity_must_match_reference",
      "comparison_layout_must_remain",
      "overlay_markers_must_exist"
    ]
  }
}
```

## Output Asset Direction

Existing fields such as `outputs.images`, `safe_outputs.images`, and `video_path` must remain compatible. They are current runtime and sample artifact surfaces.

Future result structures should also support `outputs.assets[]` or `safe_outputs.assets[]` without forcing migration of existing image fields.

Recommended future shape:

```json
{
  "outputs": {
    "images": [],
    "video_path": null,
    "assets": [
      {
        "asset_id": "asset_001",
        "asset_type": "image",
        "path": "outputs/example.png",
        "display_safe": true,
        "created_by_skill": "image_generation",
        "source_task_id": "task_001",
        "metadata": {}
      }
    ]
  }
}
```

Recommended future `asset_type` values:

- `image`
- `video`
- `audio`
- `frame_sequence`
- `analysis_report`
- `prompt_text`
- `json_metadata`
- `subtitle`
- `export_file`
- `project_file`

TODO(creative-workflow): `outputs.images` and `safe_outputs.images` should remain compatible, but future outputs should also support `outputs.assets[]` and `safe_outputs.assets[]`.

## Raw Result And Display Result Boundary

`raw_result` or `execution_result` is internal execution data. It may contain provider original responses, local debug details, internal paths, command output, or other non-display data, and it must stay inside adapter or debugging boundaries.

`display_result`, `safe_adapter_result`, or the Console normalized view model is display-facing data. It must contain only safe fields.

If an artifact is named `adapter_result` and is exposed to UI, Feishu, portfolio docs, or Failure Review display, it must be treated as display-facing and must already be safe-normalized. Any raw adapter output with provider payloads, commands, stdout, stderr, or internal paths must remain internal and must not use a display-facing contract without filtering.

Required boundary:

- UI must not read provider tokens, credentials, raw commands, raw CLI output, raw payloads, or internal paths.
- Console and Feishu should consume only safe normalized display data.
- Every future Skill must pass through a safe display-result filter before UI, Feishu, portfolio docs, or Failure Review display.
- `blocked_raw_fields` may record blocked field names only. It must not record blocked field values.

## Batch Context Isolation

Batch work must preserve item context isolation:

- One item prompt must not mutate the next item prompt.
- One item reference binding must not affect the next item.
- Product, color, aspect ratio, model, provider, layout, and subject constraints must be item-scoped unless explicitly declared as batch-global.
- Failed-item rerun must rebuild context from the target item and approved batch-level constraints only.
- Multi-product tasks must not receive implicit "only one product" constraints.
- Multi-subject tasks must not receive implicit "one person only" constraints.

Recommended future guard:

```text
BatchTask
  global_constraints
  item_defaults
  items[]
    item_context
    reference_bindings
    constraints
    execution_snapshot
```

Each `execution_snapshot` should record the actual prompt, references, constraints, selected skill, provider capability, and safe output asset ids used for that item.

## Future Extension Route

Future Extension:

- Creative Intent Layer
- Creative Brief Parser
- Reference Binding
- Constraint Builder
- Task Intent Router
- Conflict Scan
- Semantic Apply Preview
- Asset Store
- Skill Registry
- Scenario Template Layer
- Workflow DAG
- Video / Audio Skills

These are future extension directions. Phase 14-5D only adds readiness checks and architecture guardrails. It does not implement these modules.
