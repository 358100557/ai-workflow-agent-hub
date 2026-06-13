from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import re
import tempfile
import threading
import time
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
ENV_FILE_PATH = WORKSPACE_ROOT / ".env.local"
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8787
WEBHOOK_PATH = "/feishu/webhook"
HEALTH_PATH = "/health"
MAX_BODY_BYTES = 1024 * 1024
TEXT_SUMMARY_LIMIT = 160
FEISHU_ENCRYPT_KEY_ENV = "FEISHU_ENCRYPT_KEY"
FEISHU_VERIFICATION_TOKEN_ENV = "FEISHU_VERIFICATION_TOKEN"
FEISHU_CONFIG_KEYS = {FEISHU_ENCRYPT_KEY_ENV, FEISHU_VERIFICATION_TOKEN_ENV}
_ENV_FILE_PATH_OVERRIDE: Path | None = None

SENSITIVE_KEY_NAMES = {
    "authorization",
    "app_secret",
    "chat_id",
    "encrypt_key",
    "headers",
    "open_id",
    "receive_id",
    "secret",
    "tenant_access_token",
    "token",
    "union_id",
    "user_id",
}

SENSITIVE_TEXT_PATTERNS = [
    re.compile(r"(?i)\b(bearer)\s+[A-Za-z0-9._~+/=-]+"),
    re.compile(
        r"(?i)\b(token|secret|authorization|app_secret|tenant_access_token|chat_id|open_id|union_id|user_id)\s*[:=]\s*[^,\s;]+"
    ),
    re.compile(r"(?i)\b[A-Z]:\\[^\s]+"),
    re.compile(r"(?i)/(users|home|var|tmp)/[^\s]+"),
]


class FeishuWebhookError(Exception):
    def __init__(self, safe_code: str, status: int = 400) -> None:
        super().__init__(safe_code)
        self.safe_code = safe_code
        self.status = status


def _gf_mul(left: int, right: int) -> int:
    result = 0
    while right:
        if right & 1:
            result ^= left
        left <<= 1
        if left & 0x100:
            left ^= 0x11B
        right >>= 1
    return result & 0xFF


def _gf_pow(value: int, power: int) -> int:
    result = 1
    while power:
        if power & 1:
            result = _gf_mul(result, value)
        value = _gf_mul(value, value)
        power >>= 1
    return result


def _rotl8(value: int, shift: int) -> int:
    return ((value << shift) | (value >> (8 - shift))) & 0xFF


def _build_aes_sboxes() -> tuple[list[int], list[int]]:
    sbox: list[int] = []
    inverse_sbox = [0] * 256
    for value in range(256):
        inverse = 0 if value == 0 else _gf_pow(value, 254)
        transformed = inverse ^ _rotl8(inverse, 1) ^ _rotl8(inverse, 2) ^ _rotl8(inverse, 3) ^ _rotl8(inverse, 4) ^ 0x63
        sbox.append(transformed)
        inverse_sbox[transformed] = value
    return sbox, inverse_sbox


AES_SBOX, AES_INV_SBOX = _build_aes_sboxes()


def _xor_bytes(left: bytes, right: bytes) -> bytes:
    return bytes(left_item ^ right_item for left_item, right_item in zip(left, right))


def _sub_word(word: list[int]) -> list[int]:
    return [AES_SBOX[item] for item in word]


def _rot_word(word: list[int]) -> list[int]:
    return word[1:] + word[:1]


