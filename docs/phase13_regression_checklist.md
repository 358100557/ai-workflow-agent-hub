# Phase 13 Regression Checklist

## 1. Design Goal

Phase 13 Regression protects the Provider, Skill, Adapter, and Preflight protocol layers.

Its job is to prevent future provider, skill, or adapter additions from breaking the stable single image real-run safety baseline established in Phase 12 and formalized across Phase 13.

## 2. Phase 13-5A Scope

Phase 13-5A only adds regression samples and a unified verification script.

- It does not connect to the real execution chain.
- It does not add a real provider.
- It does not open batch real-run.
- It does not open video real-run.
- It only covers the `image_generation` baseline.

## 3. Regression Coverage

The unified regression covers:

- Provider Capability Registry
- Skill Contract
- Adapter Result Schema
- Preflight Validator
- brand-safe demo rule
- sensitive field safety rule
- Phase 12 Console demo data basic JSON safety

## 4. Required Baseline

These checks must pass:

- Provider capabilities verification.
- Skill contract verification.
- Adapter result schema verification.
- Preflight validator verification.
- Single image real-run accepted sample.
- Manual Gate unconfirmed rejection.
- output count limit rejection.
- batch real-run rejection.
- video real-run rejection.
- sensitive field rejection.
- safe failure review sample without sensitive leakage.

## 5. Regression Samples

- `phase13.success.single_image_real_run.json`: accepted single image image-generation baseline, safe adapter result, and one safe image output.
- `phase13.rejected.manual_gate.json`: protects Manual Gate confirmation.
- `phase13.rejected.output_count.json`: protects `output_count = 1`.
- `phase13.rejected.batch.json`: protects batch real-run blocking.
- `phase13.rejected.video.json`: protects video real-run blocking.
- `phase13.rejected.sensitive_field.json`: protects sensitive-field rejection with a redacted test value.
- `phase13.failed.safe_failure_review.json`: protects safe failure review and raw result blocking.

## 6. Future Provider or Skill Changes

Before a new provider or skill is considered stable:

- update provider capability declarations;
- add or update Skill Contract examples;
- add or update Adapter Result examples;
- add or update Preflight samples;
- run unified Phase 13 regression;
- keep Manual Gate, Safe Outputs, and sensitive-field safety intact.

## 7. Current Boundary

- Batch real-run remains blocked.
- Video real-run remains blocked.
- UI direct provider remains blocked.
- Raw result does not enter UI.
- Demo samples remain brand-safe and neutral.

## 8. Phase 13V Video Preflight Note

Phase 13V-2A adds separate video dry-run preflight verification for single-video `text_to_video` and `image_to_video`.

The Phase 13 image-generation baseline remains unchanged. Video real-run and batch video remain blocked.

## 9. Phase 13V Video Safe Result Protocol Note

Phase 13V-3A adds separate verification for video safe preview result, status placeholder, and future safe adapter result mapping.

The Phase 13 regression baseline remains focused on the existing image-generation safety path.

## 10. Phase 13V Wrapper Probe Note

Phase 13V-4A adds read-only wrapper probe and command mapping verification.

The wrapper mapping remains dry-run documentation only and does not enable video real-run.

## 11. Phase 13V Mock Execution Note

Phase 13V-5A adds pure mock video adapter smoke verification.

The smoke path validates safe video status and adapter result shapes without changing the Phase 13 image-generation baseline or enabling video real-run.

## 12. Phase 13V Controlled Video Real-run Note

Phase 13V-6A adds a separate controlled single-video real-run verification.

The Phase 13 image-generation baseline remains unchanged. Batch video, image-to-video real-run, UI direct provider calls, and raw result exposure remain blocked.

## 13. Phase 13V Status Follow-up Note

Phase 13V-7A adds separate verification for controlled status follow-up on the existing Phase 13V-6A video task.

The follow-up path must query status only, avoid new submissions, and keep raw status payloads out of repository artifacts.

## 14. Phase 13V Manual Web Reconciliation Note

Phase 13V-7B records manual web success reconciliation for the existing controlled video task.

The reconciliation is an artifact and parser-diagnosis note only; it does not submit a task, retry generation, or change the Phase 13 baseline.

## 15. Phase 13V Result Parser Diagnosis Note

Phase 13V-8A adds safe result parser diagnosis based only on existing safe artifacts.

It does not call status query again, does not submit work, and does not store raw result or raw status files.

## 16. Phase 13V Safe Field-name Diagnostic Note

Phase 13V-8B adds safe field-name-only diagnostics for video parser work.

The diagnostic reads existing safe artifacts only and records field paths without recording field values.
