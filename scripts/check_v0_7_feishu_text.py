from __future__ import annotations

import sys
from pathlib import Path


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from tests.test_feishu_task_builder_v0_7 import run_checks


def main() -> int:
    run_checks()
    print("OK: Hermes V0.7 Feishu text checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

