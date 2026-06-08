# Hermes Agent Instructions

This file is the AI coding entry point for Hermes. It is an index and top-level rule set only; detailed rules live in the architecture documents below.

Before modifying this project, read:

- `docs/architecture/ARCHITECTURE_INVARIANTS.md`
- `docs/architecture/CODEX_TASK_CONTRACT.md`
- `docs/architecture/CHANGE_IMPACT_CHECKLIST.md`
- `docs/architecture/REGRESSION_TEST_RULES.md`

All code changes must obey these documents.

To amend any architectural rule, propose changes to `docs/architecture/` files first, and obtain explicit human approval before applying the amended rule to code.

If a requested change conflicts with the architecture guardrails, stop and report the conflict instead of silently bypassing the rule.
