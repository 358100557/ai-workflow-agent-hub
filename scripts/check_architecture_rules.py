from __future__ import annotations

from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parents[1]
SCAN_ROOTS = [
    PROJECT_ROOT / "hermes" / "workflow",
    PROJECT_ROOT / "hermes" / "core",
    PROJECT_ROOT / "hermes" / "task_router.py",
    PROJECT_ROOT / "hermes" / "cli.py",
    PROJECT_ROOT / "hermes" / "hermes_api.py",
]

PROVIDER_KEYWORDS = [
    "runninghub",
    "gemini",
    "kling",
    "seedance",
    "jimeng",
    "libtv",
    "claude",
    "deepseek",
    "kimi",
    "qwen",
    "doubao",
    "chatgpt",
]

SECRET_KEYWORDS = [
    "api_key",
    "secret_key",
    "access_token",
]

ALLOWED_PATH_PARTS = {
    "adapters",
    "examples",
    "docs",
    "templates",
    "__pycache__",
}


def iter_source_files() -> list[Path]:
    files: list[Path] = []
    for root in SCAN_ROOTS:
        if root.is_file():
            files.append(root)
        elif root.is_dir():
            files.extend(path for path in root.rglob("*") if path.is_file() and path.suffix in {".py", ".js", ".json"})
    return files


def is_allowed_path(path: Path) -> bool:
    try:
        relative = path.relative_to(PROJECT_ROOT)
    except ValueError:
        relative = path
    parts = {part.lower() for part in relative.parts}
    return bool(parts & ALLOWED_PATH_PARTS)


def main() -> int:
    warnings: list[str] = []
    failures: list[str] = []

    for path in iter_source_files():
        if is_allowed_path(path):
            continue
        try:
            text = path.read_text(encoding="utf-8", errors="ignore")
        except Exception as exc:
            warnings.append(f"[WARN] Could not read file: {path}: {exc}")
            continue

        lower_text = text.lower()
        relative = path.relative_to(PROJECT_ROOT)
        for keyword in PROVIDER_KEYWORDS:
            if keyword in lower_text:
                warnings.append(f"[WARN] Found provider keyword in non-adapter file: {relative}: {keyword}")
        for keyword in SECRET_KEYWORDS:
            if keyword in lower_text:
                failures.append(f"[FAIL] Found possible API key in source file: {relative}: {keyword}")

    if failures:
        for item in failures:
            print(item)
        for item in warnings:
            print(item)
        return 1

    if warnings:
        for item in warnings:
            print(item)
        print("[WARN] Provider-specific keywords require review.")
        return 0

    print("[PASS] No provider-specific API calls found in workflow core.")
    print("[PASS] No API key risk keywords found in scanned workflow/core/API files.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
