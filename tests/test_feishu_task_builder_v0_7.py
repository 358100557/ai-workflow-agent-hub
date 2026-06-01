from __future__ import annotations

import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from hermes.cli import main as hermes_cli_main
from hermes.feishu_handler import handle_feishu_text_message
from hermes.feishu_task_builder import build_task_from_feishu_text, save_feishu_task


def run_checks() -> None:
    text = "生成一张高端高尔夫球包广告图，4:5，真实球场，自然光，dry-run"
    task = build_task_from_feishu_text(text)
    assert task["version"] == "0.6"
    assert task["user_request"] == text
    assert task["run_mode"] == "dry_run"
    assert task["source_images"] == []
    assert task["reference_images"] == []
    assert task["assets"] == []
    assert task["metadata"]["created_from"] == "feishu_text"
    assert task["metadata"]["forced_dry_run_by_v0_7"] is True

    real_text = "请 real-run 真实生成，run_mode=real_run，调用 apimart"
    real_task = build_task_from_feishu_text(real_text, metadata={"run_mode": "real_run"})
    assert real_task["user_request"] == real_text
    assert real_task["run_mode"] == "dry_run"
    assert real_task["metadata"]["forced_dry_run_by_v0_7"] is True

    try:
        build_task_from_feishu_text("   ")
    except ValueError:
        pass
    else:
        raise AssertionError("empty Feishu text should fail")

    with TemporaryDirectory() as tmpdir:
        task_path = save_feishu_task(task, inbox_dir=tmpdir)
        saved = json.loads(Path(task_path).read_text(encoding="utf-8"))
        assert saved["user_request"] == text
        assert Path(task_path).name.startswith("feishu_task_")

    fake_run_result = {
        "task_id": "hermes_test_001",
        "run_mode": "dry_run",
        "output_dir": "outputs/hermes_runs/hermes_test_001",
        "result_path": "outputs/hermes_runs/hermes_test_001/result.json",
        "result": {"status": "success"},
    }
    with patch("hermes.feishu_handler.run_task_file", return_value=fake_run_result) as mocked:
        result = handle_feishu_text_message(text)
        assert result["ok"] is True
        assert "dry-run 成功" in result["reply"]
        assert mocked.call_args.kwargs["notify_override"] is False
        task_file = result["task_file"]
        payload = json.loads(Path(task_file).read_text(encoding="utf-8"))
        assert payload["run_mode"] == "dry_run"

    with (
        patch("sys.argv", ["python", "feishu-text", text]),
        patch("hermes.feishu_handler.run_task_file", return_value=fake_run_result) as mocked,
    ):
        assert hermes_cli_main() == 0
        assert mocked.call_args.kwargs["notify_override"] is False


if __name__ == "__main__":
    run_checks()
    print("Hermes V0.7 Feishu text checks passed.")
