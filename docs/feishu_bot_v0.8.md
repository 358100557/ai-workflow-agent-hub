# Hermes V0.8 Feishu Bot

## Goal

Hermes V0.8 connects real Feishu Bot text message events to the existing Hermes V0.6 dry-run task execution path.

Flow:

```text
Feishu group text message
  -> Hermes listener
  -> V0.7 Feishu task builder
  -> V0.6 task.json
  -> V0.6 run-task dry-run
  -> Feishu reply
```

## Scope

- Text messages only
- Forced dry-run
- No real image generation
- No image attachment parsing
- No buttons, cards, menus, task queue, multi-turn dialog, or permission system
- No GitHub upload

## Start Local Listener

```powershell
python -m hermes.feishu_listener
```

Default webhook URL:

```text
http://127.0.0.1:8788/feishu/events
```

If Feishu requires a public URL, use a tunnel such as ngrok, cloudflared, or Feishu developer tunnel. This project does not install or require a tunnel tool.

## Feishu Open Platform Checklist

- Bot capability enabled
- Event subscription configured
- Message receive event subscribed
- Send message permission granted
- Bot joined the target group
- `app_id` / `app_secret` configured locally through `config.json` or environment variables

Environment variables supported by the sender:

```text
FEISHU_APP_ID
FEISHU_APP_SECRET
FEISHU_CHAT_ID
```

The existing root `config.json` format is also supported.

## URL Verification

When Feishu sends a payload containing `challenge`, Hermes returns:

```json
{
  "challenge": "xxx"
}
```

## Test Message

```text
生成一张高端高尔夫球包广告图，4:5，真实球场，自然光，dry-run
```

Expected reply:

```text
Hermes V0.8 dry-run 成功
task_id: xxx
task_file: xxx
output_dir: xxx
```

## Local Mock

```powershell
python -m hermes.cli feishu-event-mock "生成一张高端高尔夫球包广告图，4:5，真实球场，自然光，dry-run"
```

The mock command does not send a real Feishu reply. It runs the local handler and prints `reply_text`.

## Dry-run Safety

V0.8 always writes:

```json
"run_mode": "dry_run"
```

and records:

```json
"forced_dry_run_by_v0_8": true
```

Even if the user text contains `real-run`, `real_run`, `真实生成`, `立即生图`, `调用 apimart`, or `run_mode=real_run`, Hermes V0.8 still runs dry-run only.

