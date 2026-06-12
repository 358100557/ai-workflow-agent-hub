from __future__ import annotations

import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from hermes.cli import main as hermes_cli_main
from hermes.feishu_event_handler import (
    UNSUPPORTED_REPLY,
    extract_text_from_feishu_event,
    handle_feishu_event,
    handle_feishu_text_message,
)
from hermes.feishu_task_builder import build_task_from_feishu_text, save_feishu_task
from hermes.feishu_listener import handle_url_verification


TEXT = "生成一张虚构新能源高级汽车的户外商业广告图，16:9，城市近郊公路，自然光，科技感，高级品牌海报风格，不出现真实汽车品牌、不出现真实 LOGO。"


def _event(text: str = TEXT, message_type: str = "text") -> dict:
    return {
        "schema": "2.0",
        "header": {"event_type": "im.message.receive_v1"},
        "event": {
            "sender": {"sender_id": {"open_id": "mock_open_id"}},
            "message": {
                "message_id": "mock_message_id",
                "chat_id": "mock_chat_id",
                "message_type": message_type,
                "content": json.dumps({"text": text}, ensure_ascii=False),
            },
        },
    }


def run_checks() -> None:
    assert extract_text_from_feishu_event(_event()) == TEXT
    assert extract_text_from_feishu_event(_event(message_type="image")) is None
    assert handle_url_verification({"challenge": "abc"}) == {"challenge": "abc"}

    with TemporaryDirectory() as tmpdir:
        def fake_save_handler(task: dict) -> str:
            task["task_id"] = "hermes_v08_test"
            task["output_dir"] = str(Path(tmpdir) / "handler_run")
            return save_feishu_task(task, inbox_dir=tmpdir)

        with (
            patch("hermes.feishu_event_handler.save_feishu_task", side_effect=fake_save_handler),
            patch("hermes.feishu_event_handler._copy_to", return_value=str(Path(tmpdir) / "copied.json")),
        ):
            result = handle_feishu_text_message("请 real-run 真实生成，调用 apimart", event_meta={"chat_id": "mock_chat_id"})
        assert result["ok"] is True
        assert result["status"] == "waiting_approval"
        assert result["requires_approval"] is True
        assert result["real_run_allowed"] is False
        assert "等待人工确认" in result["reply_text"]
        assert "Preview: generated" in result["reply_text"]
        assert "Confirmation required: yes" in result["reply_text"]
        assert "task_file" not in result["reply_text"]
        assert "output_dir" not in result["reply_text"]
        payload = json.loads(Path(result["task_file"]).read_text(encoding="utf-8"))
        assert payload["run_mode"] == "dry_run"
        assert payload["status"] == "waiting_approval"
        assert payload["review_state"] == "preview_generated"
        assert payload["requires_approval"] is True
        assert payload["real_run_allowed"] is False
        assert payload["metadata"]["forced_dry_run_by_v0_8"] is True
        assert payload["metadata"]["forced_waiting_approval_by_phase_17a"] is True

    with TemporaryDirectory() as tmpdir:
        def fake_save_event(task: dict) -> str:
            task["task_id"] = "hermes_v08_event"
            task["output_dir"] = str(Path(tmpdir) / "event_run")
            return save_feishu_task(task, inbox_dir=tmpdir)

        with (
            patch("hermes.feishu_event_handler.save_feishu_task", side_effect=fake_save_event),
            patch("hermes.feishu_event_handler._copy_to", return_value=str(Path(tmpdir) / "copied.json")),
        ):
            result = handle_feishu_event(_event())
        assert result["ok"] is True
        assert "Task ID: hermes_v08_event" in result["reply_text"]
        assert "Preview: generated" in result["reply_text"]

    with patch("hermes.feishu_event_handler.save_feishu_task", side_effect=RuntimeError("boom token=abc")):
        result = handle_feishu_event(_event())
        assert result["ok"] is False
        assert "任务执行失败" in result["reply_text"]
        assert "boom" not in result["reply_text"]
        assert "token" not in result["reply_text"]

    result = handle_feishu_event(_event(message_type="image"))
    assert result["unsupported"] is True
    assert result["reply_text"] == UNSUPPORTED_REPLY

    with (
        patch("sys.argv", ["python", "feishu-event-mock", TEXT]),
        patch(
            "hermes.feishu_event_handler.handle_feishu_event",
            return_value={"ok": True, "reply_text": "任务已创建，等待人工确认"},
        ),
    ):
        assert hermes_cli_main() == 0


if __name__ == "__main__":
    run_checks()
    print("Hermes V0.8 Feishu event checks passed.")
