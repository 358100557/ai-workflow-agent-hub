# Phase 14 Reference Asset Semantics

## Design Goal

Phase 14-3B defines stable semantics for multi-reference image inputs in batch image tasks.

Real business requests often include multiple references with different roles: style, product structure, scene, layout, material, lighting, pose, or delivery requirements. This phase adds a stable `ReferenceAsset` schema and BatchItem extension fields so those meanings can be represented before any real provider adapter is called.

## Core Principle

Use fixed schema plus free semantics:

- An LLM or parser can understand flexible natural language requirements.
- The schema provides stable fields for downstream validation and adapter mapping.
- Preflight checks safety and structural validity.
- A future adapter can translate reference semantics into provider prompts and parameters.

The schema should not try to enumerate every real business template.

## ReferenceAsset Schema

Each reference asset can include:

- `asset_id`
- `type`: `image`, `video`, `file`, or `unknown`
- `standard_role`
- `custom_role`
- `description`
- `placement`
- `priority`
- `required`
- `preserve`
- `allow_change`
- `constraints`

`ReferenceAsset` describes how a reference should influence generation. It does not store raw files, credentials, request bodies, or provider-specific payloads.

## standard_role Categories

Supported standard role categories are:

- `style_reference`
- `composition_reference`
- `subject_reference`
- `product_reference`
- `scene_reference`
- `layout_reference`
- `material_reference`
- `pose_reference`
- `lighting_reference`
- `color_reference`
- `text_reference`
- `frame_reference`
- `other_reference`

`standard_role` is a high-level category only. It should not attempt to cover every business detail.

## custom_role

`custom_role` captures specific business meaning that does not need a hard-coded enum. Examples:

- bag zipper direction reference
- sole texture reference
- package corner material reference
- left-side product reference
- right-side product reference
- technical wireframe material reference

Unknown `custom_role` values should not be rejected by default. They are accepted with a warning unless they trigger a safety risk.

## reference_intent

BatchItem can include `reference_intent`, a natural language summary of how references should be used.

Example:

`ref_001 guides the overall style, ref_002 guides product structure, and ref_003 guides zipper detail.`

## layout_constraints

BatchItem can include layout constraints:

- `composition`
- `main_subject`
- `left_subject`
- `right_subject`
- `background_source`
- `foreground_subject`
- `anchor_position`
- `crop_policy`
- `negative_space`

These fields help express spatial relations such as left/right products, scene integration, and subject anchoring.

## reference_policy

BatchItem can include reference policy fields:

- `preserve_product_structure`
- `preserve_logo_position`
- `preserve_color`
- `preserve_material`
- `allow_background_change`
- `allow_lighting_change`
- `allow_color_change`
- `allow_subject_reposition`

These policies are semantic constraints. Phase 14-3B validates structure only; it does not execute provider-specific enforcement.

## Game And UI Asset Delivery

BatchItem can reserve fields for future asset packaging and post-processing:

- `postprocess_policy`
- `asset_metadata`
- `naming_policy`
- `archive_policy`
- `delivery_format`

These fields are for future Asset Packaging and post-processing phases. Phase 14-3B does not run post-processing.

## Crop Rule

Cropping is not simply reducing whitespace. It should be based on the element's own outer contour and width-height proportion.

Requirements:

- Keep the main subject complete.
- Do not cut off any important part of the subject.
- Do not compress, stretch, or change element proportion.
- Crop extra transparent area according to the element outer contour.
- Keep necessary safe padding.
- Padding should not be too large, otherwise the asset appears too small in a project.
- Padding should not be too small, otherwise the element touches the edge or gets cut off.
- UI and game assets should support `tight_crop`, `balanced_padding`, and `uniform_padding`.

For UI and game assets, `crop_rule=fit_to_element_bounds_with_safe_padding` means the crop should fit the element bounds with enough padding to protect the full element.

## Current Reference Count Threshold

`initial_max_reference_assets_per_item=4` is a temporary Phase 14-3B schema, preflight, and mock safety threshold.

It is not a permanent Hermes reference image limit. Long-term reference count should be decided by user need, provider capability, preflight, cost guard, and stability guard.

Future phases can adjust this threshold based on provider capability and business scenario.

## Relation To Phase 14-4A

Phase 14-3B only defines semantic expression and validation. Phase 14-4A controlled batch image real-run can decide how to pass reference semantics into an adapter or prompt.

## Relation To Phase 17 StoryboardAgent

`reference_assets`, `layout_constraints`, `preserve`, and `allow_change` can later be reused for `shot_id`, storyboard keyframes, first-frame or last-frame semantics, and partial rerun.

## Safety Boundary

This phase does not trigger generation, does not call a provider, does not read `.env.local`, does not store raw result, and does not expose credentials or provider-specific internals.
