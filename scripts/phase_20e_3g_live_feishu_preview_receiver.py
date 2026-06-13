from __future__ import annotations

import argparse
import importlib.util
import json
import re
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
PHASE = "20E-3G"
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8787
WEBHOOK_PATH = "/feishu/webhook"
MAX_BODY_BYTES = 1024 * 1024

SENSITIVE_PATTERNS = (
    re.compile(r"(?i)\bFEISHU_VERIFICATION_TOKEN\s*=\s*[^\s,;]+"),
    re.compile(r"(?i)\bFEISHU_ENCRYPT_KEY\s*=\s*[^\s,;]+"),
    re.compile(r"(?i)\b(app_secret|tenant_access_token|authorization|api[_-]?key|secret|token|encrypt_key)\s*[:=]\s*[^\s,;]+"),
    re.compile(r"(?i)\bbearer\s+[A-Za-z0-9._~+/=-]+"),
    re.compile(r"(?i)\bheaders?\s*[:=]\s*\{"),
    re.compile(r"\bsk-[A-Za-z0-9]{8,}\b"),
    re.compile(r"[A-Za-z]:[\\/][^\s\"'<>]+"),
    re.compile(r"(?i)/(Users|home|var|tmp)/[^\s\"'<>]+"),
)


def load_phase20e3a_module() -> Any:
    module_path = ROOT / "scripts" / "check_phase_20e3a_feishu_inbound_webhook_smoke.py"
    spec = importlib.util.spec_from_file_location("phase20e3a_inbound", module_path)
    if spec is None or spec.loader is None:
        raise RuntimeError("phase20e3a_module_unavailable")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


PHASE20E3A = load_phase20e3a_module()


def normalize_text(value: Any, limit: int = 180) -> str:
    text = str(value or "").replace("\r", " ").replace("\n", " ")
    text = re.sub(r"\s+", " ", text).strip()
    return text[:limit]


def redact_sensitive_text(value: Any, limit: int = 180) -> str:
    text = normalize_text(value, limit * 2)
    for pattern in SENSITIVE_PATTERNS:
        text = pattern.sub("[redacted]", text)
    return text[:limit]


def assert_no_sensitive_text(label: str, value: Any) -> None:
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    for pattern in SENSITIVE_PATTERNS:
        if pattern.search(text):
            raise RuntimeError(f"{label}_leaked_sensitive_text")


def send_json(handler: BaseHTTPRequestHandler, payload: dict[str, Any], status: int = 200) -> None:
    safe_payload = sanitize_for_response(payload)
    body = json.dumps(safe_payload, ensure_ascii=False, sort_keys=True).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)


def sanitize_for_response(value: Any) -> Any:
    if isinstance(value, dict):
        safe: dict[str, Any] = {}
        for key, item in value.items():
            lowered = str(key).lower()
            if any(marker in lowered for marker in ("token", "secret", "authorization", "header", "open_id", "union_id", "chat_id")):
                safe[str(key)] = "[redacted]"
            else:
                safe[str(key)] = sanitize_for_response(item)
        return safe
    if isinstance(value, list):
        return [sanitize_for_response(item) for item in value]
    if isinstance(value, str):
        return redact_sensitive_text(value, 240)
    return value


def extract_text_from_payload(payload: dict[str, Any]) -> str:
    event = payload.get("event") if isinstance(payload.get("event"), dict) else {}
    message = event.get("message") if isinstance(event.get("message"), dict) else payload.get("message")
    if not isinstance(message, dict):
        return ""
    content = message.get("content")
    if isinstance(content, dict):
        return normalize_text(content.get("text") or content.get("content") or "", 400)
    content_text = normalize_text(content, 1000)
    if content_text:
        try:
            parsed = json.loads(content_text)
        except json.JSONDecodeError:
            return content_text
        if isinstance(parsed, dict):
            return normalize_text(parsed.get("text") or parsed.get("content") or "", 400)
    return normalize_text(message.get("text") or message.get("text_without_at_bot") or "", 400)


