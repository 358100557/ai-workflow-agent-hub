# Phase 13V-1A Xiaoyunque Video Skill Mapping

## 1. Design Goal

Phase 13V-1A maps Xiaoyunque Agent Skill video capabilities into the Hermes `video_generation` Skill surface.

This phase is discovery and protocol preparation only. It does not configure credentials, submit video work, connect a real provider, or change any existing execution chain.

## 2. Current Phase Scope

- Perform read-only capability probing and protocol mapping.
- Do not configure Access Key values.
- Do not generate real videos.
- Do not connect the real execution path.
- Do not enable batch video.
- Prepare only for a later 13V single-video Skill integration.

## 3. Known Xiaoyunque Documentation Capabilities

The user-provided documentation and the public repository indicate these capabilities:

- Agent Skill installation through `npx skills add https://gitee.com/Pippit-dev/pippit-skills.git -y -g`.
- Access Key configuration is required before real use.
- Text-to-image and text-to-video style generation can be requested through conversational prompts.
- Reference images can be used to create new images or videos.
- Reference videos can be used to create new versions or edited video results.
- Existing image or video results can be modified through follow-up requests.
- Task progress can be queried.
- Results may be returned as direct image or video outputs, result links, or a Xiaoyunque web task link.

Phase 13V-1A absorbs these as candidate protocol capabilities only.

## 4. Repository Probe Result

Read-only probe target:

- Repository: `https://gitee.com/Pippit-dev/pippit-skills`
- Install command documented by the user: `npx skills add https://gitee.com/Pippit-dev/pippit-skills.git -y -g`

Observed repository structure:

- Repository was accessible through Gitee.
- Root README was visible.
- `LICENSE` was visible.
- `skills/xyq-nest-skill/` was visible.
- `skills/xyq-nest-skill/SKILL.md` was visible.
- `skills/xyq-nest-skill/README.md` was visible.
- `skills/xyq-nest-skill/scripts/` was visible.
- No root `package.json` was visible during the probe.

Observed skill manifest information:

- Skill name: `xyq-nest-skill`.
- Skill description states the Skill can use Xiaoyunque Agent capability for full-category image and video generation.
- The manifest references required environment configuration with `XYQ_ACCESS_KEY`.

Observed command or tool entries:

- `scripts/submit_run.py`: submit a prompt-based run.
- `scripts/get_run_status.py`: query task status by run id.
- `scripts/upload_file.py`: upload local reference files.
- `scripts/download_url_file.py`: download URL result files.

Observed input fields or arguments:

- `prompt`: visible for submit flow.
- `run_id`: visible for status query.
- upload file path argument: visible at the tool level, exact stable field name is `unknown`.
- reference image and reference video descriptors: supported by documentation, but exact formal JSON fields are `unknown`.
- duration, aspect ratio, motion, camera, and style controls: possible through prompt text, exact formal JSON fields are `unknown`.

Observed output fields:

- task/run id: visible conceptually through submit and status query flow, exact JSON field name is `unknown`.
- task status: visible through status query flow, exact status enum is `unknown`.
- result URLs: visible in documentation as possible output.
- direct file return: possible according to documentation, exact field shape is `unknown`.
- `web_thread_link`: visible in Skill documentation as a web task link concept.
- downloaded file path: tool-level download output is implied, exact safe result field is `unknown`.

Observed status query:

- A dedicated status query tool exists.
- The tool accepts a run id.
- Exact status values are `unknown`.
- Exact polling interval or timeout rules are `unknown`.

Observed Access Key configuration:

- The Skill declares `XYQ_ACCESS_KEY` as required.
- The repository documentation indicates real use requires an Access Key.
- Exact private config file path and precedence rules were not confirmed in this phase and remain `unknown`.

Observed batch capability:

- The public documentation emphasizes conversational image and video creation, reference media, edits, and status query.
- No confirmed Hermes-compatible batch video contract was found.
- Batch video support is therefore `unknown` and remains blocked for Hermes.

Unknown items:

- Exact request JSON schema.
- Exact response JSON schema.
- Exact task status enum.
- Exact safe result URL field names beyond the visible web task link concept.
- Exact reference media upload return schema.
- Exact batch limits.
- Exact duration and aspect-ratio limit table.

## 5. Hermes Video Skill Candidate Capability Mapping

Candidate Hermes capabilities:

- `video_generation`
- `text_to_video`
- `image_to_video`
- `video_to_video`
- `video_edit`
- `status_query`
- `result_link`
- `web_task_link`

Recommended Phase 13V first version:

- `text_to_video`
- `image_to_video`
- `status_query`
- safe video result link collection

`video_to_video` and `video_edit` should remain reserved until a later controlled phase because they require stronger input validation, media provenance checks, and result review.

