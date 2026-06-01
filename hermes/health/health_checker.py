from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from hermes.schemas.health_check import HealthCheckResult
from hermes.schemas.task_request import sanitize_for_storage


PROJECT_ROOT = Path(__file__).resolve().parents[2]

REGISTERED_ADAPTERS = {
    "image_generation",
    "batch_image_tool",
    "batch_image_tool_adapter",
    "workflow_runner",
    "self_media_placeholder",
    "dry_run_executor",
}
MANUAL_REVIEW_STEP_TYPES = {"unknown", "manual_review"}
FILE_LIST_KEYS = {
    "files",
    "input_files",
    "reference_images",
    "source_images",
    "assets",
    "input_images",
    "input_videos",
}
FILE_VALUE_KEYS = {
    "file",
    "path",
    "local_path",
    "saved_path",
    "reference_video",
    "first_frame",
    "last_frame",
}


def _value(obj: Any, name: str, default: Any = None) -> Any:
    if isinstance(obj, dict):
        return obj.get(name, default)
    return getattr(obj, name, default)


def _mode(value: str) -> str:
    return "real_run" if str(value or "").strip() == "real_run" else "dry_run"


def _string_list(values: Any) -> list[str]:
    if not isinstance(values, list):
        return []
    return [str(item).strip() for item in values if str(item or "").strip()]


