# Phase 20F Demo Runbook

## 1. Demo Positioning

This runbook supports a portfolio or interview demo of the current Hermes workplace-usability version.

Default demo mode is mock/preflight-only. It must not call a provider, enter real-run, generate a new image, send a Feishu callback, trigger a real webhook, or modify frontend behavior.

## 2. Demo Preparation

Before recording or presenting:

- Use a clean terminal layout.
- Confirm no API key, token, secret, raw header, or `.env.local` value is visible.
- Use only fictional new-energy vehicle creative text.
- Do not use real customer assets, real car brands, real logos, or real project files.
- Crop or redact local absolute paths.
- Keep the story focused on business value and execution governance.

Recommended fictional sample:

```text
帮我生成一张新能源车高级广告图，16:9，科技感，先让我确认。
```

For portfolio image evidence, use only fictional generated output.

## 3. Safe Default Demo Path

Run only local mock, fixture, and preflight checks:

```text
python scripts\check_phase_20e3a_feishu_inbound_webhook_smoke.py --self-test
node scripts\check_phase_20e_3b_feishu_inbound_task_draft_builder.js
node scripts\check_phase_20e_3c_feishu_task_draft_to_apply_preview_bridge.js
node scripts\check_phase_20e_3d_apply_preview_manual_gate_confirm_bridge.js
node scripts\check_phase_20e_3e_controlled_real_run_preflight.js
```

Expected demo message:

- Feishu inbound smoke is local.
- Task draft is local.
- Apply Preview is local.
- Manual Gate confirm creates safe handoff.
- Preflight passes but still does not call the provider.
- Next action requires explicit user confirmation before single image smoke.

## 4. Optional Single Image Smoke

Single image smoke is optional and should not be part of the default live demo.

It can only be run when all conditions are true:

- The user explicitly confirms the smoke.
- Output count is limited to one.
- The prompt is fictional and desensitized.
- No real customer asset is used.
- No batch generation is enabled.
- No retry loop is enabled.
- No Feishu callback is sent.
- Frontend is not modified.

Safe summary to show after completion:

```text
provider_called: true
real_run_called: true
image_generated: true
output_count: 1
retry_attempted: false
feishu_callback_sent: false
frontend_modified: false
result: PASS
```

Do not run this step during Phase 20F documentation review.

## 5. Operations That Need Explicit Confirmation

Require an explicit human confirmation before:

- Any real-run.
- Any provider call.
- Any new image generation.
- Any callback sender test.
- Any command that can write runtime real-run results.
- Any demo that uses a previously generated image as public evidence.

Manual Gate approval inside the data model is not enough. It is a handoff readiness signal, not permission to execute.

## 6. Operations Forbidden In This Demo

Do not:

- Trigger a real Feishu webhook.
- Send a Feishu callback.
- Re-run single image smoke unless explicitly requested.
- Generate more than one image.
- Run batch generation.
- Use a golf bag sample unless the user explicitly asks for it.
- Use real work project material.
- Show `.env.local`.
- Show API keys, tokens, provider secrets, or full headers.
- Modify frontend files.
- Present future-ready items as implemented.

## 7. Demo Storyline

Recommended five-minute structure:

1. Problem: AIGC visual production needs governance, not just prompt execution.
2. Entry: Feishu-style inbound message enters Hermes as a safe local task.
3. Structuring: Hermes creates a task draft with scenario fields and original message traceability.
4. Preview: Task draft becomes Apply Preview and requires Manual Gate.
5. Safety: Manual Gate approval creates safe handoff, but still does not auto-run.
6. Preflight: Preflight checks readiness and confirms no provider call happened.
7. Evidence: Mention one prior explicit-confirmation single-image smoke with one generated output.
8. Roadmap: Controlled Feishu Callback Smoke is the next missing live loop proof.

## 8. Stop And Rollback Guidance

If a command appears to call a provider, generate an image, or send a callback unexpectedly:

1. Stop the command.
2. Do not retry automatically.
3. Record only a safe error summary.
4. Do not expose raw provider payloads or secrets.
5. Do not add generated runtime artifacts to git.
6. Return to mock/preflight-only evidence.

If a screenshot contains sensitive information:

1. Do not use it in portfolio.
2. Redact or recapture.
3. Confirm the final image or screenshot contains no real business material.

## 9. Callback Boundary

Phase 20E did not send a real Feishu callback.

The following capability is not yet claimed:

```text
mobile Feishu task input -> Hermes generation -> mobile Feishu final result callback
```

The recommended next stage is:

```text
Phase 20E-3F Controlled Feishu Callback Smoke
```

That stage should verify callback sending in a controlled, explicit, safe manner and should not be mixed into Phase 20F documentation work.

## 10. Runbook Review

This runbook is safe for portfolio use because it:

- Does not instruct default real-run.
- Does not instruct Feishu callback sending.
- Separates implemented capabilities from future-ready work.
- Uses fictional demo content.
- Requires explicit confirmation for provider calls and image generation.
- Keeps sensitive fields out of screenshots and public evidence.

