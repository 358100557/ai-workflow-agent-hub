from __future__ import annotations

import inspect
import json
import subprocess
import sys
from pathlib import Path


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from hermes.schemas.golden_memory import GoldenMemoryEntry
from hermes.store.golden_memory_store import GoldenMemoryStore


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def source_ref(task_id: str, review_id: str, source_type: str = "failure_review") -> dict:
    return {
        "source_task_id": task_id,
        "source_review_id": review_id,
        "source_failure_memory_id": f"failure_memory_{task_id}_{review_id}",
        "source_type": source_type,
    }


def match_condition(logic: str = "all", *, step_id: str = "step_golden", error_type: str = "provider_error") -> dict:
    return {
        "logic": logic,
        "conditions": [
            {"field": "step_id", "operator": "equals", "value": step_id},
            {"field": "error_type", "operator": "in", "value": [error_type, "timeout"]},
            {"field": "tags", "operator": "contains", "value": "provider"},
        ],
    }


def draft_payload(
    title: str,
    *,
    task_id: str = "task_golden_a",
    review_id: str = "review_golden_a",
    source_type: str = "failure_review",
    logic: str = "all",
    pinned: bool = False,
    supersedes_approved_id: str | None = None,
) -> dict:
    payload = {
        "title": title,
        "problem_pattern": "Provider error during media generation after manual review.",
        "root_cause": "Provider response was unavailable and the recovery path needed human confirmation.",
        "recommended_practice": "Record the confirmed handling pattern and require manual approval before reuse.",
        "avoid_next_time": "Do not auto retry or auto replan from memory.",
        "tags": ["provider", "manual_review", "best_practice"],
        "scope": "video_generation",
        "match_condition": match_condition(logic),
        "source_refs": [source_ref(task_id, review_id, source_type)],
        "pinned": pinned,
    }
    if supersedes_approved_id is not None:
        payload["supersedes_approved_id"] = supersedes_approved_id
    return payload


def test_store(name: str) -> GoldenMemoryStore:
    path = WORKSPACE_ROOT / "data" / f"golden_memory_verify_{name}.json"
    if path.is_file():
        path.unlink()
    return GoldenMemoryStore(path)


def cleanup_store(store: GoldenMemoryStore) -> None:
    if store.path.is_file():
        store.path.unlink()


def verify_create_approve_deprecate_state_machine() -> None:
    store = test_store("state")
    try:
        draft_result = store.create_draft(draft_payload("Draft A", pinned=True))
        draft = draft_result["entry"]
        require(draft["status"] == "draft", "create_draft should create draft status")
        require(draft["human_approved"] is False, "draft default human_approved should be false")
        require(draft["confidence"] == "draft", "draft confidence should be draft")
        require(draft["pinned"] is True, "pinned should be saved on draft")
        require(draft["source_refs"][0]["source_task_id"] == "task_golden_a", "source_refs should retain task id")
        require(draft["source_refs"][0]["source_type"] == "failure_review", "source_refs should retain source type")

        approved_result = store.approve_draft(draft["id"])
        approved = approved_result["entry"]
        require(approved["status"] == "approved", "draft should approve to approved")
        require(approved["human_approved"] is True, "approved human_approved should be true")
        require(approved["confidence"] == "human_confirmed", "approved confidence should be human_confirmed")
        require(bool(approved["approved_at"]), "approved_at should be set")
        require(approved_result["limit_warning"]["limit_reached"] is False, "small store should not hit limit")

        try:
            store.approve_draft(approved["id"])
        except ValueError as exc:
            require("requires_draft" in str(exc), f"non-draft approve should be explicit: {exc}")
        else:
            raise AssertionError("approve_draft should reject non-draft entries")

        deprecated_result = store.deprecate_memory(approved["id"], "superseded after manual audit")
        deprecated = deprecated_result["entry"]
        require(deprecated["status"] == "deprecated", "approved should deprecate")
        require(deprecated["deprecated_reason"] == "superseded after manual audit", "deprecated_reason should be retained")
        require(bool(deprecated["deprecated_at"]), "deprecated_at should be set")
        require(deprecated["human_approved"] is True, "deprecated should retain human_approved value")

        try:
            store.approve_draft(deprecated["id"])
        except ValueError as exc:
            require("requires_draft" in str(exc), f"deprecated should not recover to approved: {exc}")
        else:
            raise AssertionError("deprecated entry should not approve again")

        try:
            store.deprecate_memory(deprecated["id"], "again")
        except ValueError as exc:
            require("already_deprecated" in str(exc), f"already deprecated should be explicit: {exc}")
        else:
            raise AssertionError("deprecated entry should not deprecate again")
    finally:
        cleanup_store(store)