def _aes_key_schedule(key: bytes) -> list[int]:
    if len(key) != 32:
        raise FeishuWebhookError("invalid_encrypt_key")

    nk = 8
    nb = 4
    nr = 14
    words = [list(key[index : index + 4]) for index in range(0, len(key), 4)]
    rcon = [0] * (nb * (nr + 1))
    rcon[1] = 1
    for index in range(2, len(rcon)):
        rcon[index] = _gf_mul(rcon[index - 1], 2)

    for index in range(nk, nb * (nr + 1)):
        temp = words[index - 1][:]
        if index % nk == 0:
            temp = _sub_word(_rot_word(temp))
            temp[0] ^= rcon[index // nk]
        elif index % nk == 4:
            temp = _sub_word(temp)
        words.append([words[index - nk][offset] ^ temp[offset] for offset in range(4)])

    return [byte for word in words for byte in word]


def _aes_add_round_key(state: list[int], round_keys: list[int], round_index: int) -> None:
    offset = round_index * 16
    for index in range(16):
        state[index] ^= round_keys[offset + index]


def _aes_sub_bytes(state: list[int]) -> None:
    for index, item in enumerate(state):
        state[index] = AES_SBOX[item]


def _aes_inv_sub_bytes(state: list[int]) -> None:
    for index, item in enumerate(state):
        state[index] = AES_INV_SBOX[item]


def _aes_shift_rows(state: list[int]) -> None:
    for row_index in range(1, 4):
        row = [state[4 * column_index + row_index] for column_index in range(4)]
        for column_index in range(4):
            state[4 * column_index + row_index] = row[(column_index + row_index) % 4]


def _aes_inv_shift_rows(state: list[int]) -> None:
    for row_index in range(1, 4):
        row = [state[4 * column_index + row_index] for column_index in range(4)]
        for column_index in range(4):
            state[4 * column_index + row_index] = row[(column_index - row_index) % 4]


def _aes_mix_columns(state: list[int]) -> None:
    for column_index in range(4):
        offset = 4 * column_index
        a0, a1, a2, a3 = state[offset : offset + 4]
        state[offset] = _gf_mul(a0, 2) ^ _gf_mul(a1, 3) ^ a2 ^ a3
        state[offset + 1] = a0 ^ _gf_mul(a1, 2) ^ _gf_mul(a2, 3) ^ a3
        state[offset + 2] = a0 ^ a1 ^ _gf_mul(a2, 2) ^ _gf_mul(a3, 3)
        state[offset + 3] = _gf_mul(a0, 3) ^ a1 ^ a2 ^ _gf_mul(a3, 2)


def _aes_inv_mix_columns(state: list[int]) -> None:
    for column_index in range(4):
        offset = 4 * column_index
        a0, a1, a2, a3 = state[offset : offset + 4]
        state[offset] = _gf_mul(a0, 14) ^ _gf_mul(a1, 11) ^ _gf_mul(a2, 13) ^ _gf_mul(a3, 9)
        state[offset + 1] = _gf_mul(a0, 9) ^ _gf_mul(a1, 14) ^ _gf_mul(a2, 11) ^ _gf_mul(a3, 13)
        state[offset + 2] = _gf_mul(a0, 13) ^ _gf_mul(a1, 9) ^ _gf_mul(a2, 14) ^ _gf_mul(a3, 11)
        state[offset + 3] = _gf_mul(a0, 11) ^ _gf_mul(a1, 13) ^ _gf_mul(a2, 9) ^ _gf_mul(a3, 14)


def _aes_encrypt_block(block: bytes, round_keys: list[int]) -> bytes:
    state = list(block)
    _aes_add_round_key(state, round_keys, 0)
    for round_index in range(1, 14):
        _aes_sub_bytes(state)
        _aes_shift_rows(state)
        _aes_mix_columns(state)
        _aes_add_round_key(state, round_keys, round_index)
    _aes_sub_bytes(state)
    _aes_shift_rows(state)
    _aes_add_round_key(state, round_keys, 14)
    return bytes(state)


def _aes_decrypt_block(block: bytes, round_keys: list[int]) -> bytes:
    state = list(block)
    _aes_add_round_key(state, round_keys, 14)
    for round_index in range(13, 0, -1):
        _aes_inv_shift_rows(state)
        _aes_inv_sub_bytes(state)
        _aes_add_round_key(state, round_keys, round_index)
        _aes_inv_mix_columns(state)
    _aes_inv_shift_rows(state)
    _aes_inv_sub_bytes(state)
    _aes_add_round_key(state, round_keys, 0)
    return bytes(state)


def _pkcs7_pad(value: bytes) -> bytes:
    pad_length = 16 - (len(value) % 16)
    return value + bytes([pad_length] * pad_length)


def _pkcs7_unpad(value: bytes) -> bytes:
    if not value:
        raise FeishuWebhookError("decrypt_failed")
    pad_length = value[-1]
    if pad_length < 1 or pad_length > 16:
        raise FeishuWebhookError("decrypt_failed")
    if value[-pad_length:] != bytes([pad_length] * pad_length):
        raise FeishuWebhookError("decrypt_failed")
    return value[:-pad_length]


def _aes_256_cbc_decrypt(ciphertext: bytes, key: bytes, iv: bytes) -> bytes:
    if len(iv) != 16 or len(ciphertext) % 16 != 0:
        raise FeishuWebhookError("decrypt_failed")
    round_keys = _aes_key_schedule(key)
    previous = iv
    plaintext = bytearray()
    for offset in range(0, len(ciphertext), 16):
        block = ciphertext[offset : offset + 16]
        plaintext.extend(_xor_bytes(_aes_decrypt_block(block, round_keys), previous))
        previous = block
    return _pkcs7_unpad(bytes(plaintext))


def _aes_256_cbc_encrypt(plaintext: bytes, key: bytes, iv: bytes) -> bytes:
    if len(iv) != 16:
        raise FeishuWebhookError("encrypt_failed")
    round_keys = _aes_key_schedule(key)
    previous = iv
    ciphertext = bytearray()
    padded = _pkcs7_pad(plaintext)
    for offset in range(0, len(padded), 16):
        block = padded[offset : offset + 16]
        encrypted_block = _aes_encrypt_block(_xor_bytes(block, previous), round_keys)
        ciphertext.extend(encrypted_block)
        previous = encrypted_block
    return bytes(ciphertext)


def _json_bytes(payload: dict[str, Any]) -> bytes:
    return json.dumps(payload, ensure_ascii=False, sort_keys=True).encode("utf-8")


def _challenge_json_bytes(challenge: Any) -> bytes:
    return json.dumps({"challenge": str(challenge)}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def _redact_text(value: Any, limit: int = TEXT_SUMMARY_LIMIT) -> str:
    text = str(value or "").replace("\r", " ").replace("\n", " ").strip()
    for pattern in SENSITIVE_TEXT_PATTERNS:
        text = pattern.sub("[redacted]", text)
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) > limit:
        return f"{text[:limit]}..."
    return text


def _sanitize_object(value: Any) -> Any:
    if isinstance(value, dict):
        safe: dict[str, Any] = {}
        for key, item in value.items():
            key_text = str(key)
            lowered = key_text.lower()
            if lowered in SENSITIVE_KEY_NAMES or any(marker in lowered for marker in ("token", "secret", "open_id", "union_id")):
                safe[key_text] = "[redacted]"
            else:
                safe[key_text] = _sanitize_object(item)
        return safe
    if isinstance(value, list):
        return [_sanitize_object(item) for item in value]
    if isinstance(value, str):
        return _redact_text(value, limit=240)
    return value


def _extract_message(payload: dict[str, Any]) -> dict[str, Any]:
    event = payload.get("event") if isinstance(payload.get("event"), dict) else {}
    if isinstance(event.get("message"), dict):
        return event["message"]
    if isinstance(payload.get("message"), dict):
        return payload["message"]
    return {}


def _parse_text_content(content: Any) -> str:
    if isinstance(content, dict):
        return str(content.get("text") or "").strip()

    content_text = str(content or "").strip()
    if not content_text:
        return ""

    try:
        parsed = json.loads(content_text)
    except json.JSONDecodeError:
        return content_text

    if isinstance(parsed, dict):
        return str(parsed.get("text") or "").strip()
    return content_text


def build_safe_event_summary(payload: dict[str, Any]) -> dict[str, str]:
    header = payload.get("header") if isinstance(payload.get("header"), dict) else {}
    message = _extract_message(payload)
    content_text = ""

    if "content" in message:
        content_text = _parse_text_content(message.get("content"))
    elif "text" in message:
        content_text = str(message.get("text") or "").strip()
    elif "text_without_at_bot" in message:
        content_text = str(message.get("text_without_at_bot") or "").strip()

    event_type = str(header.get("event_type") or payload.get("event_type") or payload.get("type") or "unknown").strip()
    message_type = str(message.get("message_type") or message.get("msg_type") or "unknown").strip()
    text_summary = _redact_text(content_text or "[non-text or empty]")

    return {
        "feishu_inbound_received": "yes",
        "event_type": _redact_text(event_type, limit=80) or "unknown",
        "message_type": _redact_text(message_type, limit=80) or "unknown",
        "text_summary": text_summary,
        "real_provider_call": "no",
        "real_image_generated": "no",
        "real_run_entered": "no",
    }


def build_health() -> dict[str, str]:
    return {
        "ok": "yes",
        "service": "phase_20e3a_feishu_inbound_webhook_smoke",
        "webhook_path": WEBHOOK_PATH,
        "real_provider_call": "no",
        "real_image_generated": "no",
        "real_run_entered": "no",
    }


def build_challenge_response(payload: dict[str, Any]) -> dict[str, str] | None:
    challenge = payload.get("challenge")
    if challenge is None:
        return None
    return {"challenge": str(challenge)}


def _current_env_file_path() -> Path:
    return _ENV_FILE_PATH_OVERRIDE or ENV_FILE_PATH


def _strip_env_value(value: str) -> str:
    stripped = value.strip()
    if len(stripped) >= 2 and stripped[0] == stripped[-1] and stripped[0] in {"'", '"'}:
        return stripped[1:-1]
    return stripped


def read_local_env_file(path: Path | None = None) -> tuple[dict[str, str], bool]:
    env_path = path or _current_env_file_path()
    try:
        content = env_path.read_text(encoding="utf-8")
    except FileNotFoundError:
        return {}, False
    except OSError:
        return {}, False

    values: dict[str, str] = {}
    for raw_line in content.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export ") :].strip()
        if "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if key in FEISHU_CONFIG_KEYS:
            values[key] = _strip_env_value(value)
    return values, True


def load_feishu_config(path: Path | None = None) -> dict[str, str]:
    local_values, env_file_loaded = read_local_env_file(path)
    config: dict[str, str] = {"env_file_loaded": "yes" if env_file_loaded else "no"}
    for key in FEISHU_CONFIG_KEYS:
        env_value = str(os.environ.get(key) or "").strip()
        config[key] = env_value or str(local_values.get(key) or "").strip()
    return config


def build_config_summary(config: dict[str, str] | None = None) -> dict[str, str]:
    resolved = config or load_feishu_config()
    return {
        "env_file_loaded": resolved.get("env_file_loaded", "no"),
        "verification_token_configured": "yes" if resolved.get(FEISHU_VERIFICATION_TOKEN_ENV) else "no",
        "encrypt_key_configured": "yes" if resolved.get(FEISHU_ENCRYPT_KEY_ENV) else "no",
    }


def _get_env_value(name: str) -> str:
    return str(load_feishu_config().get(name) or "").strip()


def _extract_verification_token(payload: dict[str, Any]) -> str:
    token = payload.get("token")
    if token:
        return str(token)
    header = payload.get("header") if isinstance(payload.get("header"), dict) else {}
    return str(header.get("token") or "")


def validate_verification_token(payload: dict[str, Any], outer_payload: dict[str, Any] | None = None) -> None:
    expected_token = _get_env_value(FEISHU_VERIFICATION_TOKEN_ENV)
    if not expected_token:
        return

    actual_token = _extract_verification_token(payload)
    if not actual_token and outer_payload is not None:
        actual_token = _extract_verification_token(outer_payload)

    if actual_token != expected_token:
        raise FeishuWebhookError("verification_failed", status=403)


def _feishu_aes_key(encrypt_key: str) -> bytes:
    if not encrypt_key:
        raise FeishuWebhookError("encrypt_key_missing", status=400)
    return hashlib.sha256(encrypt_key.encode("utf-8")).digest()


def decrypt_feishu_encrypt(encrypted_text: Any, encrypt_key: str) -> dict[str, Any]:
    if not isinstance(encrypted_text, str) or not encrypted_text.strip():
        raise FeishuWebhookError("invalid_encrypt_payload", status=400)

    try:
        ciphertext = base64.b64decode(encrypted_text, validate=True)
    except Exception as exc:
        raise FeishuWebhookError("invalid_encrypt_payload", status=400) from exc

    key = _feishu_aes_key(encrypt_key)
    candidates: list[tuple[bytes, bytes]] = []
    if len(ciphertext) >= 16 and len(ciphertext) % 16 == 0:
        candidates.append((key[:16], ciphertext))
    if len(ciphertext) > 16 and (len(ciphertext) - 16) % 16 == 0:
        candidates.append((ciphertext[:16], ciphertext[16:]))

    for iv, body in candidates:
        try:
            decrypted = _aes_256_cbc_decrypt(body, key, iv).decode("utf-8")
            payload = json.loads(decrypted)
        except Exception:
            continue
        if isinstance(payload, dict):
            return payload

    raise FeishuWebhookError("decrypt_failed", status=400)


def encrypt_feishu_payload_for_self_test(payload: dict[str, Any], encrypt_key: str) -> str:
    key = _feishu_aes_key(encrypt_key)
    plaintext = json.dumps(payload, ensure_ascii=False, sort_keys=True).encode("utf-8")
    return base64.b64encode(_aes_256_cbc_encrypt(plaintext, key, key[:16])).decode("ascii")


def resolve_feishu_payload(payload: dict[str, Any]) -> tuple[dict[str, Any], str]:
    if "encrypt" not in payload:
        validate_verification_token(payload)
        return payload, "plain"

    decrypted_payload = decrypt_feishu_encrypt(payload.get("encrypt"), _get_env_value(FEISHU_ENCRYPT_KEY_ENV))
    validate_verification_token(decrypted_payload, outer_payload=payload)
    return decrypted_payload, "encrypted"


class FeishuInboundSmokeHandler(BaseHTTPRequestHandler):
    server_version = "HermesPhase20E3A/1.0"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A003
        return

    def _send_json(self, payload: dict[str, Any], status: int = 200) -> None:
        safe_payload = _sanitize_object(payload)
        body = _json_bytes(safe_payload if isinstance(safe_payload, dict) else {"ok": "no"})
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_challenge_json(self, challenge: Any) -> None:
        body = _challenge_json_bytes(challenge)
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _handle_get(self) -> None:
        if self.path != HEALTH_PATH:
            self._send_json({"ok": "no", "error": "not_found"}, status=404)
            return
        self._send_json(build_health())

    def _handle_post(self) -> None:
        if self.path != WEBHOOK_PATH:
            self._send_json({"ok": "no", "error": "not_found"}, status=404)
            return

        length = int(self.headers.get("Content-Length", "0") or "0")
        if length > MAX_BODY_BYTES:
            self._send_json({"ok": "no", "error": "body_too_large"}, status=413)
            return

        raw_body = self.rfile.read(length).decode("utf-8")
        try:
            payload = json.loads(raw_body or "{}")
        except json.JSONDecodeError:
            self._send_json({"ok": "no", "error": "invalid_json"}, status=400)
            return

        if not isinstance(payload, dict):
            self._send_json({"ok": "no", "error": "invalid_payload"}, status=400)
            return

        try:
            resolved_payload, payload_mode = resolve_feishu_payload(payload)
        except FeishuWebhookError as exc:
            self._send_json({"ok": "no", "error": exc.safe_code}, status=exc.status)
            return

        challenge_response = build_challenge_response(resolved_payload)
        if challenge_response:
            print(
                json.dumps({"challenge_response_json": "yes"}, ensure_ascii=False, sort_keys=True),
                flush=True,
            )
            self._send_challenge_json(challenge_response["challenge"])
            return

        summary = build_safe_event_summary(resolved_payload)
        print(json.dumps(summary, ensure_ascii=False, sort_keys=True), flush=True)
        self._send_json({"ok": "yes", **summary})

    def do_GET(self) -> None:  # noqa: N802
        try:
            self._handle_get()
        except Exception:
            self._send_json({"ok": "no", "error": "internal_error"}, status=500)

    def do_POST(self) -> None:  # noqa: N802
        try:
            self._handle_post()
        except Exception:
            self._send_json({"ok": "no", "error": "internal_error"}, status=500)


def run_server(host: str, port: int) -> int:
    server = ThreadingHTTPServer((host, port), FeishuInboundSmokeHandler)
    startup_summary = {
        **build_config_summary(),
        "real_provider_call": "no",
        "real_image_generated": "no",
        "real_run_entered": "no",
    }
    print(
        json.dumps(startup_summary, ensure_ascii=False, sort_keys=True),
        flush=True,
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print(json.dumps({"shutdown": "yes"}, ensure_ascii=False, sort_keys=True), flush=True)
    finally:
        server.server_close()
    return 0


def _request_json_response(
    host: str, port: int, method: str, path: str, payload: dict[str, Any] | None = None
) -> tuple[int, dict[str, Any], str, str]:
    connection = HTTPConnection(host, port, timeout=5)
    body = None if payload is None else _json_bytes(payload)
    headers = {"Content-Type": "application/json"} if payload is not None else {}
    connection.request(method, path, body=body, headers=headers)
    response = connection.getresponse()
    content_type = str(response.getheader("Content-Type") or "")
    response_body = response.read().decode("utf-8")
    connection.close()
    try:
        parsed = json.loads(response_body or "{}")
    except json.JSONDecodeError:
        parsed = {"__invalid_json__": "yes"}
    return response.status, parsed, content_type, response_body


def _request_json(host: str, port: int, method: str, path: str, payload: dict[str, Any] | None = None) -> tuple[int, dict[str, Any]]:
    status, parsed, _content_type, _response_body = _request_json_response(host, port, method, path, payload)
    return status, parsed


def _is_valid_json_payload(payload: dict[str, Any]) -> bool:
    return "__invalid_json__" not in payload


def _restore_env(original_env: dict[str, str | None]) -> None:
    for key, value in original_env.items():
        if value is None:
            os.environ.pop(key, None)
        else:
            os.environ[key] = value


def run_self_test() -> int:
    global _ENV_FILE_PATH_OVERRIDE

    env_var_encrypt_key = "phase20e3a-env-var-encrypt-key"
    env_var_verification_token = "phase20e3a-env-var-verification-token"
    file_encrypt_key = "phase20e3a-env-file-encrypt-key"
    file_verification_token = "phase20e3a-env-file-verification-token"
    original_env = {
        FEISHU_ENCRYPT_KEY_ENV: os.environ.get(FEISHU_ENCRYPT_KEY_ENV),
        FEISHU_VERIFICATION_TOKEN_ENV: os.environ.get(FEISHU_VERIFICATION_TOKEN_ENV),
    }
    original_env_file_override = _ENV_FILE_PATH_OVERRIDE

    report: dict[str, Any] = {
        "phase": "20E-3A",
        "env_var_priority_check": "no",
        "env_file_loaded_check": "no",
        "missing_env_file_check": "no",
        "sensitive_config_output_check": "no",
        "health_check": "no",
        "plain_challenge_valid_json_check": "no",
        "encrypted_challenge_valid_json_check": "no",
        "challenge_only_field_check": "no",
        "challenge_content_type_check": "no",
        "verification_check": "no",
        "verification_rejection_check": "no",
        "message_event_check": "no",
        "real_provider_call": "no",
        "real_image_generated": "no",
        "real_run_entered": "no",
        "raw_payload_written": "no",
    }

    try:
        with tempfile.TemporaryDirectory() as temp_dir:
            temp_env_path = Path(temp_dir) / ".env.local"
            missing_env_path = Path(temp_dir) / "missing.env.local"
            temp_env_path.write_text(
                "\n".join(
                    [
                        f"{FEISHU_VERIFICATION_TOKEN_ENV}={file_verification_token}",
                        f"{FEISHU_ENCRYPT_KEY_ENV}={file_encrypt_key}",
                    ]
                ),
                encoding="utf-8",
            )

            _ENV_FILE_PATH_OVERRIDE = temp_env_path
            os.environ[FEISHU_ENCRYPT_KEY_ENV] = env_var_encrypt_key
            os.environ[FEISHU_VERIFICATION_TOKEN_ENV] = env_var_verification_token
            priority_config = load_feishu_config()
            report["env_var_priority_check"] = (
                "yes"
                if priority_config.get(FEISHU_ENCRYPT_KEY_ENV) == env_var_encrypt_key
                and priority_config.get(FEISHU_VERIFICATION_TOKEN_ENV) == env_var_verification_token
                and priority_config.get("env_file_loaded") == "yes"
                else "no"
            )

            os.environ.pop(FEISHU_ENCRYPT_KEY_ENV, None)
            os.environ.pop(FEISHU_VERIFICATION_TOKEN_ENV, None)
            file_config = load_feishu_config()
            report["env_file_loaded_check"] = (
                "yes"
                if file_config.get(FEISHU_ENCRYPT_KEY_ENV) == file_encrypt_key
                and file_config.get(FEISHU_VERIFICATION_TOKEN_ENV) == file_verification_token
                and file_config.get("env_file_loaded") == "yes"
                else "no"
            )

            missing_config = load_feishu_config(missing_env_path)
            report["missing_env_file_check"] = (
                "yes"
                if missing_config.get("env_file_loaded") == "no"
                and not missing_config.get(FEISHU_ENCRYPT_KEY_ENV)
                and not missing_config.get(FEISHU_VERIFICATION_TOKEN_ENV)
                else "no"
            )

            safe_config_output = json.dumps(
                {
                    "file": build_config_summary(file_config),
                    "priority": build_config_summary(priority_config),
                },
                ensure_ascii=False,
                sort_keys=True,
            )
            sensitive_values = [
                env_var_encrypt_key,
                env_var_verification_token,
                file_encrypt_key,
                file_verification_token,
            ]
            report["sensitive_config_output_check"] = (
                "yes" if not any(value in safe_config_output for value in sensitive_values) else "no"
            )

            server = ThreadingHTTPServer((DEFAULT_HOST, 0), FeishuInboundSmokeHandler)
            host, port = server.server_address
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            time.sleep(0.05)

            try:
                health_status, health_payload = _request_json(host, port, "GET", HEALTH_PATH)
                report["health_check"] = "yes" if health_status == 200 and health_payload.get("ok") == "yes" else "no"

                challenge_status, challenge_payload, challenge_content_type, _challenge_body = _request_json_response(
                    host,
                    port,
                    "POST",
                    WEBHOOK_PATH,
                    {
                        "type": "url_verification",
                        "token": file_verification_token,
                        "challenge": "phase20e3a_plain_challenge",
                    },
                )
                plain_challenge_ok = (
                    challenge_status == 200
                    and _is_valid_json_payload(challenge_payload)
                    and challenge_payload.get("challenge") == "phase20e3a_plain_challenge"
                )
                report["plain_challenge_valid_json_check"] = "yes" if plain_challenge_ok else "no"
                report["verification_check"] = "yes" if plain_challenge_ok else "no"

                plain_only_challenge = set(challenge_payload.keys()) == {"challenge"}
                plain_content_type_ok = challenge_content_type.lower() == "application/json; charset=utf-8"

                encrypted_challenge = encrypt_feishu_payload_for_self_test(
                    {
                        "type": "url_verification",
                        "token": file_verification_token,
                        "challenge": "phase20e3a_encrypted_challenge",
                    },
                    file_encrypt_key,
                )

                encrypted_status, encrypted_payload, encrypted_content_type, _encrypted_body = _request_json_response(
                    host,
                    port,
                    "POST",
                    WEBHOOK_PATH,
                    {"encrypt": encrypted_challenge},
                )
                encrypted_challenge_ok = (
                    encrypted_status == 200
                    and _is_valid_json_payload(encrypted_payload)
                    and encrypted_payload.get("challenge") == "phase20e3a_encrypted_challenge"
                )
                report["encrypted_challenge_valid_json_check"] = "yes" if encrypted_challenge_ok else "no"
                encrypted_only_challenge = set(encrypted_payload.keys()) == {"challenge"}
                encrypted_content_type_ok = encrypted_content_type.lower() == "application/json; charset=utf-8"

                report["challenge_only_field_check"] = "yes" if plain_only_challenge and encrypted_only_challenge else "no"
                report["challenge_content_type_check"] = "yes" if plain_content_type_ok and encrypted_content_type_ok else "no"

                rejected_status, rejected_payload = _request_json(
                    host,
                    port,
                    "POST",
                    WEBHOOK_PATH,
                    {"type": "url_verification", "token": "wrong-redacted-test-token", "challenge": "must_not_pass"},
                )
                report["verification_rejection_check"] = (
                    "yes" if rejected_status == 403 and rejected_payload.get("error") == "verification_failed" else "no"
                )

                event_payload = {
                    "schema": "2.0",
                    "header": {"event_type": "im.message.receive_v1", "token": file_verification_token},
                    "event": {
                        "message": {
                            "message_type": "text",
                            "content": json.dumps({"text": "Phase 20E-3 webhook smoke test, no image generation."}),
                        }
                    },
                }
                event_status, event_response = _request_json(host, port, "POST", WEBHOOK_PATH, event_payload)
                report["message_event_check"] = (
                    "yes"
                    if event_status == 200
                    and event_response.get("feishu_inbound_received") == "yes"
                    and event_response.get("real_provider_call") == "no"
                    and event_response.get("real_image_generated") == "no"
                    else "no"
                )
            finally:
                server.shutdown()
                server.server_close()
                thread.join(timeout=5)
    finally:
        _ENV_FILE_PATH_OVERRIDE = original_env_file_override
        _restore_env(original_env)

    print(json.dumps(report, ensure_ascii=False, indent=2, sort_keys=True))
    required_checks = (
        "env_var_priority_check",
        "env_file_loaded_check",
        "missing_env_file_check",
        "sensitive_config_output_check",
        "health_check",
        "plain_challenge_valid_json_check",
        "encrypted_challenge_valid_json_check",
        "challenge_only_field_check",
        "challenge_content_type_check",
        "verification_check",
        "verification_rejection_check",
        "message_event_check",
    )
    return 0 if all(report[key] == "yes" for key in required_checks) else 1


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Phase 20E-3A Feishu inbound webhook smoke receiver.")
    parser.add_argument("--host", default=DEFAULT_HOST)
    parser.add_argument("--port", default=DEFAULT_PORT, type=int)
    parser.add_argument("--self-test", action="store_true")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    if args.self_test:
        return run_self_test()
    return run_server(args.host, args.port)


if __name__ == "__main__":
    raise SystemExit(main())
