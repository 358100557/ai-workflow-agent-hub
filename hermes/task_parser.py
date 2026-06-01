from __future__ import annotations

import re
from datetime import datetime

from hermes.task_schema import HermesTask


PARSER_VERSION = "hermes_v0.1_rule_based"
SUPPORTED_ASPECT_RATIOS = ("4:5", "9:16", "16:9", "1:1", "3:4")


def _parse_count(raw_request: str) -> int:
    match = re.search(r"(?:生成|出)?\s*(\d+)\s*张", raw_request)
    if not match:
        return 1
    count = int(match.group(1))
    return max(count, 1)


def _parse_aspect_ratio(raw_request: str) -> str:
    for ratio in SUPPORTED_ASPECT_RATIOS:
        if ratio in raw_request:
            return ratio
    return "4:5"


def _parse_task_type(raw_request: str) -> str:
    if "视频" in raw_request:
        return "video_generation"
    if "改图" in raw_request or "修改" in raw_request:
        return "image_edit"
    return "image_generation"


def _parse_reference_dir(raw_request: str) -> str | None:
    patterns = [
        r"参考图\s*在\s*([^\s，,。；;]+)",
        r"参考图目录\s*([^\s，,。；;]+)",
        r"参考图\s*放在\s*([^\s，,。；;]+)",
    ]
    for pattern in patterns:
        match = re.search(pattern, raw_request)
        if match:
            return match.group(1).strip().strip("\"'")
    return None


def parse_request(raw_request: str) -> HermesTask:
    raw_request = str(raw_request or "").strip()
    if not raw_request:
        raise ValueError("raw_request 不能为空。")

    now = datetime.now()
    task_id = f"task_{now.strftime('%Y%m%d_%H%M%S')}"
    task_type = _parse_task_type(raw_request)
    count = _parse_count(raw_request)
    aspect_ratio = _parse_aspect_ratio(raw_request)
    reference_dir = _parse_reference_dir(raw_request)

    metadata = {
        "parser_version": PARSER_VERSION,
    }

    return HermesTask(
        task_id=task_id,
        task_type=task_type,
        status="created",
        raw_request=raw_request,
        final_prompt=raw_request,
        count=count,
        aspect_ratio=aspect_ratio,
        reference_dir=reference_dir,
        output_dir=f"output/hermes/{task_id}",
        task_dir=f"tasks/{task_id}",
        created_at=now.isoformat(timespec="seconds"),
        metadata=metadata,
    )