def minimal_inbound_payload(resolved_payload: dict[str, Any], text: str) -> dict[str, Any]:
    header = resolved_payload.get("header") if isinstance(resolved_payload.get("header"), dict) else {}
    event_type = normalize_text(header.get("event_type") or resolved_payload.get("event_type") or "im.message.receive_v1", 80)
    return {
        "schema": "2.0",
        "header": {"event_type": event_type},
        "event": {
            "message": {
                "message_type": "text",
                "content": json.dumps({"text": text}, ensure_ascii=False),
            }
        },
    }


def build_preview_summary(payload: dict[str, Any]) -> dict[str, Any]:
    node_code = r"""
const fs = require("fs");
const { buildApplyPreviewFromInboundPayload, validateApplyPreview } = require("./scripts/phase_20e_3c_feishu_task_draft_to_apply_preview_bridge");
const payload = JSON.parse(fs.readFileSync(0, "utf8"));
function clean(value, limit = 120) {
  let text = String(value || "").replace(/\r/g, " ").replace(/\n/g, " ").replace(/\s+/g, " ").trim();
  text = text.replace(/\b(?:token|secret|authorization|app_secret|tenant_access_token|encrypt_key)\s*[:=]\s*[^,\s;]+/gi, "[redacted]");
  text = text.replace(/\bbearer\s+[A-Za-z0-9._~+/=-]+/gi, "[redacted]");
  text = text.replace(/[A-Za-z]:[\\/][^\s"'<>]+/g, "[redacted_path]");
  text = text.replace(/\/(?:Users|home|var|tmp)\/[^\s"'<>]+/gi, "[redacted_path]");
  return text.slice(0, limit);
}
const result = buildApplyPreviewFromInboundPayload(payload, {
  inputSource: "phase_20e_3g_live_feishu_message",
  taskId: "phase20e3g_live_preview",
  draftCreatedAt: "live_timestamp",
  createdAt: "live_timestamp",
});
validateApplyPreview(result.apply_preview);
const preview = result.apply_preview;
const draft = result.draft;
const payloadSummary = preview.payload_summary || {};
const report = {
  live_message_received: true,
  source_channel: preview.source_channel,
  original_message_summary: clean(draft.original_message, 96),
  task_draft_created: result.draft_created === true,
  apply_preview_created: result.apply_preview_created === true,
  review_status: preview.review_status,
  manual_gate_required: preview.manual_gate_required === true,
  safe_to_execute: preview.safe_to_execute === true,
  auto_execute_blocked: payloadSummary.auto_execute_blocked === true,
  provider_called: false,
  real_run_called: false,
  image_generated: false,
  feishu_callback_sent: false,
  frontend_modified: false,
  result: (
    result.draft_created === true &&
    result.apply_preview_created === true &&
    ["waiting_approval", "review_required"].includes(preview.review_status) &&
    preview.manual_gate_required === true &&
    preview.safe_to_execute === false &&
    payloadSummary.auto_execute_blocked === true
  ) ? "PASS" : "FAIL",
};
console.log(JSON.stringify(report));
"""
    completed = subprocess.run(
        ["node", "-e", node_code],
        cwd=ROOT,
        input=json.dumps(payload, ensure_ascii=False),
        text=True,
        encoding="utf-8",
        errors="replace",
        capture_output=True,
        timeout=15,
        check=False,
    )
    if completed.returncode != 0:
        raise RuntimeError("preview_builder_failed")
    report = json.loads(completed.stdout or "{}")
    assert_no_sensitive_text("phase20e3g_live_preview_report", report)
    return report


class OneShotState:
    def __init__(self, result_file: Path) -> None:
        self.result_file = result_file
        self.lock = threading.Lock()
        self.processed = False


