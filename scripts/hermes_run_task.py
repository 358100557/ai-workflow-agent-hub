from __future__ import annotations

import sys
from pathlib import Path
import argparse


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from hermes.task_runner import run_task


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run a Hermes task.")
    parser.add_argument("task_json_path", nargs="?", help="Path to tasks\\任务目录\\task.json")
    parser.add_argument("--real-run", action="store_true", help="Run batch_image_tool without --dry-run.")
    parser.add_argument("--provider", default="apimart", help="Provider for batch_image_tool, default: apimart.")
    return parser.parse_args()


def main() -> int:
    args = _parse_args()
    if not args.task_json_path:
        print("用法: python scripts\\hermes_run_task.py tasks\\任务目录\\task.json")
        return 2

    if args.real_run:
        print("[Hermes] mode: real-run")
        print(f"[Hermes] provider: {args.provider}")
        print("[Hermes] external API may be called and credits may be consumed")
    else:
        print("[Hermes] mode: dry-run")
        print(f"[Hermes] provider: {args.provider}")
        print("[Hermes] no external API will be called")

    result = run_task(
        args.task_json_path,
        notify=True,
        real_run=args.real_run,
        provider=args.provider,
    )
    summary = result.get("summary") or {}

    print(f"task_id: {result.get('task_id', '')}")
    print(f"status: {result.get('status', '')}")
    print(f"executor: {result.get('executor', '')}")
    print(f"result_path: {result.get('result_path', '')}")
    print(f"output_dir: {summary.get('output_dir', '')}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
