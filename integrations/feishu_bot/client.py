from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import requests


WORKSPACE_ROOT = Path(__file__).resolve().parents[2]

TOKEN_URL = "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal"
MESSAGE_URL = "https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=chat_id"


def _resolve_config_path(config_path: str | Path) -> Path:
    path = Path(config_path)
    if path.is_absolute():
        return path
    return WORKSPACE_ROOT / path


def _print_api_failure(title: str, response: requests.Response, data: dict[str, Any]) -> None:
    print(title)
    print(f"code: {data.get('code', response.status_code)}")
    print(f"msg: {data.get('msg', 'request failed')}")
    print("full response:")
    print(json.dumps(data, ensure_ascii=False, indent=2))


def load_feishu_config(config_path: str | Path = "config.json") -> dict[str, str]:
    resolved_path = _resolve_config_path(config_path)
    if not resolved_path.exists():
        raise FileNotFoundError(
            f"找不到配置文件: {resolved_path}。请确认根目录 config.json 存在，并已配置 feishu.app_id / feishu.app_secret / feishu.chat_id。"
        )

    try:
        config = json.loads(resolved_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise ValueError(f"config.json 解析失败: {exc}") from exc

    if not isinstance(config, dict):
        raise ValueError("config.json 顶层必须是 JSON object。")

    feishu = config.get("feishu")
    if not isinstance(feishu, dict):
        raise ValueError("config.json 缺少 feishu 配置字段。")

    result = {
        "app_id": str(feishu.get("app_id") or "").strip(),
        "app_secret": str(feishu.get("app_secret") or "").strip(),
        "chat_id": str(feishu.get("chat_id") or "").strip(),
    }
    missing = [key for key, value in result.items() if not value]
    if missing:
        raise ValueError(f"config.json 中 feishu.{', feishu.'.join(missing)} 不能为空。")

    return result


def mask_secret(secret: str) -> str:
    value = str(secret or "")
    if len(value) <= 6:
        return "***"
    return f"{value[:3]}***{value[-3:]}"


def get_tenant_access_token(app_id: str, app_secret: str) -> str:
    response = requests.post(
        TOKEN_URL,
        json={"app_id": app_id, "app_secret": app_secret},
        timeout=30,
    )
    try:
        data = response.json()
    except ValueError:
        data = {"raw_text": response.text}

    if not response.ok or data.get("code", 0) != 0:
        _print_api_failure("获取 tenant_access_token 失败", response, data)
        raise RuntimeError("获取 tenant_access_token 失败")

    token = str(data.get("tenant_access_token") or "").strip()
    if not token:
        print("获取 tenant_access_token 失败")
        print("code: 0")
        print("msg: tenant_access_token 为空")
        print("full response:")
        print(json.dumps(data, ensure_ascii=False, indent=2))
        raise RuntimeError("tenant_access_token 为空")

    return token


def send_feishu_text(
    text: str,
    config_path: str | Path = "config.json",
    verbose: bool = True,
) -> dict[str, Any]:
    config = load_feishu_config(config_path)
    if verbose:
        print(f"config.json: {_resolve_config_path(config_path)}")
        print(f"app_id: {config['app_id']}")
        print(f"app_secret: {mask_secret(config['app_secret'])}")
        print(f"chat_id: {config['chat_id']}")

    token = get_tenant_access_token(config["app_id"], config["app_secret"])
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json; charset=utf-8",
    }
    payload = {
        "receive_id": config["chat_id"],
        "msg_type": "text",
        "content": json.dumps({"text": text}, ensure_ascii=False),
    }
    response = requests.post(MESSAGE_URL, headers=headers, json=payload, timeout=30)
    try:
        data = response.json()
    except ValueError:
        data = {"raw_text": response.text}

    if not response.ok or data.get("code", 0) != 0:
        _print_api_failure("发送飞书消息失败", response, data)
        raise RuntimeError("发送飞书消息失败")

    if verbose:
        print("发送飞书消息成功")
        print(json.dumps(data, ensure_ascii=False, indent=2))
    return data


def format_task_update(
    task_id: str,
    status: str,
    message: str = "",
    extra: str | dict[str, Any] | None = None,
) -> str:
    task_id = str(task_id or "").strip()
    status = str(status or "").strip()
    if not task_id:
        raise ValueError("task_id 不能为空。")
    if not status:
        raise ValueError("status 不能为空。")

    lines = [
        "【AI任务通知】",
        f"任务ID：{task_id}",
        f"状态：{status}",
    ]
    if message:
        lines.append(f"说明：{message}")

    if isinstance(extra, dict) and extra:
        lines.append("额外信息：")
        for key, value in extra.items():
            lines.append(f"{key}: {value}")
    elif extra:
        lines.append(f"额外信息：{extra}")

    return "\n".join(lines)


def send_task_update(
    task_id: str,
    status: str,
    message: str = "",
    extra: str | dict[str, Any] | None = None,
    config_path: str | Path = "config.json",
    verbose: bool = True,
) -> dict[str, Any]:
    text = format_task_update(task_id=task_id, status=status, message=message, extra=extra)
    return send_feishu_text(text, config_path=config_path, verbose=verbose)
