"""Create a parametric 2-D verification wedge STEP using CadQuery.

This is geometry generation only. STEP export does not establish CAD validity:
the downstream Gmsh import and topology/mesh gates are required.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
from pathlib import Path


def build_step(outdir: Path, theta_deg: float = 10.0) -> dict[str, object]:
    if not math.isfinite(theta_deg) or not 0.0 < theta_deg < 25.0:
        raise ValueError("theta must be finite and in (0, 25) degrees for this verification template")
    try:
        import cadquery as cq
    except ImportError as exc:
        raise RuntimeError("CadQuery is unavailable; install the locked integration dependencies and required OS graphics libraries") from exc

    if getattr(cq, "__version__", None) != "2.5.2":
        raise RuntimeError(f"expected pinned CadQuery 2.5.2, got {getattr(cq, '__version__', 'unknown')}")
    outdir.mkdir(parents=True, exist_ok=True)
    x0, nose_x, ramp_end_x, x1, height = -1.0, 0.0, 1.0, 3.0, 1.0
    ramp_y = math.tan(math.radians(theta_deg)) * (ramp_end_x - nose_x)
    outline = [(x0, 0.0), (nose_x, 0.0), (ramp_end_x, ramp_y), (x1, ramp_y), (x1, height), (x0, height)]
    wire = cq.Workplane("XY").polyline(outline).close().val()
    face = cq.Face.makeFromWires(wire)
    step_path = outdir / "wedge.step"
    cq.exporters.export(face, str(step_path), exportType="STEP")
    digest = hashlib.sha256(step_path.read_bytes()).hexdigest()
    # Geometry tags are descriptive metadata. The Gmsh adapter independently
    # assigns physical groups from the imported boundary coordinates.
    metadata = {
        "schema": "aeroforge.geometry.v1",
        "template": "2d-oblique-wedge",
        "provenance": "CADQUERY_GENERATED",
        "tool": {"name": "CadQuery", "version": cq.__version__},
        "units": "m",
        "parameters": {"theta_deg": theta_deg},
        "expected_bounds_m": {"x": [x0, x1], "y": [0.0, height]},
        "boundary_tags": {
            "inlet": {"plane_x_m": x0},
            "outlet": {"plane_x_m": x1},
            "farfield": {"plane_y_m": height},
            "wall": {"segments": ["forebody", "ramp", "cowl-side"]},
        },
        "step": {"path": step_path.name, "sha256": digest, "bytes": step_path.stat().st_size},
    }
    (outdir / "faces.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
    return metadata


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--outdir", type=Path, default=Path("build/cad-wedge"))
    parser.add_argument("--theta-deg", type=float, default=10.0)
    args = parser.parse_args()
    result = build_step(args.outdir, args.theta_deg)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
