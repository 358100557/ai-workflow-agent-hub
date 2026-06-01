from __future__ import annotations

import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

from hermes.feishu_event_handler import handle_feishu_event
from hermes.notify.feishu_sender import send_feishu_text


HOST = "127.0.0.1"
PORT = 8788
EVENT_PATH = "/feishu/events"


def handle_url_verification(payload: dict[str, Any]) -> dict[str, str] | None:
    challenge = payload.get("challenge")
    if challenge:
        return {"challenge": str(challenge)}
    return None


class FeishuEventHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:  # noqa: A003
        print(f"[feishu-listener] {format % args}")

    def _send_json(self, payload: dict[str, Any], status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self) -> None:  # noqa: N802
        if self.path != EVENT_PATH:
            self._send_json({"error": "not found"}, status=404)
            return

        length = int(self.headers.get("Content-Length", "0") or 0)
        raw_body = self.rfile.read(length).decode("utf-8")
        try:
            payload = json.loads(raw_body or "{}")
        except json.JSONDecodeError as exc:
            self._send_json({"error": f"invalid json: {exc}"}, status=400)
            return

        challenge = handle_url_verification(payload)
        if challenge:
            print("[feishu-listener] URL verification challenge received")
            self._send_json(challenge)
            return

        print("[feishu-listener] event received")
        result = handle_feishu_event(payload)
        reply_text = str(result.get("reply_text") or "")
        meta = result.get("event_meta", {}) if isinstance(result.get("event_meta"), dict) else {}
        chat_id = str(meta.get("chat_id") or "").strip()
        open_id = str(meta.get("open_id") or "").strip()

        if reply_text:
            try:
                send_feishu_text(chat_id=chat_id or None, open_id=open_id or None, text=reply_text)
                print("[feishu-listener] reply sent")
            except Exception as exc:
                print(f"[feishu-listener] reply skipped: {exc}")
        print("[feishu-listener] dry-run success" if result.get("ok") else "[feishu-listener] dry-run failed")
        self._send_json({"ok": True})


def main() -> int:
    server = ThreadingHTTPServer((HOST, PORT), FeishuEventHandler)
    print(f"Hermes Feishu listener running at http://{HOST}:{PORT}{EVENT_PATH}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

