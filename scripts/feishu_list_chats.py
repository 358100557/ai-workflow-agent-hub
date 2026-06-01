from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import requests


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
CONFIG_PATH = WORKSPACE_ROOT / "config.json"

TOKEN_URL = "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal"
CHAT_LIST_URL = "https://open.feishu.cn/open-apis/im/v1/chats"


def _mask_secret(secret: str) -> str:
    value = str(secret or "")
    if len(value) <= 6:
        return "***"
    return f"{value[:3]}***{value[-3:]}"


def _load_config() -> dict[str, Any]:
    if not CONFIG_PATH.exists():
        print("找不到 config.json。请先把 config.json.example 复制为 config.json，再填写 feishu.app_id / feishu.app_secret。")
        raise SystemExit(2)
    try:
        return json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        print(f"config.json 解析失败: {exc}")
        raise SystemExit(2)


def _require_feishu_config(config: dict[str, Any]) -> tuple[str, str]:
    feishu = config.get("feishu") or {}
    app_id = str(feishu.get("app_id") or "").strip()
    app_secret = str(feishu.get("app_secret") or "").strip()
    if not app_id or not app_secret:
        print("config.json 中 feishu.app_id 或 feishu.app_secret 为空。")
        raise SystemExit(2)
    return app_id, app_secret


def _request_json(method: str, url: str, **kwargs: Any) -> dict[str, Any]:
    response = requests.request(method, url, timeout=30, **kwargs)
    try:
        payload = response.json()
    except ValueError:
        payload = {"raw_text": response.text}
    if not response.ok:
        code = payload.get("code", response.status_code)
        msg = payload.get("msg", "request failed")
        print(f"request failed: {url}")
        print(f"code: {code}")
        print(f"msg: {msg}")
        print("full response:")
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        raise SystemExit(1)
    return payload


def _get_tenant_access_token(app_id: str, app_secret: str) -> str:
    payload = {"app_id": app_id, "app_secret": app_secret}
    response = requests.post(TOKEN_URL, json=payload, timeout=30)
    try:
        data = response.json()
    except ValueError:
        data = {"raw_text": response.text}
    if not response.ok or data.get("code", 0) != 0:
        print("获取 tenant_access_token 失败")
        print(f"code: {data.get('code', response.status_code)}")
        print(f"msg: {data.get('msg', 'request failed')}")
        print("full response:")
        print(json.dumps(data, ensure_ascii=False, indent=2))
        raise SystemExit(1)
    token = str(data.get("tenant_access_token") or "").strip()
    if not token:
        print("tenant_access_token 为空")
        raise SystemExit(1)
    return token


def _iter_chats(token: str) -> list[dict[str, Any]]:
    headers = {"Authorization": f"Bearer {token}"}
    params = {"chat_mode": "group", "page_size": 100}
    chats: list[dict[str, Any]] = []
    page_token = ""

    while True:
        if page_token:
            params["page_token"] = page_token
        elif "page_token" in params:
            params.pop("page_token", None)
        response = requests.get(CHAT_LIST_URL, headers=headers, params=params, timeout=30)
        try:
            data = response.json()
        except ValueError:
            data = {"raw_text": response.text}
        if not response.ok or data.get("code", 0) != 0:
            print("获取群列表失败")
            print(f"code: {data.get('code', response.status_code)}")
            print(f"msg: {data.get('msg', 'request failed')}")
            print("full response:")
            print(json.dumps(data, ensure_ascii=False, indent=2))
            raise SystemExit(1)

        payload = data.get("data") or {}
        items = payload.get("items") or payload.get("chats") or []
        for item in items:
            if isinstance(item, dict):
                chats.append(item)

        page_token = str(payload.get("page_token") or payload.get("next_page_token") or "").strip()
        if not page_token:
            break

    return chats


def main() -> int:
    config = _load_config()
    app_id, app_secret = _require_feishu_config(config)

    print(f"config.json: {CONFIG_PATH}")
    print(f"app_id: {app_id}")
    print(f"app_secret: {_mask_secret(app_secret)}")

    token = _get_tenant_access_token(app_id, app_secret)
    chats = _iter_chats(token)

    if not chats:
        print("未查询到机器人已加入的群。")
        return 0

    recommended_chat_id = ""
    for chat in chats:
        name = str(chat.get("name") or chat.get("chat_name") or "").strip()
        chat_id = str(chat.get("chat_id") or chat.get("id") or "").strip()
        description = str(chat.get("description") or chat.get("desc") or "").strip()
        if not chat_id and not name:
            continue
        print(f"- name: {name}")
        print(f"  chat_id: {chat_id}")
        if description:
            print(f"  description: {description}")
        if "AI任务" in name and not recommended_chat_id:
            recommended_chat_id = chat_id
            print(f"  推荐使用的 chat_id: {chat_id}")

    if recommended_chat_id:
        print(f"推荐使用的 chat_id: {recommended_chat_id}")
    else:
        print("未找到群名包含 AI任务 的群，请从上面的 chat_id 中手动选择。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
