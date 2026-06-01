from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any


@dataclass
class HermesTask:
    task_id: str
    raw_request: str
    final_prompt: str
    output_dir: str
    task_dir: str
    created_at: str
    task_type: str = "image_generation"
    status: str = "created"
    count: int = 1
    aspect_ratio: str = "4:5"
    reference_dir: str | None = None
    metadata: dict[str, Any] = field(default_factory=dict)


def task_to_dict(task: HermesTask) -> dict[str, Any]:
    return asdict(task)

