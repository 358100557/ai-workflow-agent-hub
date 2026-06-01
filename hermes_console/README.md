# Hermes Console V1.0

Minimal local browser console for Hermes API.

## Start Backend

```powershell
cd E:\AI_AGENT_WORKSPACE
python -m hermes.hermes_api
```

The API listens on:

```text
http://127.0.0.1:8788
```

## Start Frontend

```powershell
cd E:\AI_AGENT_WORKSPACE\hermes_console
python -m http.server 8799
```

Open:

```text
http://127.0.0.1:8799
```

## Usage

1. Click `Check Health` to verify `GET /health`.
2. Enter a prompt and keep mode as `dry-run`.
3. Click `Create Task`.
4. Click `Refresh Tasks`.
5. Click `Run` next to a task to call `POST /api/tasks/{task_id}/run`.

The run button sends `real_run: false`, so normal console runs stay dry-run.
