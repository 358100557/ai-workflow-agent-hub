# Phase 20B Scenario-aware Apply Preview Display

## Goal

Phase 20B adds a lightweight user-facing display contract for Apply Preview and Manual Gate.
It translates backend scenario understanding into a short task summary that a user can confirm before execution.

This phase adds no real execution capability.

## Why Backend Taxonomy Is Hidden

Scenario-aware Apply Preview should translate backend scenario understanding into a user-facing task summary. It must not expose scenario_domain, scenario_family, scenario_type, registry, matcher, or raw protocol details in the frontend.

Users should see what Hermes understood and what output is planned.
They should not see backend routing, protocol lookup, matching internals, or raw structured payloads.

## User-facing Display Contract

The frontend display contract is:

```json
{
  "preview_display": {
    "safe_user_summary": "移除参考图中的球包，同时保留球包在地面上的阴影，并保持其他元素不变。",
    "output_summary": "输出：16:9，单张图片",
    "confirmation_hint": "确认后执行。",
    "requires_manual_gate": true
  }
}
```

Only these fields are intended for the Apply Preview / Manual Gate surface:

- `safe_user_summary`
- `output_summary`
- `confirmation_hint`
- `requires_manual_gate`

## Fields Not Shown

The display artifact must not show backend taxonomy fields, matching internals, registry details, raw protocol payloads, suggested internal skills, failure-mode detail, risk debug data, provider internals, credential-like values, runtime settings, local paths, or raw request and response bodies.

## Example Display

```text
我理解你的需求：

移除参考图中的球包，同时保留球包在地面上的阴影，并保持其他元素不变。

输出：16:9，单张图片

确认后执行。
```

## Manual Gate Behavior

Manual Gate behavior is unchanged.
Phase 20B only prepares safe display text before approval.
It does not change waiting, approved, or rejected state handling.

## Lightweight UI Principle

This phase does not add a debug panel, raw payload viewer, new approval flow, or large interface area.
If UI wiring is added later, it should render only the safe display contract.

## Boundaries

This phase does not implement:

- real Provider calls
- real Feishu callback
- image upload
- batch execution
- video execution
- fallback provider
- workflow engine changes
- Console UI refactor
- Apply Preview execution changes
- Manual Gate state changes

## Regression Result

Phase 20B validates:

- safe user summary generation
- output summary generation
- confirmation hint generation
- hidden backend taxonomy
- unknown scenario fallback
- Manual Gate behavior unchanged
- no real execution side effects
- sensitive display scan passed
