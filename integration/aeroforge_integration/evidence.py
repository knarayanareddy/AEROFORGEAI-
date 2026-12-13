"""Fail-closed release evidence checks for external-engine runs.

This module deliberately does not infer a PASS from process exit status. A
production CFD evidence set needs immutable runtime identity, two distinct grids,
valid manifests, topology, residual, and calibrated physics PASS on every grid.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

from .provenance import runtime_is_complete


REQUIRED_RUN_STATUSES = {
    "topology": "PASSED",
    "residual": "PASSED",
    "physics": "PASSED",
}


def _size_slug(size: float) -> str:
    return f"size-{size:.12g}".replace(".", "p")


def _load(path: Path) -> dict[str, Any] | None:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return value if isinstance(value, dict) else None


def _runtime_complete(manifest: dict[str, Any]) -> bool:
    execution = manifest.get("execution")
    return isinstance(execution, dict) and runtime_is_complete(execution.get("runtime"))


def inspect_run(workdir: Path) -> dict[str, Any]:
    manifest_path = workdir / "manifest.json"
    manifest = _load(manifest_path)
    solver = _load(workdir / "solver.json") or {}
    topology = _load(workdir / "topology-summary.json") or {}
    verification = _load(workdir / "verification.json") or {}
    residual = ((solver.get("residual_summary") or {}).get("history") or {}).get("residual_gate") or {}
    statuses = {
        "topology": topology.get("status", "MISSING"),
        "residual": residual.get("status", "MISSING"),
        "physics": verification.get("status", "MISSING"),
    }
    issues: list[str] = []
    if manifest is None:
        issues.append("manifest.json is missing or malformed")
    else:
        execution = manifest.get("execution")
        if not _runtime_complete(manifest):
            issues.append("immutable runtime identity is missing")
        if not isinstance(execution, dict) or execution.get("production_gate") != "PASSED":
            issues.append("manifest production gate is not PASSED")
        artifacts = manifest.get("artifacts")
        if not isinstance(artifacts, list) or not artifacts:
            issues.append("manifest has no artifact records")
        else:
            for record in artifacts:
                if not isinstance(record, dict):
                    issues.append("manifest contains a malformed artifact record")
                    continue
                path = record.get("path")
                expected = record.get("sha256")
                if not isinstance(path, str) or not isinstance(expected, str):
                    issues.append("manifest artifact lacks path or sha256")
                    continue
                artifact = (workdir / path).resolve()
                if workdir.resolve() not in artifact.parents or not artifact.is_file():
                    issues.append(f"manifest artifact is missing or escapes workdir: {path}")
                    continue
                actual = hashlib.sha256(artifact.read_bytes()).hexdigest()
                if actual != expected:
                    issues.append(f"manifest hash mismatch: {path}")
    gate_records = {
        "topology": topology,
        "residual": residual,
        "physics": verification,
    }
    for name, expected in REQUIRED_RUN_STATUSES.items():
        record = gate_records[name]
        if statuses[name] != expected or record.get("passed") is not True:
            issues.append(f"{name} gate is {statuses[name]}, expected {expected} with passed=true")
    return {
        "workdir": str(workdir),
        "statuses": statuses,
        "manifest_present": manifest is not None,
        "passed": not issues,
        "issues": issues,
    }


def evaluate_matrix(root: Path, sizes: list[float]) -> dict[str, Any]:
    if len(sizes) < 2 or len(set(sizes)) < 2:
        raise ValueError("at least two distinct mesh sizes are required")
    runs = []
    for size in sizes:
        slug = _size_slug(size)
        runs.append({"target_mesh_size_m": size, **inspect_run(root / slug)})
    issues = []
    if not all(run["passed"] for run in runs):
        issues.append("one or more mesh-resolution runs failed a required evidence gate")
    return {
        "schema": "aeroforge.wedge-evidence.v1",
        "runs": runs,
        "mesh_sizes_m": sizes,
        "status": "PASSED" if not issues else "BLOCKED",
        "passed": not issues,
        "issues": issues,
    }


def main() -> int:
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--sizes", default="0.08,0.04")
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    sizes = [float(value.strip()) for value in args.sizes.split(",") if value.strip()]
    result = evaluate_matrix(args.root.resolve(), sizes)
    text = json.dumps(result, indent=2, sort_keys=True) + "\n"
    if args.out:
        args.out.write_text(text, encoding="utf-8")
    print(text, end="")
    return 0 if result["passed"] else 3


if __name__ == "__main__":
    raise SystemExit(main())
