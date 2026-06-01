from __future__ import annotations

import json
from pathlib import Path
from typing import Any


def write_workflow_result(workflow_dir: Path, result: dict[str, Any]) -> str:
    path = workflow_dir / "workflow_result.json"
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    return str(path)