def verify_dedupe_revision_and_source_lookup() -> None:
    store = test_store("dedupe")
    try:
        first = store.create_draft(draft_payload("Draft same source", task_id="task_dedupe", review_id="review_dedupe"))["entry"]
        second = store.create_draft(
            {
                **draft_payload("Draft same source updated", task_id="task_dedupe", review_id="review_dedupe"),
                "recommended_practice": "Updated draft content should replace the existing draft.",
            }
        )
        updated_draft = second["entry"]
        require(second["existing_draft_found"] is True, "same source draft should be idempotent")
        require(updated_draft["id"] == first["id"], "same source draft should preserve id")
        matching_drafts = store.find_by_source_refs([source_ref("task_dedupe", "review_dedupe")])
        require(len([item for item in matching_drafts if item["status"] == "draft"]) == 1, "same source should not create duplicate draft")
        require(updated_draft["recommended_practice"].startswith("Updated draft"), "same source draft should update content")

        approved_a = store.approve_draft(updated_draft["id"])["entry"]
        revision_b = store.create_draft(draft_payload("Revision B", task_id="task_dedupe", review_id="review_dedupe"))["entry"]
        require(revision_b["status"] == "draft", "same approved source should create revision draft")
        require(revision_b["supersedes_approved_id"] == approved_a["id"], "revision draft should point to approved id")

        invalid_b = store.update_draft(revision_b["id"], {"supersedes_approved_id": ""})["entry"]
        require(invalid_b["supersedes_approved_id"] is None, "test draft should be missing supersedes")
        try:
            store.approve_draft(invalid_b["id"])
        except ValueError as exc:
            require("supersedes_required" in str(exc), f"approve without supersedes should be rejected: {exc}")
        else:
            raise AssertionError("same source approved draft without supersedes should not approve")

        restored_b = store.update_draft(revision_b["id"], {"supersedes_approved_id": approved_a["id"]})["entry"]
        require(restored_b["supersedes_approved_id"] == approved_a["id"], "revision draft supersedes should be restorable")
        store.deprecate_memory(approved_a["id"], "revision draft exists")
        a_after = store.get_memory(approved_a["id"])
        b_after = store.get_memory(revision_b["id"])
        require(a_after["status"] == "deprecated", "A should be deprecated after explicit deprecate")
        require(b_after["status"] == "draft", "B should remain draft until explicit approval")
        require(len(store.list_memories()) == 2, "dedupe/revision flow should avoid garbage drafts")

        new_after_deprecated = store.create_draft(draft_payload("Draft after deprecated", task_id="task_dedupe", review_id="review_dedupe"))["entry"]
        require(new_after_deprecated["id"] == b_after["id"], "existing draft should still be reused after deprecation")
    finally:
        cleanup_store(store)


def verify_match_condition_validation() -> None:
    all_entry = GoldenMemoryEntry(**draft_payload("All match condition", logic="all"))
    any_entry = GoldenMemoryEntry(**draft_payload("Any match condition", task_id="task_any", review_id="review_any", logic="any"))
    require(all_entry.match_condition["logic"] == "all", "match_condition should allow all")
    require(any_entry.match_condition["logic"] == "any", "match_condition should allow any")
    require(isinstance(any_entry.match_condition["conditions"], list), "match_condition conditions should be a list")
    try:
        GoldenMemoryEntry(**{**draft_payload("Invalid logic"), "match_condition": {"logic": "none", "conditions": []}})
    except ValueError as exc:
        require("logic" in str(exc), f"invalid logic should be explicit: {exc}")
    else:
        raise AssertionError("invalid match_condition logic should fail")
    try:
        GoldenMemoryEntry(
            **{
                **draft_payload("Invalid condition"),
                "match_condition": {"logic": "all", "conditions": [{"field": "bad", "operator": "equals", "value": "x"}]},
            }
        )
    except ValueError as exc:
        require("match field" in str(exc), f"invalid condition should be explicit: {exc}")
    else:
        raise AssertionError("invalid match_condition condition should fail")


