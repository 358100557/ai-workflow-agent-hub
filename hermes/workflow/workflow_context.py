from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any


@dataclass
class WorkflowContext:
    project_root: Path
    workflow_dir: Path
    workflow_task: dict[str, Any]
    workflow_id: str
    workflow_type: str
    mode: str
    inputs: dict[str, Any]
    stage_results: list[dict[str, Any]] = field(default_factory=list)

    def abs_path(self, relative_path: str | Path) -> Path:
        path = Path(relative_path)
        if path.is_absolute():
            return path
        return self.workflow_dir / path

    def rel_path(self, path: str | Path) -> str:
        resolved = Path(path)
        try:
            return str(resolved.relative_to(self.workflow_dir)).replace("\\", "/")
        except ValueError:
            return str(resolved).replace("\\", "/")

    def stage_dir(self, stage_id: str) -> Path:
        path = self.workflow_dir / "stages" / stage_id
        path.mkdir(parents=True, exist_ok=True)
        return path

    def write_json(self, path: str | Path, payload: dict[str, Any]) -> str:
        resolved = self.abs_path(path)
        resolved.parent.mkdir(parents=True, exist_ok=True)
        resolved.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        return self.rel_path(resolved)

    def read_json(self, path: str | Path) -> dict[str, Any]:
        resolved = self.abs_path(path)
        payload = json.loads(resolved.read_text(encoding="utf-8"))
        if not isinstance(payload, dict):
            raise ValueError(f"JSON must be an object: {self.rel_path(resolved)}")
        return payload

    def write_text(self, path: str | Path, content: str) -> str:
        resolved = self.abs_path(path)
        resolved.parent.mkdir(parents=True, exist_ok=True)
        resolved.write_text(content, encoding="utf-8")
        return self.rel_path(resolved)

    def log(self, message: str) -> None:
        log_path = self.workflow_dir / "logs.txt"
        with log_path.open("a", encoding="utf-8") as handle:
            handle.write(message.rstrip() + "\n")
