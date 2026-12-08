"""Pipeline diagnostics for an unstructured wedge run: topology gate + extraction.

Two distinct duties, deliberately with different failure semantics:

1. Topology gate (hard fail). Restart rows are matched to the solve mesh by
   PointID *and* actual coordinates — never by row order. A mismatch means
   this restart does not belong to this mesh, so the run is not evidence
   about the case it claims to solve and the pipeline must not seal a bundle.
2. Shock extraction (diagnostic only). The unstructured extractor estimates
   a shock line from the field, but it is not calibrated against a real SU2
   unstructured wedge result, so its `physics_verification` is always
   `NOT_RUN`. An extraction failure (no detectable shock, ambiguous jumps,
   ...) is recorded verbatim in the summary and the verification record;
   it does not abort the bundle, because a bundle that honestly reports
   "diagnostics could not extract a shock" is useful evidence, whereas a
   silent pass would not be.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .unstructured import analyze, read_restart, read_su2_mesh, verify_topology

# Horizontal cut levels as deterministic fractions of the actual mesh
# y-extent. These are diagnostic sampling choices recorded in every summary
# (so a reviewer can reproduce them); they are never tuned against analytic
# shock values and never grade the run.
CUT_FRACTIONS = (0.35, 0.5, 0.65)


def _topology_tolerance(mesh) -> float:
    xs = [node[0] for node in mesh.nodes]
    ys = [node[1] for node in mesh.nodes]
    span = max(max(xs) - min(xs), max(ys) - min(ys), 1e-12)
    # Absorbs restart-CSV print rounding: 1e-7 of the domain span is still
    # orders of magnitude below any mesh spacing used here (smallest target
    # size 5e-3 m), so a genuinely wrong restart/mesh pairing still fails.
    return max(1e-9, span * 1e-7)


def cut_levels(mesh) -> tuple[float, ...]:
    ys = [node[1] for node in mesh.nodes]
    ymin, ymax = min(ys), max(ys)
    return tuple(ymin + fraction * (ymax - ymin) for fraction in CUT_FRACTIONS)


def diagnose(mesh_path: Path, restart_path: Path, *, gamma: float = 1.4) -> dict[str, object]:
    """Verify restart<->mesh topology, then attempt diagnostic shock extraction.

    Raises ValueError (or OSError) if the mesh/restart cannot be read or the
    topology gate fails. Extraction problems are returned, not raised.
    """
    mesh = read_su2_mesh(mesh_path)
    points = read_restart(restart_path, gamma=gamma)
    tolerance = _topology_tolerance(mesh)
    topology = verify_topology(mesh, points, tolerance=tolerance)
    levels = cut_levels(mesh)
    extraction: dict[str, object] | None = None
    extraction_error: str | None = None
    try:
        extraction = analyze(
            mesh, points, y_levels=levels, gamma=gamma, coordinate_tolerance=tolerance
        )
    except ValueError as exc:
        extraction_error = str(exc)
    if extraction is not None:
        verification = dict(extraction["physics_verification"])  # always NOT_RUN until calibrated
    else:
        verification = {
            "status": "NOT_RUN",
            "passed": False,
            "reason": f"unstructured extraction failed: {extraction_error}",
        }
    return {
        "schema": "aeroforge.pipeline-diagnostics.v1",
        "topology": topology,
        "cut_levels_m": list(levels),
        "extraction": extraction,
        "extraction_error": extraction_error,
        "physics_verification": verification,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mesh", type=Path)
    parser.add_argument("restart", type=Path)
    parser.add_argument("--outdir", type=Path, required=True)
    parser.add_argument("--gamma", type=float, default=1.4)
    args = parser.parse_args()
    args.outdir.mkdir(parents=True, exist_ok=True)
    try:
        result = diagnose(args.mesh, args.restart, gamma=args.gamma)
    except (ValueError, OSError) as exc:
        # Hard gate: preserve a machine-readable failure record, exit non-zero
        # so the pipeline refuses to seal a bundle for this run.
        failure = {
            "schema": "aeroforge.topology-summary.v1",
            "status": "FAILED",
            "passed": False,
            "error": str(exc),
            "limitations": [
                "restart rows could not be matched to the solve mesh by PointID and coordinates; "
                "no bundle may claim this restart as evidence for this mesh"
            ],
        }
        (args.outdir / "topology-summary.json").write_text(
            json.dumps(failure, indent=2) + "\n", encoding="utf-8"
        )
        print(f"topology verification FAILED: {exc}", file=sys.stderr)
        raise SystemExit(3)
    (args.outdir / "unstructured-summary.json").write_text(
        json.dumps(result, indent=2) + "\n", encoding="utf-8"
    )
    (args.outdir / "verification.json").write_text(
        json.dumps(result["physics_verification"], indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