class HealthChecker:
    def check_step(
        self,
        step: Any,
        context: Any,
        plan: Any | None = None,
        mode: str = "dry_run",
    ) -> HealthCheckResult:
        check_mode = _mode(mode)
        adapter = str(_value(step, "adapter") or "").strip() or None
        provider = str(_value(step, "provider") or "").strip() or None
        step_type = str(_value(step, "step_type") or "unknown").strip() or "unknown"
        warnings: list[str] = []
        errors: list[str] = []
        metadata: dict[str, Any] = {
            "adapter_check": "not_run",
            "provider_check": "not_run",
            "file_check": "not_run",
        }
        can_execute = True
        skipped = False

        adapter_state = self._adapter_state(adapter, step_type=step_type, mode=check_mode)
        warnings.extend(adapter_state["warnings"])
        errors.extend(adapter_state["errors"])
        metadata["adapter_check"] = adapter_state["metadata"]
        can_execute = can_execute and bool(adapter_state["can_execute"])
        skipped = skipped or adapter_state["status"] == "skipped"

        provider_state = self._provider_state(provider, step_type=step_type, adapter=adapter, mode=check_mode)
        warnings.extend(provider_state["warnings"])
        errors.extend(provider_state["errors"])
        metadata["provider_check"] = provider_state["metadata"]
        can_execute = can_execute and bool(provider_state["can_execute"])

        file_state = self._file_state(step, context, mode=check_mode)
        warnings.extend(file_state["warnings"])
        errors.extend(file_state["errors"])
        metadata["file_check"] = file_state["metadata"]
        can_execute = can_execute and bool(file_state["can_execute"])

        if errors:
            status = "failed"
            can_execute = False
        elif skipped:
            status = "skipped"
            can_execute = False
        elif warnings:
            status = "warning"
        else:
            status = "healthy"

        return HealthCheckResult(
            task_id=str(_value(context, "task_id") or _value(plan, "task_id") or ""),
            trace_id=str(_value(context, "trace_id") or _value(plan, "trace_id") or ""),
            plan_id=str(_value(plan, "plan_id") or "") or None,
            step_id=str(_value(step, "step_id") or "") or None,
            step_type=step_type,
            adapter=adapter,
            provider=provider,
            mode=check_mode,
            level="step",
            status=status,
            can_execute=can_execute,
            warnings=warnings,
            errors=errors,
            metadata=sanitize_for_storage(metadata),
        )

    def check_adapter(
        self,
        adapter_name: str | None,
        step: Any | None = None,
        context: Any | None = None,
        mode: str = "dry_run",
    ) -> HealthCheckResult:
        check_mode = _mode(mode)
        step_type = str(_value(step, "step_type") or "unknown").strip() or "unknown"
        state = self._adapter_state(str(adapter_name or "").strip() or None, step_type=step_type, mode=check_mode)
        return HealthCheckResult(
            task_id=str(_value(context, "task_id") or ""),
            trace_id=str(_value(context, "trace_id") or ""),
            step_id=str(_value(step, "step_id") or "") or None,
            step_type=step_type,
            adapter=str(adapter_name or "").strip() or None,
            mode=check_mode,
            level="adapter",
            status=state["status"],
            can_execute=bool(state["can_execute"]),
            warnings=state["warnings"],
            errors=state["errors"],
            metadata=sanitize_for_storage(state["metadata"]),
        )

    def check_provider(
        self,
        provider_name: str | None,
        adapter_name: str | None = None,
        step: Any | None = None,
        context: Any | None = None,
        mode: str = "dry_run",
    ) -> HealthCheckResult:
        check_mode = _mode(mode)
        step_type = str(_value(step, "step_type") or "unknown").strip() or "unknown"
        state = self._provider_state(
            str(provider_name or "").strip() or None,
            step_type=step_type,
            adapter=str(adapter_name or "").strip() or None,
            mode=check_mode,
        )
        return HealthCheckResult(
            task_id=str(_value(context, "task_id") or ""),
            trace_id=str(_value(context, "trace_id") or ""),
            step_id=str(_value(step, "step_id") or "") or None,
            step_type=step_type,
            adapter=str(adapter_name or "").strip() or None,
            provider=str(provider_name or "").strip() or None,
            mode=check_mode,
            level="provider",
            status=state["status"],
            can_execute=bool(state["can_execute"]),
            warnings=state["warnings"],
            errors=state["errors"],
            metadata=sanitize_for_storage(state["metadata"]),
        )

    def _adapter_state(self, adapter: str | None, *, step_type: str, mode: str) -> dict[str, Any]:
        if not adapter:
            if step_type in MANUAL_REVIEW_STEP_TYPES:
                return {
                    "status": "skipped",
                    "can_execute": False,
                    "warnings": ["no adapter for manual review step"],
                    "errors": [],
                    "metadata": {"adapter_exists": False, "reason": "manual_review"},
                }
            return {
                "status": "failed",
                "can_execute": False,
                "warnings": [],
                "errors": ["missing adapter"],
                "metadata": {"adapter_exists": False},
            }

        if adapter not in REGISTERED_ADAPTERS:
            if mode == "dry_run":
                return {
                    "status": "warning",
                    "can_execute": True,
                    "warnings": ["adapter not registered, dry-run will use mock result"],
                    "errors": [],
                    "metadata": {"adapter_exists": False, "adapter_registry": "builtin_compat"},
                }
            return {
                "status": "failed",
                "can_execute": False,
                "warnings": [],
                "errors": ["adapter not registered"],
                "metadata": {"adapter_exists": False, "adapter_registry": "builtin_compat"},
            }

        return {
            "status": "healthy",
            "can_execute": True,
            "warnings": [],
            "errors": [],
            "metadata": {"adapter_exists": True, "adapter_registry": "builtin_compat"},
        }

    def _provider_state(self, provider: str | None, *, step_type: str, adapter: str | None, mode: str) -> dict[str, Any]:
        if not provider:
            return {
                "status": "warning",
                "can_execute": True,
                "warnings": ["provider not specified, executor will use default or mock provider"],
                "errors": [],
                "metadata": {"provider_exists": False, "env_check": "skipped_no_provider"},
            }

        capabilities = self._provider_capabilities(provider)
        if capabilities is None:
            if mode == "dry_run":
                return {
                    "status": "warning",
                    "can_execute": True,
                    "warnings": ["provider not found, dry-run will use mock provider"],
                    "errors": [],
                    "metadata": {"provider_exists": False, "env_check": "skipped_no_required_env_config"},
                }
            return {
                "status": "failed",
                "can_execute": False,
                "warnings": [],
                "errors": ["provider not found"],
                "metadata": {"provider_exists": False, "env_check": "skipped_no_required_env_config"},
            }

        warnings: list[str] = []
        errors: list[str] = []
        metadata = {
            "provider_exists": True,
            "provider_type": capabilities.get("provider_type"),
            "provider_status": capabilities.get("status"),
            "capability_source": capabilities.get("_capability_source", "unknown"),
        }

        if bool(capabilities.get("reserved")) or capabilities.get("status") not in {"available", "healthy"}:
            message = "provider is reserved or unavailable"
            if mode == "dry_run":
                warnings.append(message)
            else:
                errors.append(message)

        if not self._provider_supports(capabilities, step_type=step_type, adapter=adapter):
            message = "provider does not declare support for this step"
            if mode == "dry_run":
                warnings.append(message)
            else:
                errors.append(message)

        required_env = _string_list(capabilities.get("required_env"))
        if required_env:
            missing = [name for name in required_env if not os.environ.get(name)]
            metadata["required_env"] = required_env
            metadata["missing_env"] = missing
            if missing:
                message = f"missing required env: {', '.join(missing)}"
                if mode == "dry_run":
                    warnings.append(message)
                else:
                    errors.append(message)
        else:
            metadata["env_check"] = "skipped_no_required_env_config"

        status = "failed" if errors else "warning" if warnings else "healthy"
        return {
            "status": status,
            "can_execute": not errors,
            "warnings": warnings,
            "errors": errors,
            "metadata": metadata,
        }

    def _provider_capabilities(self, provider: str) -> dict[str, Any] | None:
        if provider == "mock":
            return {
                "provider": "mock",
                "provider_type": "mock",
                "status": "available",
                "reserved": False,
                "supported_step_types": ["image_generation", "batch_image", "workflow_task", "self_media", "unknown"],
                "_capability_source": "builtin_mock",
            }

        try:
            from hermes.adapters.batch_image_tool_adapter import SUPPORTED_CLI_PROVIDERS

            if provider in SUPPORTED_CLI_PROVIDERS:
                return {
                    "provider": provider,
                    "provider_type": "image",
                    "status": "available",
                    "reserved": False,
                    "supported_step_types": ["image_generation", "batch_image"],
                    "_capability_source": "batch_image_tool_adapter",
                }
        except Exception:
            pass

        try:
            from hermes.adapters.video.provider_registry import get_video_provider_capabilities

            capabilities = get_video_provider_capabilities(provider)
            capabilities["_capability_source"] = "video_provider_registry"
            return capabilities
        except Exception:
            pass

        try:
            from hermes.adapters.reviewers.reviewer_registry import get_reviewer_provider_capabilities

            capabilities = get_reviewer_provider_capabilities(provider)
            capabilities["_capability_source"] = "reviewer_provider_registry"
            return capabilities
        except Exception:
            pass

        return None

    def _provider_supports(self, capabilities: dict[str, Any], *, step_type: str, adapter: str | None) -> bool:
        provider_type = str(capabilities.get("provider_type") or "").strip()
        supported_step_types = _string_list(capabilities.get("supported_step_types"))
        if supported_step_types:
            return step_type in supported_step_types
        if provider_type == "mock":
            return True
        if provider_type == "image":
            return step_type in {"image_generation", "batch_image"} or adapter in {"image_generation", "batch_image_tool"}
        if provider_type == "video":
            return step_type in {"video_generation", "workflow_task"} or adapter == "workflow_runner"
        if provider_type == "reviewer":
            return step_type in {"validate", "review"} or adapter in {"reviewer", "validator"}
        return True

    def _file_state(self, step: Any, context: Any, *, mode: str) -> dict[str, Any]:
        files = self._collect_input_files(step)
        if not files:
            return {
                "status": "healthy",
                "can_execute": True,
                "warnings": [],
                "errors": [],
                "metadata": {"checked_files": 0},
            }

        base_dirs = self._base_dirs(step, context)
        missing: list[str] = []
        for value in files:
            if value.startswith(("http://", "https://")):
                continue
            if not self._file_exists(value, base_dirs):
                missing.append(value)

        metadata = {"checked_files": len(files), "missing_files": missing}
        if missing and mode == "dry_run":
            return {
                "status": "warning",
                "can_execute": True,
                "warnings": [f"missing input file: {item}" for item in missing],
                "errors": [],
                "metadata": metadata,
            }
        if missing:
            return {
                "status": "failed",
                "can_execute": False,
                "warnings": [],
                "errors": [f"missing input file: {item}" for item in missing],
                "metadata": metadata,
            }
        return {
            "status": "healthy",
            "can_execute": True,
            "warnings": [],
            "errors": [],
            "metadata": metadata,
        }

    def _collect_input_files(self, step: Any) -> list[str]:
        values: list[str] = []
        for payload in (_value(step, "input", {}) or {}, _value(step, "metadata", {}) or {}):
            if not isinstance(payload, dict):
                continue
            for key in FILE_LIST_KEYS:
                values.extend(self._extract_file_values(payload.get(key)))
            for key in FILE_VALUE_KEYS:
                values.extend(self._extract_file_values(payload.get(key)))
            metadata = payload.get("metadata")
            if isinstance(metadata, dict):
                for key in FILE_LIST_KEYS:
                    values.extend(self._extract_file_values(metadata.get(key)))
                for key in FILE_VALUE_KEYS:
                    values.extend(self._extract_file_values(metadata.get(key)))
        return sorted(dict.fromkeys(item for item in values if item))

    def _extract_file_values(self, value: Any) -> list[str]:
        if value is None:
            return []
        if isinstance(value, str):
            return [value.strip()] if value.strip() else []
        if isinstance(value, Path):
            return [str(value)]
        if isinstance(value, list):
            values: list[str] = []
            for item in value:
                values.extend(self._extract_file_values(item))
            return values
        if isinstance(value, dict):
            for key in ("path", "local_path", "saved_path", "file", "url"):
                text = str(value.get(key) or "").strip()
                if text:
                    return [text]
        return []

    def _base_dirs(self, step: Any, context: Any) -> list[Path]:
        bases = [PROJECT_ROOT]
        for payload in (_value(step, "input", {}) or {}, _value(context, "metadata", {}) or {}):
            if not isinstance(payload, dict):
                continue
            for key in ("context_dir", "task_dir", "output_dir"):
                text = str(payload.get(key) or "").strip()
                if text and text != "auto":
                    path = Path(text)
                    bases.append(path if path.is_absolute() else PROJECT_ROOT / path)
        return bases

    def _file_exists(self, value: str, base_dirs: list[Path]) -> bool:
        candidate = Path(value)
        if candidate.is_absolute():
            return candidate.exists()
        return any((base / candidate).exists() for base in base_dirs)
