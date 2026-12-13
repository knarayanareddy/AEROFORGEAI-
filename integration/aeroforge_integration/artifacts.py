"""Fail-closed provenance manifest and ZIP builder for integration runs."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import zipfile

from .provenance import runtime_is_complete

EXCLUDED_PARTS = {".git", "__pycache__", ".cache"}

# Tool state that lands in the run directory only because the job env points
# HOME at the workdir (ezdxf font cache, FLTK preferences). It is never run
# evidence and must not be sealed into the bundle.
EXCLUDED_ROOT_PARTS = {"Library"}

# Server transport logs live in the run directory but are not sealed evidence:
# the raw log is still being appended by the server while the pipeline builds
# the bundle (hashing it would record a hash of a moving target), and the
# trimmed log is derived from it only after the pipeline process exits.
# Both stay downloadable via the API allowlist, outside this manifest.
SERVER_TRANSPORT_LOGS = {"api-runner-raw.log", "api-runner.log"}


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def build_manifest(
    workdir: Path,
    *,
    case: dict[str, object],
    geometry: dict[str, object],
    mesh_gate: dict[str, object],
    solver: dict[str, object],
    verification: dict[str, object] | None = None,
    runtime: dict[str, object] | None = None,
) -> dict[str, object]:
    root = workdir.resolve(strict=True)
    records: list[dict[str, object]] = []
    for path in sorted(root.rglob("*")):
        if not path.is_file() or any(part in EXCLUDED_PARTS for part in path.parts):
            continue
        rel = path.resolve(strict=True).relative_to(root)
        if rel.parts and rel.parts[0] in EXCLUDED_ROOT_PARTS:
            continue
        if path.name == "manifest.json" or path.name == "bundle.zip" or path.name in SERVER_TRANSPORT_LOGS:
            continue
        resolved = path.resolve(strict=True)
        if root not in resolved.parents:
            raise ValueError(f"artifact escapes run directory: {path}")
        records.append({
            "path": resolved.relative_to(root).as_posix(),
            "bytes": resolved.stat().st_size,
            "sha256": sha256(resolved),
        })
    if not records:
        raise ValueError("refusing to create empty run bundle")
    verification_result = verification or {
        "status": "NOT_RUN",
        "passed": False,
        "note": "Solver execution and mesh quality do not establish physics validation; provide an independent, case-appropriate verification record.",
    }
    if verification_result.get("passed") is True and verification_result.get("status") != "PASSED":
        raise ValueError("a passing verification must explicitly use status=PASSED")
    runtime_result = runtime or {
        "image_digest": os.getenv("AEROFORGE_IMAGE_DIGEST", "UNRECORDED"),
        "runner_identity": os.getenv("AEROFORGE_RUNNER_IDENTITY", "UNRECORDED"),
        "provenance_status": "UNRECORDED",
    }
    return {
        "schema": "aeroforge.run-bundle.v1",
        "execution": {
            "runtime": runtime_result,
            "production_gate": "PASSED" if runtime_is_complete(runtime_result) else "BLOCKED",
        },
        "provenance": "EXTERNAL_ENGINE_PIPELINE",
        "case": case,
        "tools": {"cad": geometry.get("tool", {"name": "CadQuery", "version": "2.5.2"}), "mesh": mesh_gate.get("tool"), "solver": solver},
        "inputs": {
            "geometry": geometry.get("step"),
            "mesh": mesh_gate.get("outputs"),
            "case_parameters": case,
        },
        "gates": {
            "mesh_quality": mesh_gate.get("quality"),
            "solver_residuals": solver.get("residual_summary", {}).get("history", {}).get("residual_gate", {"status": "NOT_RUN", "passed": False}),
            "field_diagnostics": solver.get("residual_summary", {}).get("field", {}).get("statistics"),
            "physics_verification": verification_result,
        },
        "artifacts": records,
        "bundle_checksum_note": "The completed ZIP SHA-256 is written in a sibling .sha256 file because the archive cannot contain its own hash.",
        "limitations": [
            "A successful process exit is not evidence of convergence or physical validation.",
            "Legal classification and export eligibility are outside this technical bundle.",
            "API server transport logs (api-runner-raw.log, api-runner.log) are produced outside the sealed bundle and excluded from this manifest; treat them as operator logs, not hashed evidence.",
        ],
    }


def write_bundle(workdir: Path, manifest: dict[str, object], destination: Path) -> str:
    root = workdir.resolve(strict=True)
    manifest_path = root / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    destination.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(destination, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        archive.write(manifest_path, "manifest.json")
        for record in manifest["artifacts"]:
            rel = Path(str(record["path"]))
            if rel.is_absolute() or ".." in rel.parts:
                raise ValueError(f"unsafe artifact path {rel}")
            artifact = (root / rel).resolve(strict=True)
            if root not in artifact.parents or sha256(artifact) != record["sha256"]:
                raise ValueError(f"artifact changed or escaped after manifest generation: {rel}")
            archive.write(artifact, rel.as_posix())
    digest = sha256(destination)
    checksum_path = Path(str(destination) + ".sha256")
    checksum_path.write_text(f"{digest}  {destination.name}\n", encoding="ascii")
    return digest


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workdir", type=Path, required=True)
    parser.add_argument("--geometry", type=Path, required=True)
    parser.add_argument("--mesh-gate", type=Path, required=True)
    parser.add_argument("--solver", type=Path, required=True)
    parser.add_argument("--case", type=Path, required=True)
    parser.add_argument("--verification", type=Path)
    parser.add_argument("--runtime", type=Path, help="JSON runtime/image provenance record")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    geometry = json.loads(args.geometry.read_text())
    mesh_gate = json.loads(args.mesh_gate.read_text())
    solver = json.loads(args.solver.read_text())
    case = json.loads(args.case.read_text())
    verification = json.loads(args.verification.read_text()) if args.verification else None
    runtime = json.loads(args.runtime.read_text()) if args.runtime else None
    manifest = build_manifest(
        args.workdir,
        case=case,
        geometry=geometry,
        mesh_gate=mesh_gate,
        solver=solver,
        verification=verification,
        runtime=runtime,
    )
    digest = write_bundle(args.workdir, manifest, args.out)
    print(json.dumps({"bundle": str(args.out), "sha256": digest, "physics_verification": manifest["gates"]["physics_verification"]["status"]}, indent=2))


if __name__ == "__main__":
    main()
