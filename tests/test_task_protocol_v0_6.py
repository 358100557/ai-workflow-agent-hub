from __future__ import annotations

from unittest.mock import Mock, patch

from hermes.adapters.batch_image_tool_adapter import (
    run_batch_image_skill_dry_run,
    run_batch_image_skill_real_run,
)
from hermes.task_protocol import normalize_task, validate_task


def _completed(returncode: int = 0) -> Mock:
    completed = Mock()
    completed.returncode = returncode
    completed.stdout = "ok"
    completed.stderr = ""
    return completed


def run_checks() -> None:
    minimal = normalize_task({"version": "0.6", "user_request": "生成一张图"})
    assert minimal["task_id"].startswith("hermes_")
    assert minimal["output_dir"].startswith("outputs/hermes_runs/")
    assert minimal["run_mode"] == "dry_run"
    assert validate_task(minimal)["ok"] is True

    assert validate_task(normalize_task({"version": "0.6", "user_request": ""}))["ok"] is False
    assert validate_task(normalize_task({"version": "0.6", "user_request": "x", "run_mode": "bad"}))["ok"] is False
    assert validate_task(normalize_task({"version": "0.6", "user_request": "x", "source_images": "bad"}))["ok"] is False
    assert validate_task(normalize_task({"version": "0.6", "user_request": "x", "metadata": "bad"}))["ok"] is False

    with patch("hermes.adapters.batch_image_tool_adapter.subprocess.run", return_value=_completed()) as mocked:
        result = run_batch_image_skill_dry_run("dummy.json", "outputs/hermes_runs/test", provider="apimart")
        assert result["success"] is True
        command = mocked.call_args.args[0]
        assert "--dry-run" in command

    with patch("hermes.adapters.batch_image_tool_adapter.subprocess.run", return_value=_completed()) as mocked:
        result = run_batch_image_skill_real_run("dummy.json", "outputs/hermes_runs/test", provider="apimart")
        assert result["success"] is True
        command = mocked.call_args.args[0]
        assert "--dry-run" not in command


if __name__ == "__main__":
    run_checks()
    print("Hermes V0.6 task protocol checks passed.")

