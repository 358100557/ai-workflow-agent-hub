from __future__ import annotations

from typing import Any

from hermes.adapters.reviewers.mock_reviewer_provider import MockReviewerProvider


RESERVED_REVIEWERS = [
    "claude_reviewer",
    "gemini_reviewer",
    "deepseek_reviewer",
    "kimi_reviewer",
    "qwen_reviewer",
    "doubao_reviewer",
    "chatgpt_reviewer",
]


REVIEWER_PROVIDER_REGISTRY: dict[str, dict[str, Any]] = {
    "mock_reviewer": {
        "provider": "mock_reviewer",
        "status": "available",
        "reserved": False,
        "adapter": MockReviewerProvider,
    },
    **{
        name: {
            "provider": name,
            "display_name": name.replace("_", " ").title(),
            "provider_type": "reviewer",
            "status": "reserved",
            "reserved": True,
            "adapter": None,
            "models": [],
            "supported_review_types": [],
            "features": {},
            "auto_trigger_allowed": False,
        }
        for name in RESERVED_REVIEWERS
    },
}


def list_reviewer_providers() -> list[dict[str, Any]]:
    return [get_reviewer_provider_capabilities(name) for name in REVIEWER_PROVIDER_REGISTRY]


def list_reviewer_provider_capabilities() -> list[dict[str, Any]]:
    return list_reviewer_providers()


def get_reviewer_provider(provider_name: str) -> Any:
    provider = str(provider_name or "").strip()
    definition = REVIEWER_PROVIDER_REGISTRY.get(provider)
    if definition is None:
        raise ValueError(f"Unknown reviewer provider: {provider}")
    if definition.get("reserved") or definition.get("adapter") is None:
        raise ValueError(f"Provider {provider} is reserved and not implemented in Cross-Review Skeleton V1.0.")
    return definition["adapter"]()


def get_reviewer_provider_capabilities(provider_name: str) -> dict[str, Any]:
    provider = str(provider_name or "").strip()
    definition = REVIEWER_PROVIDER_REGISTRY.get(provider)
    if definition is None:
        raise ValueError(f"Unknown reviewer provider: {provider}")
    if definition.get("adapter") is not None and not definition.get("reserved"):
        return definition["adapter"]().get_capabilities()
    return {
        "provider": definition["provider"],
        "display_name": definition.get("display_name", definition["provider"]),
        "provider_type": "reviewer",
        "status": "reserved",
        "reserved": True,
        "models": [],
        "supported_review_types": [],
        "features": {},
        "auto_trigger_allowed": False,
    }
