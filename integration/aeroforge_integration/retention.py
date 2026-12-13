"""Conservative artifact-retention primitives.

Deletion is explicit and dry-run by default. The production scheduler should
select expired PostgreSQL artifact rows first, verify tenant/legal holds, delete
the object from the durable store, then delete metadata in a transaction-safe
workflow. This local helper only operates on content-addressed files.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
import time


@dataclass(frozen=True)
class RetentionCandidate:
    path: Path
    age_seconds: float
    bytes: int


def find_expired(root: Path, *, older_than_days: int, now: float | None = None) -> list[RetentionCandidate]:
    if older_than_days < 1:
        raise ValueError("older_than_days must be positive")
    current = time.time() if now is None else now
    cutoff = current - older_than_days * 86400
    candidates: list[RetentionCandidate] = []
    for path in root.rglob("*"):
        if not path.is_file() or path.name.startswith("."):
            continue
        stat = path.stat()
        if stat.st_mtime < cutoff:
            candidates.append(RetentionCandidate(path, current - stat.st_mtime, stat.st_size))
    return candidates


def delete_candidates(candidates: list[RetentionCandidate], *, confirm: bool = False) -> int:
    if not confirm:
        raise PermissionError("retention deletion requires explicit confirm=True")
    deleted = 0
    for candidate in candidates:
        candidate.path.unlink(missing_ok=True)
        deleted += 1
    return deleted


def retention_record(*, root: Path, older_than_days: int, candidates: list[RetentionCandidate], deleted: int, dry_run: bool) -> dict[str, object]:
    return {
        "schema": "aeroforge.retention.v1",
        "created_utc": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "root": str(root),
        "older_than_days": older_than_days,
        "dry_run": dry_run,
        "candidate_count": len(candidates),
        "deleted_count": deleted,
        "candidates": [{"path": str(item.path), "bytes": item.bytes, "age_seconds": item.age_seconds} for item in candidates],
    }
