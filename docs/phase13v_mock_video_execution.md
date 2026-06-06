# Phase 13V-5A Mock Video Execution

## 1. Design Goal

Phase 13V-5A defines a single-video mock execution and adapter smoke loop for Hermes.

The goal is to let Hermes exercise a complete video task shape without calling the external wrapper, without configuring credentials, and without generating a real video.

## 2. Current Scope

- mock execution only
- no Access Key configuration
- no real video generation
- no video real-run enablement
- no batch video enablement
- no real execution chain integration
- no direct UI call to the external video wrapper

## 3. Mock Execution Flow

The smoke path is:

1. `VideoSkillRequest`
2. video preflight
3. mock execution plan
4. mock adapter
5. mock status flow
6. `VideoSafeAdapterResult`
7. `FailureReview`
8. regression verification

The flow is intentionally local and deterministic. It is used to verify structure, safety boundaries, and status/result normalization.

## 4. Mock Adapter Objects

`scripts/mockXiaoyunqueVideoAdapter.js` exports:

- `createMockVideoExecutionPlan(request)`
- `runMockVideoAdapter(request, options)`
- `buildMockVideoStatusFlow(request, outcome)`
- `buildMockVideoSafeAdapterResult(request, outcome)`
- `buildMockVideoFailureReview(request, reason)`

All exported functions are pure mock helpers. They do not read environment variables, do not read private configuration, do not call external APIs, do not execute wrapper scripts, and do not modify files.

## 5. Mock Success Result

A success result returns:

- `ok=true`
- `status="succeeded"`
- one safe video placeholder link
- one safe web task placeholder link
- `raw_blocked=true`

The safe links use `safe://` placeholders and do not represent real files or real tasks.

## 6. Mock Failed Result

A failed result returns:

- `ok=false`
- `status="failed"`
- no video outputs
- at least one safe error
- `failure_review`
- `raw_blocked=true`

Failure details are safe review information only. Raw wrapper output is not exposed.

## 7. Relation To Phase 13V-4A

Phase 13V-4A only records wrapper entry discovery and dry-run command mapping.

Phase 13V-5A uses that mapping direction only as context. It does not call the wrapper, does not execute discovered scripts, and does not enable real video execution.

## 8. Relation To Phase 13V-6A

Phase 13V-6A may consider a controlled single-video real-run path only after a separate human-approved phase.

That later phase would require private credential handling, Manual Gate confirmation, explicit preflight release for single-video real-run, and a separate safety review.

## 9. Safety Boundary

- Access Key does not enter the repo, UI, examples, or safe outputs.
- The mock adapter does not call external APIs.
- Raw result does not enter Console.
- Video real-run remains blocked.
- Batch video remains blocked.
- Only `safe_outputs` may enter a normalized Console view model.

## 10. Phase 13V-6A Controlled Real-run Relation

Phase 13V-6A moves beyond mock only for one controlled `text_to_video` smoke.

The mock adapter remains unchanged and continues to be the safe regression baseline for video execution shapes.
