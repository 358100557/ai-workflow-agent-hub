# Hermes Architecture Invariants

This document is the main engineering constitution for Hermes. It defines long-lived principles and boundaries for future changes. It MUST describe architecture-level rules, not short-term function names, class names, or implementation paths.

Any future change to these rules MUST be proposed as a documentation change first and MUST receive explicit human approval before the amended rule is applied to code.

## 1. Architectural Invariants

- The workflow main process MUST NOT hard-code concrete models, platforms, or third-party APIs.
- All model services MUST be integrated through a provider adapter plus registry.
- Workflow code MUST consume standardized request and result shapes only.
- Workflow code MUST NOT depend directly on concrete provider implementations.
- Provider-specific behavior, credentials, request mapping, response parsing, retries, or API details SHOULD stay inside provider adapters or registry-managed provider configuration.
- The dry-run and real-run execution modes MUST both be preserved.
- The frontend UI MUST NOT bypass the backend task protocol or workflow protocol.
- User-facing execution, preview, task updates, and artifact access SHOULD flow through explicit backend protocols.
- `result`, `adapter_result`, `execution_plan`, `apply_preview`, and equivalent artifacts MUST be traceable.
- Traceable artifacts MUST retain enough context to connect a task, candidate, status transition, output path, and execution result when applicable.
- Failures MUST preserve reviewable information, including the error, relevant input, relevant output paths, or other execution context.
- State transitions MUST be explicitly recorded.
- Task state MUST NOT be changed implicitly through unrelated side effects.
- Changes between `pending`, `running`, `done`, `failed`, `canceled`, and equivalent states MUST be performed through explicit task status updates or an explicit state machine.

## 2. Safety & Execution Constraints

- Real-run MUST be triggered only through an explicit switch or explicit human confirmation.
- A selected candidate MUST generate an Apply Preview before any real execution is allowed.
- A selected candidate MUST NOT be executed directly without Apply Preview.
- Apply Preview MUST NOT call an LLM.
- Apply Preview MUST NOT call a provider.
- Apply Preview MUST NOT trigger real-run.
- Apply Preview MUST NOT call PlanExecutor or any equivalent real execution mechanism.
- Apply Preview MUST NOT call any real external API.
- Apply Preview MUST only generate structured `apply_preview.json`.
- `apply_preview.json` SHOULD describe planned actions and compatibility information without performing them.
- Logging, notification sending, file writing, external API calls, and equivalent operations are side effects and MUST be explicitly declared when introduced or changed.
- Side effects MUST NOT be hidden behind UI polish, schema cleanup, adapter expansion, or unrelated refactors.
- Small changes MUST NOT opportunistically refactor unrelated modules.
- UI optimization, real business integration, provider expansion, and portfolio packaging MUST preserve the workflow, provider, artifact, and safety boundaries defined in this document.
- If an implementation request conflicts with these guardrails, Codex MUST stop and report the conflict instead of silently bypassing the rule.
- If an architectural rule needs to change, Codex MUST propose an amendment to the relevant `docs/architecture/` file first and MUST wait for explicit human approval before applying the amended rule to code.
