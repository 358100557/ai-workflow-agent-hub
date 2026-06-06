# Phase 13V-4A Xiaoyunque Wrapper Probe

## 1. Design Goal

Phase 13V-4A records a read-only probe of the Xiaoyunque `pippit-skills` wrapper, command, manifest, and documentation entry points.

The goal is to prepare Hermes VideoSkill wrapper dry-run mapping for later mock execution or controlled real-run work without configuring credentials, submitting work, or connecting a real execution path.

## 2. Current Phase Scope

- Read-only probe only.
- Do not configure Access Key values.
- Do not generate real videos.
- Do not enable video real-run.
- Do not enable batch video.
- Do not connect the real execution chain.
- Prepare command mapping only for `text_to_video`, `image_to_video`, and `status_query`.

## 3. Probe Method

Probe source:

- Public repository: `https://gitee.com/Pippit-dev/pippit-skills`

Actions performed:

- Opened the repository page through read-only web inspection.
- Read the root README from the repository page.
- Read the `skills/xyq-nest-skill/` directory listing.
- Read the visible `skills/xyq-nest-skill/README.md` content from the directory page.
- Read the visible `skills/xyq-nest-skill/SKILL.md` content from the file page.
- Read the `skills/xyq-nest-skill/scripts/` directory listing.

Actions not performed:

- Did not clone the repository.
- Did not install the Skill globally or locally.
- Did not run submit, generate, create, upload, download, or status commands.
- Did not run help commands because the repository documentation exposed command shapes directly and executing wrapper scripts could require credential context.
- Did not configure Access Key values.

Temporary directory usage:

- No local temporary clone was created.
- No project files or global environment were modified during probing.

## 4. Repository Structure Summary

Observed files and directories:

- `README.md`: visible at repository root.
- `LICENSE`: visible at repository root.
- `skills/xyq-nest-skill/`: visible skill directory.
- `skills/xyq-nest-skill/README.md`: visible skill README.
- `skills/xyq-nest-skill/SKILL.md`: visible skill manifest and instructions.
- `skills/xyq-nest-skill/.gitignore`: visible.
- `skills/xyq-nest-skill/scripts/`: visible script directory.
- `skills/xyq-nest-skill/scripts/submit_run.py`: visible script entry.
- `skills/xyq-nest-skill/scripts/get_thread.py`: visible script entry.
- `skills/xyq-nest-skill/scripts/upload_file.py`: visible script entry.
- `skills/xyq-nest-skill/scripts/download_results.py`: visible script entry.
- `skills/xyq-nest-skill/scripts/xyq_common.py`: visible helper module.

Not observed:

- Root `package.json`: not visible in the repository page or project structure summary.
- Separate command registry file: unknown.
- Separate examples directory: unknown.
- Script source internals: unknown where Gitee file fetch produced cache-miss responses for script pages.

Manifest summary:

- `SKILL.md` contains a YAML-style skill header.
- Skill name is documented as `xyq-skill`.
- Metadata requires `python3` and `XYQ_ACCESS_KEY`.
- The primary environment variable is documented as `XYQ_ACCESS_KEY`.

## 5. Capability Entry Probe Result

- `text_to_video`: documented through natural-language message submission with `submit_run.py --message`.
- `image_to_video`: documented through reference file upload with `upload_file.py`, then `submit_run.py --message ... --asset-ids`.
- `video_to_video`: documented conceptually as editing or generating from reference video, through upload plus submit message.
- `video_edit`: documented conceptually as existing video edit, through upload plus submit message.
- `status_query`: documented through `get_thread.py --thread-id ... --run-id ... --after-seq ...`.
- `result_link`: documented in returned message content as URL values.
- `web_task_link`: documented as `web_thread_link` returned by submit flow.
- `direct_file_return`: not confirmed; download script returns local downloaded file list after URLs are supplied.
- `batch_video`: not confirmed as batch generation. `download_results.py` supports batch downloading URLs, but that is not Hermes batch video generation.

Unknown items:

- Exact raw API endpoint paths.
- Exact internal request body shape.
- Exact internal response parser rules.
- Exact task status enum.
- Exact result content subtype schema.
- Exact help output for each script.
- Whether any hidden package manifest exists outside visible repository structure.

## 6. Command Mapping Candidates

`text_to_video` candidate:

- Discovered wrapper entry: `submit_run.py`.
- Hermes mapping status: candidate.
- Hermes input maps to a safe message string and optional future thread id.
- Hermes output maps to `thread_id`, `run_id`, `web_thread_link`, then status polling.

`image_to_video` candidate:

- Discovered wrapper entries: `upload_file.py`, then `submit_run.py`.
- Hermes mapping status: candidate.
- Hermes reference image descriptors map to upload assets first.
- Hermes output maps to `thread_id`, `run_id`, `web_thread_link`, then status polling.

`status_query` candidate:

- Discovered wrapper entry: `get_thread.py`.
- Hermes mapping status: candidate.
- Hermes `task_id` or future external task id maps to `thread_id` plus optional `run_id`.
- Hermes output maps to safe status placeholder and safe result link extraction.

No command is enabled for execution in this phase.

## 7. Access Key Safety Boundary

- Access Key values must not enter the repository.
- Access Key values must not enter UI.
- Access Key values must not enter safe outputs.
- Access Key values must not enter docs examples.
- Future execution may only inject credentials through private configuration, environment, or local secret store.
- Phase 13V-4A does not configure credentials.

## 8. Raw Result Boundary

Wrapper raw responses must not enter Console directly.

Future wrapper outputs must first be normalized into `VideoSafeAdapterResult`, including safe status information, safe video links, safe web task links, and safe failure review only.

## 9. Relationship With Prior 13V Phases

- Phase 13V-1A mapped Xiaoyunque video capabilities to Hermes `video_generation` concepts.
- Phase 13V-2A defined single-video dry-run and preflight gates.
- Phase 13V-3A defined safe preview, status placeholder, and safe result protocols.
- Phase 13V-4A identifies wrapper command entries and records dry-run command mapping candidates.

## 10. Next Phase Suggestion

Phase 13V-5A can introduce mock execution or adapter smoke design:

`VideoSkillRequest -> preflight -> mock wrapper adapter -> status placeholder -> safe result`.

That future phase should still keep real-run, credentials, and batch video blocked unless explicitly approved in a later controlled stage.

## 11. Phase 13V-5A Mock Execution Relation

Phase 13V-5A adds a pure mock adapter smoke loop based on this wrapper mapping context.

The mock loop still does not call wrapper scripts, does not configure credentials, and does not enable video real-run.

## 12. Phase 13V-6A Controlled Real-run Relation

Phase 13V-6A uses the confirmed `submit_run` entry direction for one controlled `text_to_video` smoke only.

Upload, download, batch, retry, and UI direct wrapper access remain out of scope.
