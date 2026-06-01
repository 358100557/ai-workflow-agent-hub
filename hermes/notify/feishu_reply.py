from __future__ import annotations


def format_feishu_success_message(task_id: str, output_dir: str, task_file: str) -> str:
    return "\n".join(
        [
            "Hermes V0.7 dry-run 成功",
            f"task_id: {task_id}",
            f"task_file: {task_file}",
            f"output_dir: {output_dir}",
        ]
    )


def format_feishu_failed_message(stage: str, error: str, task_file: str | None = None) -> str:
    lines = [
        "Hermes V0.7 dry-run 失败",
        f"stage: {stage}",
        f"error: {error}",
    ]
    if task_file:
        lines.append(f"task_file: {task_file}")
    return "\n".join(lines)