## 6. Provider Capability Reserved Fields

Future `provider_capabilities` video fields may include:

- `video_generation`
- `text_to_video`
- `image_to_video`
- `video_to_video`
- `video_edit`
- `status_query`
- `result_link`
- `web_task_link`
- `direct_file_return`
- `max_duration_seconds`
- `allowed_aspect_ratios`
- `supports_reference_image`
- `supports_reference_video`
- `async_task`
- `batch_video`
- `real_run`

Phase 13V-1A does not modify the real capability table. These fields are documentation-only reservations.

## 7. Video SkillRequest Mapping

Recommended `SkillRequest` fields:

- `contract_version`: `13V-1A` for current examples.
- `task_id`: stable Hermes task identifier.
- `skill_type`: `video_generation`.
- `video_task_type`: `text_to_video` or `image_to_video` for first version.
- `mode`: `dry_run` or `preview` in this phase.
- `manual_gate.required`: `true`.
- `manual_gate.confirmed`: `false` before real execution.
- `input.prompt`: safe user-facing prompt.
- `input.reference_images`: safe reference image descriptors.
- `input.reference_videos`: safe reference video descriptors.
- `input.duration_seconds`: requested duration.
- `input.aspect_ratio`: requested aspect ratio.
- `input.motion_prompt`: optional motion instruction.
- `input.camera_move`: optional camera instruction.
- `input.style_hint`: optional style hint.
- `constraints.allow_batch`: `false`.
- `constraints.allow_video_batch`: `false`.
- `provider_policy.selection_mode`: `executor_controlled`.
- `provider_policy.ui_direct_provider`: `false`.
- `safety.requires_safe_outputs`: `true`.
- `safety.expose_raw_result`: `false`.

## 8. Video Safe Outputs Mapping

Recommended safe output shape:

- `safe_outputs.videos[].url`
- `safe_outputs.videos[].type`: `video_link` or `video_file`
- `safe_outputs.videos[].duration_seconds`
- `safe_outputs.videos[].aspect_ratio`
- `safe_outputs.videos[].mime_type`
- `safe_outputs.videos[].width`
- `safe_outputs.videos[].height`
- `safe_outputs.videos[].thumbnail_url`
- `safe_outputs.videos[].web_task_url`

Only safe output descriptors can enter Console. Raw adapter payloads and private transport details must remain behind the adapter boundary.

## 9. Video Status Mapping

Recommended Hermes status values:

- `created`
- `queued`
- `running`
- `succeeded`
- `failed`
- `expired`
- `unknown`

Provider-specific status values should be normalized before entering SkillResult or Console state.

## 10. Safety Boundaries

- Access Key values may exist only in private configuration or environment variables.
- Access Key values must not enter the repository.
- UI must not directly call Xiaoyunque.
- UI must not directly read or choose Xiaoyunque credentials.
- Only `safe_outputs` may enter Console.
- Raw result data must not enter UI.
- Result links and web task links are safe fields only after adapter filtering.
- Batch video real-run remains blocked.
- Video real-run in later phases must pass Manual Gate and Preflight before any provider submission.
- Phase 13V-1A does not add a real provider or execution adapter.

## 11. Relationship With Existing Phase 13 Base

- Provider Capability Registry can later declare video capabilities, limits, and safety flags.
- Skill Contract can later describe `video_generation` SkillRequest and SkillResult examples.
- Adapter Result Schema can later describe video AdapterResult and SafeAdapterResult mappings.
- Preflight Validator can later decide whether video real-run is allowed.
- Regression Baseline should later add video request, preview, result, and blocked real-run cases.

Phase 13V-1A does not change any of those live layers. It only prepares the documentation and examples needed for later controlled enablement.

## 12. Reservation for Phase 17 Storyboard CompositeSkill

The Video Skill is expected to become one building block for a later StoryboardAgent.

Phase 13V only prepares single-video generation. Phase 17 can compose ImageSkill, VideoSkill, and FFmpegSkill into storyboard and final-video workflows after the single-video path is stable and safety-gated.

## 13. Next Step: Single Video Dry-run / Preflight

Phase 13V-2A adds the controlled single-video dry-run and preflight design for `text_to_video` and `image_to_video`.

This next step still does not configure Access Key values, does not submit real video work, and does not enable video real-run or batch video.

## 14. Safe Result Protocol Relation

Phase 13V-3A adds the safe preview result, status placeholder, and future safe adapter result mapping for single-video tasks.

It keeps the same boundary: no Access Key values in repo or UI, no real generation, no video real-run, and no batch video.

## 15. Wrapper Probe Relation

Phase 13V-4A records the read-only wrapper entry probe for the Xiaoyunque Skill repository.

The wrapper entries remain command-mapping candidates only and do not enable real execution.
