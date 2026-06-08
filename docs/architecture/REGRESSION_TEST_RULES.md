# Regression Test Rules

This document defines lightweight minimum regression validation rules. It does not require this phase to introduce a complex test framework.

Future work MAY gradually convert `[auto]` items into smoke test scripts. This phase MUST NOT refactor existing business code for the sake of these test rules.

## [auto] Automated Validation

- dry-run single task can still complete without calling real external APIs.
- existing sample task can run without crashing.
- provider registry can be loaded.
- `apply_preview.json` can be generated as structured JSON.
- `apply_preview.json` must include `candidate_id`, `actions`, and `dry_run_compatible`.
- `result` / `adapter_result` output paths remain compatible.
- no real-run is triggered unless explicitly requested.

## [manual] Manual Validation

- frontend API contract remains compatible.
- Apply Preview UI still represents execution preview, not fake generated image preview.
- Manual Gate still exists before real-run.
- Failure review information remains available.
- Feishu notification behavior is not silently changed.
- No unrelated UI or backend modules were modified.

## Breaking Regression Rule

If a regression check fails, and the failed item was not declared as an expected impact in `CODEX_TASK_CONTRACT.md`, the change MUST be treated as a breaking regression and SHOULD be rolled back or fixed before proceeding.

Codex MUST report failed regression checks with the failed item, observed behavior, expected behavior, and whether the failure was declared in the task contract.
