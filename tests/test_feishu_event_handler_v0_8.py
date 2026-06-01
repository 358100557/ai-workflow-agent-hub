from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import patch

from hermes.cli import main as hermes_cli_main
from hermes.feishu_event_handler import (
    UNSUPPORTED_REPLY,
    extract_text_from_feishu_event,
    handle_feishu_event,
    handle_feishu_text_message,
)
from hermes.feishu_listener import handle_url_verification


TEXT = "生成一张高端高尔夫球包广告图，4:5，真实球场，自然光，dry-run"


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


def _run_result() -> dict:
    return {
        "task_id": "hermes_v08_test",
        "run_mode": "dry_run",
        "output_dir": "outputs/hermes_runs/hermes_v08_test",
        "result_path": "outputs/hermes_runs/hermes_v08_test/result.json",
        "result": {"status": "success"},
    }


def run_checks() -> None:
    assert extract_text_from_feishu_event(_event()) == TEXT
    assert extract_text_from_feishu_event(_event(message_type="image")) is None
    assert handle_url_verification({"challenge": "abc"}) == {"challenge": "abc"}

    with patch("hermes.feishu_event_handler.run_task_file", return_value=_run_result()) as mocked:
        result = handle_feishu_text_message("请 real-run 真实生成，调用 apimart", event_meta={"chat_id": "mock_chat_id"})
        assert result["ok"] is True
        assert "Hermes V0.8 dry-run 成功" in result["reply_text"]
        assert mocked.call_args.kwargs["notify_override"] is False
        payload = json.loads(Path(result["task_file"]).read_text(encoding="utf-8"))
        assert payload["run_mode"] == "dry_run"
        assert payload["metadata"]["forced_dry_run_by_v0_8"] is True

    with patch("hermes.feishu_event_handler.run_task_file", return_value=_run_result()):
        result = handle_feishu_event(_event())
        assert result["ok"] is True
        assert "task_id: hermes_v08_test" in result["reply_text"]

    with patch("hermes.feishu_event_handler.run_task_file", side_effect=RuntimeError("boom")):
        result = handle_feishu_event(_event())
        assert result["ok"] is False
        assert "Hermes V0.8 dry-run 失败" in result["reply_text"]
        assert "boom" in result["reply_text"]

    result = handle_feishu_event(_event(message_type="image"))
    assert result["unsupported"] is True
    assert result["reply_text"] == UNSUPPORTED_REPLY

    with (
        patch("sys.argv", ["python", "feishu-event-mock", TEXT]),
        patch("hermes.feishu_event_handler.run_task_file", return_value=_run_result()) as mocked,
    ):
        assert hermes_cli_main() == 0
        assert mocked.call_args.kwargs["notify_override"] is False


if __name__ == "__main__":
    run_checks()
    print("Hermes V0.8 Feishu event checks passed.")

