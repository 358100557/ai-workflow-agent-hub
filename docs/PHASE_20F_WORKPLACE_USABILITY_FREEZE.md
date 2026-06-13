# Phase 20F Workplace Usability Freeze

## 1. Freeze Goal

Phase 20F freezes the current Hermes workplace-usability demo evidence after Phase 20E-Final passed regression.

This phase is documentation only. It does not add execution features, change frontend behavior, call a provider, send Feishu callbacks, trigger a real webhook, or generate new images.

## 2. Current Version Positioning

Hermes is currently a workplace-usable portfolio prototype for a human-in-the-loop AIGC workflow.

The strongest demonstrated value is not "one prompt calls one model". The demonstrated value is that a Feishu-originated creative request can be governed through structured task drafting, Apply Preview, Manual Gate, safe handoff, controlled preflight, and explicit-confirmation single-image smoke.

This is suitable for portfolio, resume, and interview storytelling. It should not be described as a complete production system.

## 3. Commit Evidence

The Phase 20E chain is sealed by these commits:

```text
17b3ead Phase 20E-3A seal Feishu inbound webhook smoke
5bb4add Phase 20E-3B add Feishu inbound task draft builder
0eab27a Phase 20E-3C seal Feishu task draft apply preview bridge
17e2ca3 Phase 20E-3D seal apply preview manual gate confirm bridge
c99a02b Phase 20E-3E seal controlled real-run preflight smoke
```

## 4. Implemented Capabilities

These capabilities are implemented and locally verified:

- Feishu inbound webhook smoke.
- Feishu message to Hermes task draft.
- Task draft to Apply Preview.
- Apply Preview to Manual Gate confirm.
- Manual Gate confirm to safe execution handoff.
- Controlled real-run preflight.
- Explicit confirmation followed by single image smoke, limited to one generated image.
- Manual Gate blocks automatic execution.
- Provider and real-run are not called during preflight.
- Feishu callback was not sent in Phase 20E.

## 5. Verified But Not Full Live End-to-end

The core Feishu entry governance path has been validated in segmented local and controlled checks.

Verified:

- Local Feishu inbound smoke can receive and summarize mock Feishu events.
- A Feishu-style message fixture can become a task draft.
- The draft can become a local Apply Preview.
- Manual Gate approval can become a safe handoff.
- Preflight can prove readiness without calling a provider.
- One controlled single-image smoke was completed after explicit confirmation.

Not yet verified as a separate live end-to-end stage:

- Sending a task from mobile Feishu and receiving the final result notification back on mobile Feishu.
- A real Feishu callback delivery smoke after image generation.
- Live callback failure handling and retry governance.

The correct next name for that missing piece is Controlled Feishu Callback Smoke.

## 6. Future-ready Capabilities

These are roadmap or reserved capabilities, not current implemented claims:

- Controlled Feishu Callback Smoke.
- Multi-turn confirmation.
- Batch generation.
- Multi-provider routing.
- Full team approval workflow.
- Asset library, history, and cost tracking enhancements.
- RAG or Good Case Template Memory.
- Video workflow templates.
- Production monitoring, SLA, and deployment hardening.

## 7. Safety Boundaries

The current freeze keeps these boundaries explicit:

- No automatic real-run from Feishu inbound message.
- No automatic real-run from Manual Gate approval alone.
- Preflight does not call providers.
- Preflight does not generate images.
- Feishu callback is not sent in Phase 20E.
- Frontend was not modified in Phase 20E-Final.
- Sensitive values are not printed or documented.
- Demo samples use fictional new-energy vehicle creative material.
- Real business customer material is not used.

Do not record or display:

- API keys.
- Feishu verification token values.
- Feishu encrypt key values.
- Full request headers.
- Raw provider requests or responses.
- Real customer names, assets, or brand logos.
- Unredacted local absolute paths.

## 8. Interview Talking Points

Use these angles in portfolio and interview discussion:

- Hermes turns an enterprise chat request into a governed AI task instead of directly calling a model.
- The workflow separates source ingestion, task draft, Apply Preview, Manual Gate, safe handoff, and real-run preflight.
- Manual Gate is a product safety mechanism, not just a UI button.
- The provider path is intentionally controlled because real-run has cost, quality, and operational risk.
- Phase 20E proves the Feishu entry path in controlled steps and proves one explicit-confirmation single-image smoke.
- The design is honest about what is demo-ready and what remains future-ready.

## 9. Recommended Wording

Recommended:

- "Hermes has completed core validation from Feishu entry to governed Hermes task flow."
- "The current version supports task draft, Apply Preview, Manual Gate, safe handoff, and controlled preflight."
- "A single-image real-run smoke was completed only after explicit confirmation."
- "The current version is suitable as a workplace-usability demo and portfolio prototype."
- "The next expansion is controlled Feishu result callback, followed by batch tasks, asset management, and team approval."

Avoid:

- "A complete online production system is finished."
- "Feishu can fully automate image generation end to end."
- "Mobile Feishu final-result callback is fully verified."
- "Batch production scheduling is production-grade."
- "Multi-user team approval is supported."
- "Provider routing is automatic and intelligent."
- "Production SLA is supported."

## 10. Phase 20F Review Result

- Capability overclaim check: passed. Future-ready items are separated from implemented items.
- Sensitive information check: passed. No keys, tokens, raw headers, or real customer assets are recorded.
- Real-run safety check: passed. This document does not instruct a default real-run.
- Feishu callback check: passed. Callback is documented as not sent and not yet live-verified.
- Portfolio suitability check: passed. The wording focuses on business value and human-in-the-loop governance.