def make_handler(state: OneShotState) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        server_version = "HermesPhase20E3G/1.0"

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A003
            return

        def do_GET(self) -> None:  # noqa: N802
            if self.path != "/health":
                send_json(self, {"ok": "no", "error": "not_found"}, status=404)
                return
            send_json(
                self,
                {
                    "ok": "yes",
                    "phase": PHASE,
                    "provider_called": False,
                    "real_run_called": False,
                    "image_generated": False,
                    "feishu_callback_sent": False,
                },
            )

        def do_POST(self) -> None:  # noqa: N802
            if self.path != WEBHOOK_PATH:
                send_json(self, {"ok": "no", "error": "not_found"}, status=404)
                return
            length = int(self.headers.get("Content-Length", "0") or "0")
            if length > MAX_BODY_BYTES:
                send_json(self, {"ok": "no", "error": "body_too_large"}, status=413)
                return
            raw_body = self.rfile.read(length).decode("utf-8")
            try:
                payload = json.loads(raw_body or "{}")
            except json.JSONDecodeError:
                send_json(self, {"ok": "no", "error": "invalid_json"}, status=400)
                return
            if not isinstance(payload, dict):
                send_json(self, {"ok": "no", "error": "invalid_payload"}, status=400)
                return

            try:
                resolved_payload, _payload_mode = PHASE20E3A.resolve_feishu_payload(payload)
            except Exception as exc:
                send_json(self, {"ok": "no", "error": redact_sensitive_text(exc, 80)}, status=getattr(exc, "status", 400))
                return

            challenge_response = PHASE20E3A.build_challenge_response(resolved_payload)
            if challenge_response:
                body = json.dumps({"challenge": str(challenge_response["challenge"])}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return

            text = extract_text_from_payload(resolved_payload)
            if not text:
                send_json(self, {"ok": "yes", "ignored": "non_text_message"})
                return

            with state.lock:
                if state.processed:
                    send_json(self, {"ok": "yes", "ignored": "already_processed"})
                    return
                state.processed = True

            try:
                minimal_payload = minimal_inbound_payload(resolved_payload, text)
                report = build_preview_summary(minimal_payload)
                report.update(
                    {
                        "phase": PHASE,
                        "provider_called": False,
                        "real_run_called": False,
                        "image_generated": False,
                        "feishu_callback_sent": False,
                        "frontend_modified": False,
                    }
                )
                assert_no_sensitive_text("phase20e3g_final_report", report)
            except Exception as exc:
                report = {
                    "phase": PHASE,
                    "live_message_received": True,
                    "source_channel": "feishu",
                    "original_message_summary": redact_sensitive_text(text, 96),
                    "task_draft_created": False,
                    "apply_preview_created": False,
                    "review_status": "",
                    "manual_gate_required": False,
                    "safe_to_execute": False,
                    "auto_execute_blocked": True,
                    "provider_called": False,
                    "real_run_called": False,
                    "image_generated": False,
                    "feishu_callback_sent": False,
                    "frontend_modified": False,
                    "safe_error": redact_sensitive_text(exc, 120),
                    "result": "FAIL",
                }
            state.result_file.write_text(json.dumps(report, ensure_ascii=False, indent=2, sort_keys=True), encoding="utf-8")
            send_json(self, {"ok": "yes", "phase": PHASE, "preview_smoke_result": report.get("result", "FAIL")})
            threading.Thread(target=self.server.shutdown, daemon=True).start()

    return Handler


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Phase 20E-3G one-shot live Feishu preview receiver.")
    parser.add_argument("--host", default=DEFAULT_HOST)
    parser.add_argument("--port", default=DEFAULT_PORT, type=int)
    parser.add_argument("--ready-file", required=True)
    parser.add_argument("--result-file", required=True)
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    ready_file = Path(args.ready_file)
    result_file = Path(args.result_file)
    ready_file.parent.mkdir(parents=True, exist_ok=True)
    result_file.parent.mkdir(parents=True, exist_ok=True)
    state = OneShotState(result_file)
    server = ThreadingHTTPServer((args.host, args.port), make_handler(state))
    ready_file.write_text("ready\n", encoding="utf-8")
    print("READY_TO_SEND_FEISHU_TEST_MESSAGE", flush=True)
    try:
        server.serve_forever()
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
