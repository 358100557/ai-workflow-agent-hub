from __future__ import annotations

import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from hermes.cli import main as hermes_cli_main
from hermes.feishu_handler import handle_feishu_text_message
from hermes.feishu_task_builder import build_task_from_feishu_text, save_feishu_task
from hermes.notify.feishu_reply import (
    format_feishu_failed_summary_message,
    format_feishu_success_summary_message,
    format_feishu_waiting_approval_message,
)


TEXT = "生成一张虚构新能源高级汽车的户外商业广告图，16:9，城市近郊公路，自然光，科技感，高级品牌海报风格，不出现真实汽车品牌、不出现真实 LOGO。"


def run_checks() -> None:
    text = TEXT
    task = build_task_from_feishu_text(text)
    assert task["version"] == "0.6"
    assert task["user_request"] == text
    assert task["source"] == "feishu"
    assert task["status"] == "waiting_approval"
    assert task["execution_mode"] == "waiting_approval"
    assert task["requires_approval"] is True
    assert task["approval_status"] == "pending"
    assert task["real_run_allowed"] is False
    assert task["run_mode"] == "dry_run"
    assert task["aspect_ratio"] == "16:9"
    assert task["source_images"] == []
    assert task["reference_images"] == []
    assert task["assets"] == []
    assert task["metadata"]["created_from"] == "feishu_text"
    assert task["metadata"]["forced_dry_run_by_v0_7"] is True
    assert task["metadata"]["forced_waiting_approval_by_phase_17a"] is True

    real_text = "请 real-run 真实生成，run_mode=real_run，调用 apimart"
    real_task = build_task_from_feishu_text(real_text, metadata={"run_mode": "real_run"})
    assert real_task["user_request"] == real_text
    assert real_task["run_mode"] == "dry_run"
    assert real_task["status"] == "waiting_approval"
    assert real_task["requires_approval"] is True
    assert real_task["real_run_allowed"] is False
    assert real_task["metadata"]["forced_dry_run_by_v0_7"] is True

    try:
        build_task_from_feishu_text("   ")
    except ValueError:
        pass
    else:
        raise AssertionError("empty Feishu text should fail")

    with TemporaryDirectory() as tmpdir:
        task_for_save = dict(task)
        task_for_save["output_dir"] = str(Path(tmpdir) / "run")
        task_path = save_feishu_task(task_for_save, inbox_dir=tmpdir)
        saved = json.loads(Path(task_path).read_text(encoding="utf-8"))
        assert saved["user_request"] == text
        assert saved["status"] == "waiting_approval"
        assert saved["requires_approval"] is True
        assert saved["real_run_allowed"] is False
        assert saved["review_state"] == "preview_generated"
        assert saved["preview_display"]["requires_manual_gate"] is True
        assert saved["apply_preview"]["status"] == "waiting_approval"
        assert saved["apply_preview"]["review_state"] == "preview_generated"
        assert Path(task_path).name.startswith("feishu_task_")
        run_dir = Path(saved["output_dir"])
        assert (run_dir / "task.json").is_file()
        assert (run_dir / "execution_plan.json").is_file()
        assert (run_dir / "skill_task.json").is_file()
        assert (run_dir / "apply_preview.json").is_file()
        assert (run_dir / "apply_preview_display.json").is_file()
        assert (run_dir / "manual_gate_preview.json").is_file()
        plan = json.loads((run_dir / "execution_plan.json").read_text(encoding="utf-8"))
        assert plan["status"] == "waiting_approval"
        assert plan["approval_status"] == "pending"
        assert plan["review_state"] == "preview_generated"
        assert plan["real_run_allowed"] is False
        assert any(step["status"] == "waiting_approval" for step in plan["steps"])

    waiting_reply = format_feishu_waiting_approval_message({"task_id": "demo_task_001"})
    assert "等待人工确认" in waiting_reply
    assert "Task ID: demo_task_001" in waiting_reply
    assert "Console" in waiting_reply
    assert "outputs/" not in waiting_reply
    success_reply = format_feishu_success_summary_message("demo_task_001")
    failed_reply = format_feishu_failed_summary_message("demo_task_001", "Traceback token=abc E:\\secret")
    forbidden = ("token", "secret", "Traceback", "E:\\", "outputs/")
    assert not any(item in success_reply for item in forbidden)
    assert not any(item in failed_reply for item in forbidden)

    with TemporaryDirectory() as tmpdir:
        task_for_handler = build_task_from_feishu_text(text)
        task_for_handler["task_id"] = "hermes_test_001"
        task_for_handler["output_dir"] = str(Path(tmpdir) / "handler_run")
        task_file = save_feishu_task(task_for_handler, inbox_dir=tmpdir)
        with (
            patch("hermes.feishu_handler.save_feishu_task", return_value=task_file),
            patch("hermes.feishu_handler._copy_to", return_value=str(Path(tmpdir) / "copied.json")),
        ):
            result = handle_feishu_text_message(text)
        assert result["ok"] is True
        assert result["status"] == "waiting_approval"
        assert result["requires_approval"] is True
        assert result["real_run_allowed"] is False
        assert "等待人工确认" in result["reply"]
        assert "Preview: generated" in result["reply"]
        assert "Confirmation required: yes" in result["reply"]
        assert "task_file" not in result["reply"]
        assert "output_dir" not in result["reply"]
        task_file = result["task_file"]
        payload = json.loads(Path(task_file).read_text(encoding="utf-8"))
        assert payload["run_mode"] == "dry_run"
        assert payload["status"] == "waiting_approval"
        assert payload["review_state"] == "preview_generated"

    with (
        patch("sys.argv", ["python", "feishu-text", text]),
        patch(
            "hermes.feishu_handler.handle_feishu_text_message",
            return_value={
                "ok": True,
                "task_file": "tasks/feishu_inbox/demo.json",
                "reply": "任务已创建，等待人工确认",
            },
        ),
    ):
        assert hermes_cli_main() == 0


if __name__ == "__main__":
    run_checks()
    print("Hermes V0.7 Feishu text checks passed.")
