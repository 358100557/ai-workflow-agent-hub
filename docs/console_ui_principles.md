# Hermes Console UI Principles

This document defines display principles for Hermes Console. It is not an immutable architecture constitution. Layout, wording, and visual expression may evolve by phase, while the safety boundaries remain mandatory.

## 1. Design Goal

Hermes Console should default to a lightweight task flow and result display instead of an engineering debug panel.

The default page should answer:

- What is the current task?
- What is the current status?
- Where is the result?
- What can the user do next?

## 2. Default Display Hierarchy

The default view should show only:

- Task title
- One sentence task description
- Status summary
- Result area
- Next step prompt
- One collapsed advanced information entry

## 3. Default Hidden Content

These items should be hidden under the collapsed advanced information entry by default:

- safe JSON
- adapter result summary
- status follow-up details
- parser diagnosis
- preflight details
- fallbackChain
- api_readonly_success
- load time
- cache state
- fallback state
- provider / adapter / schema technical fields
- raw_blocked debug fields

## 4. Hard Safety Boundaries

These items must never enter the UI:

- Access Key
- token
- api_key
- secret
- raw result
- raw status
- stdout
- stderr
- internal_path
- raw_payload
- request_body
- headers
- concrete external provider service names

## 5. Copy Rules

Result copy must not hard-code a specific demo scene in global render, fallback, or shared UI functions.

Generic UI must not hard-code:

- new energy vehicle outdoor scene copy
- mountain road
- lakeside snow mountain
- desert canyon
- forest cabin
- streamlined coupe scene copy
- sunset coastal road
- any specific sample scene as a global fallback

Specific sample copy may exist in demo data only.

Result description should read from the current task data in this priority order:

1. result_description
2. output_description
3. short_task_summary
4. task_summary
5. safe_summary
6. prompt_summary
7. a short prompt excerpt from the current task
8. fallback

Fallback copy:

- Image task: 图片已生成完毕。
- Video task: 视频已生成完毕。

## 6. Image Task Default Display

Image tasks should show:

- Task title
- One task description sentence
- Status
- Output image count
- Image aspect ratio
- Image grid
- Next step prompt
- Collapsed advanced information

## 7. Video Task Default Display

Video tasks should show:

- Task title
- One task description sentence
- Status
- Video duration
- Video aspect ratio
- Web task entry, video link, or failure review summary
- Next step prompt
- Collapsed advanced information

If a web task succeeded but Hermes does not have a direct video link, the UI should preserve the web task entry and state that direct link parsing is pending. It must not fabricate a direct video URL.

## 8. Future Compatibility

These principles apply to:

- image task
- video task
- batch image task
- future storyboard task
- failure review
- recent tasks
