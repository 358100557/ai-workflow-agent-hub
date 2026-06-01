from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

import requests

from integrations.feishu_bot.client import get_tenant_access_token, load_feishu_config, send_feishu_text as send_configured_chat_text


MESSAGE_URL_BASE = "https://open.feishu.cn/open-apis/im/v1/messages"


def _load_app_credentials() -> tuple[str, str, str]:
    app_id = os.getenv("FEISHU_APP_ID", "").strip()
    app_secret = os.getenv("FEISHU_APP_SECRET", "").strip()
    chat_id = os.getenv("FEISHU_CHAT_ID", "").strip()
    if app_id and app_secret:
        return app_id, app_secret, chat_id

    config = load_feishu_config("config.json")
    return config["app_id"], config["app_secret"], config.get("chat_id", "")


def send_feishu_text(chat_id: str | None = None, open_id: str | None = None, text: str = "") -> dict[str, Any]:
    text = str(text or "").strip()
    if not text:
        raise ValueError("text 不能为空。")

    chat_id = str(chat_id or "").strip()
    open_id = str(open_id or "").strip()
    if not chat_id and not open_id:
        return send_configured_chat_text(text, verbose=False)

    try:
        app_id, app_secret, _default_chat_id = _load_app_credentials()
    except Exception as exc:
        raise RuntimeError(f"飞书配置不可用，无法发送回复: {exc}") from exc

    receive_id_type = "chat_id" if chat_id else "open_id"
    receive_id = chat_id or open_id
    token = get_tenant_access_token(app_id, app_secret)
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json; charset=utf-8",
    }
    payload = {
        "receive_id": receive_id,
        "msg_type": "text",
        "content": json.dumps({"text": text}, ensure_ascii=False),
    }
    response = requests.post(
        f"{MESSAGE_URL_BASE}?receive_id_type={receive_id_type}",
        headers=headers,
        json=payload,
        timeout=30,
    )
    try:
        data = response.json()
    except ValueError:
        data = {"raw_text": response.text}
    if not response.ok or data.get("code", 0) != 0:
        raise RuntimeError(
            "飞书回复发送失败: "
            f"code={data.get('code', response.status_code)}, "
            f"msg={data.get('msg', 'request failed')}, "
            f"response={json.dumps(data, ensure_ascii=False)}"
        )
    return data

