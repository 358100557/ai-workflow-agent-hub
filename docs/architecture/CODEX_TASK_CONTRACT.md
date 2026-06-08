# Codex Task Contract

Before each code change, Codex MUST declare the task contract below. The declaration MUST be concrete enough for a human reviewer to compare the planned impact with the actual change.

Codex MUST declare:

- Goal: What this task is intended to accomplish.
- Scope: What files, modules, or behaviors may be changed.
- Non-goals: What this task explicitly will not change.
- Impact Level: The impact level for the task.
- Affected Modules: The modules or surfaces that may be affected.
- Side Effects: Whether the task introduces or changes side effects.
- API Contract: Whether frontend/backend APIs or task schema are affected.
- Provider / Adapter / Registry: Whether provider-related modules are affected.
- Execution Path: Whether dry-run, real-run, Apply Preview, or Manual Gate are affected.
- Validation Plan: How the change will be validated.
- Acceptance Criteria: What must be true for the task to be accepted.

## Impact Levels

- L0: Copy, style, comments, or documentation only; no data flow impact.
- L1: UI interaction changes only; backend protocol and execution chain are unchanged.
- L2: Changes involving task schema, workflow, API contract, or artifact structure.
- L3: Changes involving provider, adapter, registry, real-run, safety boundaries, external APIs, or side-effect execution.

## Rules

- Codex MUST NOT modify code before declaring the impact level.
- If Codex has not declared all required contract fields before modifying code, the human reviewer SHOULD reject the merge or require Codex to restate the contract.
- If a change affects the frontend/backend API contract, Codex MUST state whether the old interface remains compatible and whether the frontend must be upgraded at the same time.
- If a change is L2 or L3, Codex MUST apply `CHANGE_IMPACT_CHECKLIST.md` and `REGRESSION_TEST_RULES.md` more strictly.
- If the actual change exceeds the declared scope or impact level, Codex MUST stop and report the mismatch.
- Codex MUST NOT silently expand a task from L0 or L1 into L2 or L3.
- Codex MUST NOT treat UI polish, provider expansion, or real business integration as low impact when task schema, execution paths, artifacts, side effects, or external APIs are affected.
