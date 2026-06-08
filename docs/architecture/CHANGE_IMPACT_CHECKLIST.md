# Change Impact Checklist

This checklist MUST be filled after every Codex task. It MUST match the impact range declared in `CODEX_TASK_CONTRACT.md`.

If the actual change does not match the declared impact, the change MUST be treated as a contract violation and MUST be reviewed again.

Each item below MUST include a short explanation. Do not only check a box.

Example format:

- apply preview: Checked. Display wording changed only; generation logic not modified.
- provider adapter: Not touched.
- task schema: Not touched.
- frontend API contract: Checked. No field removed or renamed.

## Checklist

- task schema:
- workflow engine:
- provider registry:
- provider adapter:
- dry-run path:
- real-run path:
- apply preview:
- manual gate:
- result artifacts:
- adapter_result:
- execution_plan:
- frontend API contract:
- frontend state / UI flow:
- Feishu notification:
- file output structure:
- logs / error reporting:
- data compatibility / migration:
- existing sample tasks:
- tests / smoke checks:

## Rules

- Codex MUST write a short explanation for every checklist item.
- Codex MUST NOT use `all good`, `no issues`, or equivalent blanket statements instead of item-by-item explanations.
- If any actual impact item exceeds the scope declared in `CODEX_TASK_CONTRACT.md`, Codex MUST stop and report the mismatch.
- If task schema, result structure, or artifact paths changed, Codex MUST explain whether old data remains compatible and whether migration is required.
- If provider, workflow, real-run, Apply Preview, Manual Gate, Feishu notification, or frontend API behavior changed, Codex MUST explicitly describe the before/after behavior.
- If a checklist item cannot be verified, Codex MUST state the reason and the remaining risk.
