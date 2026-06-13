# Hermes Portfolio Evidence Pack

## 1. Purpose

This evidence pack organizes the current Hermes workplace-usability demo into portfolio, resume, and interview-ready proof.

It is a documentation layer only. It does not add product features, run providers, generate images, send Feishu callbacks, or modify frontend behavior.

## 2. Evidence Structure

Use four evidence layers:

1. Git evidence: sealed commits and scoped file changes.
2. Terminal evidence: mock smoke scripts, tests, and controlled preflight output.
3. Visual evidence: screenshots or short recordings of safe local flows.
4. Narrative evidence: concise explanation of business value, safety boundaries, and future roadmap.

## 3. Git Commit Evidence

Capture a terminal screenshot of:

```text
git log --oneline -5
```

Expected Phase 20E chain:

```text
c99a02b Phase 20E-3E seal controlled real-run preflight smoke
17e2ca3 Phase 20E-3D seal apply preview manual gate confirm bridge
0eab27a Phase 20E-3C seal Feishu task draft apply preview bridge
5bb4add Phase 20E-3B add Feishu inbound task draft builder
17b3ead Phase 20E-3A seal Feishu inbound webhook smoke
```

Do not show unrelated untracked files in a public portfolio screenshot unless they are cropped or explained.

## 4. Smoke And Test Evidence

Safe local commands for evidence capture:

```text
python scripts\check_phase_20e3a_feishu_inbound_webhook_smoke.py --self-test
node tests\test_phase_20e_3b_feishu_inbound_task_draft_builder_v0.js
node scripts\check_phase_20e_3b_feishu_inbound_task_draft_builder.js
node tests\test_phase_20e_3c_feishu_task_draft_to_apply_preview_bridge_v0.js
node scripts\check_phase_20e_3c_feishu_task_draft_to_apply_preview_bridge.js
node tests\test_phase_20e_3d_apply_preview_manual_gate_confirm_bridge_v0.js
node scripts\check_phase_20e_3d_apply_preview_manual_gate_confirm_bridge.js
node tests\test_phase_20e_3e_controlled_real_run_preflight_v0.js
node scripts\check_phase_20e_3e_controlled_real_run_preflight.js
```

Expected evidence signals:

- `result: PASS`.
- `provider_called: false` for mock and preflight checks.
- `real_run_called: false` for mock and preflight checks.
- `feishu_callback_sent: false`.
- `image_generated: false` during preflight.
- `next_action: requires explicit user confirmation before single image smoke`.

Do not rerun the single-image real-run for routine evidence capture.

## 5. Single Image Smoke Evidence

Phase 20E included one explicit-confirmation single-image smoke.

Safe public record format:

```text
provider_called: true
real_run_called: true
image_generated: true
output_count: 1
retry_attempted: false
feishu_callback_sent: false
frontend_modified: false
image_path: <redacted-local-temp>/phase20e-loop-.../generated/image-001-planned.png
```

Only use the generated image in a portfolio if it is confirmed to be a fictional sample and contains no real customer asset, real car brand, real logo, or private project context.

When showing the image path, redact the user home directory, temp folder prefix, machine name, and any sensitive local path segment.

## 6. Screenshot Checklist

Recommended screenshots:

- Git commit chain for Phase 20E.
- 20E-3A Feishu inbound self-test summary.
- 20E-3B task draft builder smoke summary.
- 20E-3C Apply Preview bridge smoke summary.
- 20E-3D Manual Gate confirm smoke summary.
- 20E-3E controlled preflight summary.
- Apply Preview or Manual Gate UI if already available and desensitized.
- Final single-image result summary, with local paths redacted.
- Generated fictional image, if desensitized and allowed for portfolio use.

Recommended Feishu screenshots:

- Mock or safe Feishu input example.
- Feishu entry message using fictional content.
- Any callback or notification screenshot only after a future Controlled Feishu Callback Smoke verifies it.

Do not present a Feishu final result callback screenshot as implemented until that stage is completed.

## 7. Recording Path

Recommended short demo order:

1. Show the business problem: AI visual production needs governance before execution.
2. Show the Feishu-style user message fixture.
3. Show task draft creation.
4. Show Apply Preview creation.
5. Show Manual Gate approval to safe handoff.
6. Show controlled preflight blocking automatic execution.
7. Mention the one explicit-confirmation single-image smoke and show only safe result evidence.
8. Close with future roadmap: controlled callback, batch, team approval, assets, and memory.

Default recording should stay mock/preflight-only. Treat real-run as optional evidence, not a live demo step.

## 8. Link Diagram To Show

Use this diagram in presentation or README:

```text
Feishu inbound message
  -> Hermes task draft
  -> Apply Preview
  -> Manual Gate confirm
  -> Safe execution handoff
  -> Controlled real-run preflight
  -> Explicit confirmation only
  -> Single image smoke, max 1 image
```

Add a clear side note:

```text
Preflight does not call provider.
Manual Gate approval does not equal automatic execution.
Feishu callback was not sent in Phase 20E.
Mobile Feishu final callback is future Controlled Feishu Callback Smoke.
```

## 9. Resume-ready Wording

Possible concise bullets:

- Built a human-in-the-loop AIGC workflow prototype that converts Feishu-style creative requests into governed Hermes task drafts, Apply Preview, Manual Gate, and safe handoff objects.
- Designed execution safety boundaries so preflight never calls providers or enters real-run without explicit human confirmation.
- Validated one controlled single-image real-run smoke after explicit confirmation, while keeping Feishu callbacks and batch generation out of scope.
- Separated implemented capabilities from future-ready roadmap items such as Feishu result callback, batch tasks, provider routing, and team approval.

## 10. Interview Q&A Angles

Q: What problem does Hermes solve?

A: It turns AI visual generation from a one-off prompt into a governed workflow with task structure, preview, manual confirmation, controlled execution, and reviewable evidence.

Q: What is the strongest Phase 20E proof?

A: Feishu-style inbound request can be converted into a Hermes task draft, Apply Preview, Manual Gate, safe handoff, and preflight. A single image real-run smoke was executed only after explicit confirmation.

Q: What is not done yet?

A: The full mobile Feishu task-to-final-callback live loop is not yet verified. That should be a later Controlled Feishu Callback Smoke stage.

Q: Why not automate everything?

A: Image generation can incur cost, quality risk, and brand risk. Hermes intentionally requires preview and manual confirmation before any real execution.

## 11. Do Not Show

Do not show:

- API keys or provider secrets.
- Feishu verification token values.
- Feishu encrypt key values.
- Full request headers.
- Raw provider payloads or raw provider responses.
- Real customer assets.
- Real business customer names.
- Real car logos or brand marks.
- Private local absolute paths.
- Unredacted `.env.local` content.
- Feishu final callback screenshots before callback smoke is verified.

## 12. Evidence Checklist

- Git commit evidence: ready.
- Smoke script evidence: ready.
- Test result evidence: ready.
- Terminal screenshot suggestions: ready.
- Generated image path recording format: redacted format defined.
- Feishu entry screenshot suggestion: mock or safe input only.
- Manual Gate / Apply Preview screenshot suggestion: safe UI or terminal summary.
- Result summary screenshot suggestion: use preflight and single-image summary, redact paths.
- Not-to-show checklist: defined.

