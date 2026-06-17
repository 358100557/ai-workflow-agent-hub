# Hermes AIGC Workflow Agent

Hermes is a sanitized portfolio/demo version of an AIGC workflow agent prototype.

It demonstrates how a natural-language creative request can be converted into a controlled workflow with reviewable task artifacts, manual approval, provider abstraction, and safe mock execution.

## What It Does

Hermes turns natural-language creative tasks into a controlled workflow:

```text
Feishu-style message
Task Draft
Apply Preview
Manual Gate
Provider Adapter
Artifact Tracking
Result Callback
```

The public version keeps the protocol, architecture notes, examples, and mock/demo scripts. It does not include private credentials, generated outputs, or real user data.

## Key Features

- Feishu-style task entry
- Task draft and apply preview
- Human-in-the-loop Manual Gate
- Provider Adapter abstraction
- Artifact persistence and result reference
- Text callback and inline image callback design
- Duplicate callback protection
- Safe mock/demo mode

## Quick Review Path

For HR, interviewers, and portfolio reviewers, use this order:

1. Project Overview: read this README to understand the problem Hermes solves.
2. Core Workflow: review how natural-language tasks become Task Protocol artifacts.
3. Manual Gate: check how Apply Preview keeps human confirmation before execution.
4. Provider Adapter: review how model/provider calls are separated from workflow code.
5. Result Delivery: see how result summaries and callbacks stay traceable and sanitized.
6. Examples: inspect `examples/`, `fixtures/`, and `hermes_console/data/` for safe mock payloads.
7. Audit Report: read `docs/github_safe_audit_report.md` for the public safety scan result.

Deeper portfolio reading:

- `docs/HERMES_PORTFOLIO_EVIDENCE_PACK.md`
- `docs/README_PORTFOLIO.md`
- `docs/HERMES_PORTFOLIO_CASE_STUDY.md`

## Safety Notice

This public repository is sanitized.

It does not include:

- real Feishu webhooks
- provider API keys
- user data
- generated output images
- runtime logs
- local machine paths

The default configuration is mock mode. Real provider execution and real Feishu callbacks are intentionally not enabled in this repository.

## Run Locally

Use mock mode by default.

1. Copy `.env.example` to `.env.local`.
2. Keep `PROVIDER_MODE=mock`.
3. Keep `HERMES_SAFE_MODE=true`.
4. Keep `HERMES_REAL_RUN_ENABLED=false`.
5. Run the mock demo or smoke checks that match the area you are reviewing.

Example checks:

```powershell
python scripts/check_v0_6_task_protocol.py
node scripts/verify_provider_capabilities.js
node tests/test_phase_21d1_result_link_callback_lite_v0.js
```

## Minimal Demo

The public repository is intended for dry-run, mock-mode, and sanitized-example review.
It does not include real provider keys, Feishu webhook tokens, Feishu app credentials, or
private runtime artifacts.

Use `.env.example` as the configuration template, then keep:

```text
PROVIDER_MODE=mock
HERMES_SAFE_MODE=true
HERMES_REAL_RUN_ENABLED=false
```

Recommended minimal checks:

```powershell
python scripts/check_v0_6_task_protocol.py
node scripts/verify_provider_capabilities.js
```

The JavaScript smoke checks in this public demo use Node built-ins and local files; no
`package.json` or npm install step is required for the listed checks.

Real provider execution and real Feishu callbacks require private configuration outside
this repository and are intentionally not promised by the public demo.

## Project Structure

- `hermes/` - core task, workflow, provider adapter, and safety modules
- `hermes_console/` - static console demo and read-only data adapter
- `scripts/` - mock checks, validators, and demo bridge scripts
- `tests/` - mock and safety regression tests
- `docs/` - architecture notes, phase notes, and portfolio evidence
- `examples/` - safe sample tasks, results, and protocol payloads
- `schemas/` - JSON schemas for scenario and protocol expansion

## Current Status

This is an MVP/Lite prototype for portfolio demonstration. It is not a full production system.

## Future Work

- Feishu interactive approval
- Good Case / Template Memory
- Execution Error Taxonomy
- Public asset hosting
- Batch and video workflow expansion
