from pathlib import Path


CORE_DIRECTORIES = [
    "inbox_tasks",
    "projects",
    "projects/batch_image_tool",
    "projects/video_pipeline",
    "projects/prompt_library",
    "projects/finance_dashboard",
    "projects/game_projects",
    "prompts",
    "prompts/golf_ads",
    "prompts/bag_replacement",
    "prompts/video_keywords",
    "assets",
    "assets/product_images",
    "assets/reference_images",
    "assets/source_videos",
    "outputs",
    "outputs/images",
    "outputs/videos",
    "archive",
    "logs",
    "scripts",
    "docs",
]

CORE_FILES = [
    "README.md",
    "docs/WORKSPACE_GUIDE.md",
    "docs/CODEX_TASK_TEMPLATE.md",
    "docs/SOP_PROMPT_ASSET_LIBRARY.md",
    "logs/change_log.md",
    "scripts/check_workspace.py",
]


def check_paths(root: Path, paths: list[str], expected_type: str) -> bool:
    all_ok = True
    for relative_path in paths:
        path = root / relative_path
        if expected_type == "dir":
            ok = path.is_dir()
            label = "目录"
        else:
            ok = path.is_file()
            label = "文件"

        status = "OK" if ok else "缺失"
        print(f"[{status}] {label}: {relative_path}")
        all_ok = all_ok and ok
    return all_ok


def main() -> int:
    root = Path(__file__).resolve().parents[1]
    print(f"工作区根目录: {root}")
    print("\n检查核心目录:")
    dirs_ok = check_paths(root, CORE_DIRECTORIES, "dir")

    print("\n检查说明文件:")
    files_ok = check_paths(root, CORE_FILES, "file")

    print("\n检查结果:")
    if dirs_ok and files_ok:
        print("通过: 工作区骨架完整。")
        return 0

    print("失败: 存在缺失目录或文件。")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