def verify_limit_warning_no_auto_delete() -> None:
    store = test_store("limit")
    try:
        last_warning = None
        for index in range(20):
            draft = store.create_draft(
                draft_payload(
                    f"Limit draft {index}",
                    task_id=f"task_limit_{index}",
                    review_id=f"review_limit_{index}",
                    source_type="manual",
                )
            )["entry"]
            last_warning = store.approve_draft(draft["id"])["limit_warning"]
        require(last_warning is not None, "limit warning should be returned")
        require(last_warning["limit_reached"] is True, f"20 approved entries should reach limit: {last_warning}")
        require(last_warning["approved_count"] == 20, f"approved_count should be 20: {last_warning}")
        require("Consider merging or deprecating" in last_warning["message"], "limit warning message should be actionable")
        require(len(store.list_memories(status="approved")) == 20, "limit warning should not auto-delete approved memories")
        require(len(store.list_memories()) == 20, "store should not FIFO or auto-prune")
    finally:
        cleanup_store(store)


def verify_storage_fixture_and_atomic_source() -> None:
    fixture_path = WORKSPACE_ROOT / "data" / "golden_memory.json"
    payload = json.loads(fixture_path.read_text(encoding="utf-8"))
    require(payload["schema_version"] == "1.0", "data/golden_memory.json should carry schema_version")
    require(isinstance(payload["entries"], list), "data/golden_memory.json should carry entries list")

    import hermes.store.golden_memory_store as store_module

    source = inspect.getsource(store_module)
    require("temp_path.replace(path)" in source, "store should atomically replace the target file")
    require("os.fsync" in source, "store should fsync the temp file before replace")
    require(".write_text(" not in source, "store should not directly write_text to the target file")
    require("threading.RLock" in source and "_locks" in source, "store should use in-memory locks for writes")


def verify_no_execution_dependencies() -> None:
    schema_source = (WORKSPACE_ROOT / "hermes" / "schemas" / "golden_memory.py").read_text(encoding="utf-8")
    store_source = (WORKSPACE_ROOT / "hermes" / "store" / "golden_memory_store.py").read_text(encoding="utf-8")
    combined = schema_source + "\n" + store_source
    forbidden = [
        "PlanExecutor",
        "ProviderExecutor",
        "SkillExecutor",
        "ApplyPreviewGenerator",
        "get_video_provider",
        "get_reviewer_provider",
        "create_plan",
        "execute_plan",
        "retry_attempt",
        "Direct Apply",
    ]
    for token in forbidden:
        require(token not in combined, f"Golden Memory schema/store must not depend on execution component: {token}")


def verify_existing_boundary_regressions() -> None:
    for command in [
        ["python", "scripts\\verify_v2_1_failure_memory.py"],
        ["python", "scripts\\verify_v2_1_candidate_apply_preview.py"],
    ]:
        completed = subprocess.run(command, cwd=str(WORKSPACE_ROOT), capture_output=True, text=True)
        require(completed.returncode == 0, f"{' '.join(command)} failed:\n{completed.stdout}\n{completed.stderr}")


def main() -> int:
    verify_create_approve_deprecate_state_machine()
    verify_dedupe_revision_and_source_lookup()
    verify_match_condition_validation()
    verify_limit_warning_no_auto_delete()
    verify_storage_fixture_and_atomic_source()
    verify_no_execution_dependencies()
    verify_existing_boundary_regressions()
    print("[PASS] create draft with human_approved=false and pinned/source_refs retained")
    print("[PASS] draft approves to approved with human_confirmed confidence and approved_at")
    print("[PASS] approved/deprecated status machine is enforced and deprecated cannot recover")
    print("[PASS] same source draft create is idempotent and avoids duplicate garbage drafts")
    print("[PASS] same source approved allows revision draft with supersedes_approved_id")
    print("[PASS] same source approved rejects approval without supersedes_approved_id")
    print("[PASS] match_condition supports all/any with conditions array validation")
    print("[PASS] approved limit warning returns at 20 without auto-delete")
    print("[PASS] data/golden_memory.json uses wrapped schema_version/entries structure")
    print("[PASS] store source uses atomic replace and in-memory write locks")
    print("[PASS] schema/store have no execution component dependencies")
    print("[PASS] Phase 7 Apply Preview and Phase 8 Failure Memory regressions pass")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
