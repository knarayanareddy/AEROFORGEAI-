"""Import the tagged STEP, mesh it with Gmsh, and emit gated SU2 2-D mesh."""
from __future__ import annotations

import argparse
import hashlib
import json
import math
from pathlib import Path

from .mesh import convert_msh22_to_su2


def mesh_step(step_path: Path, outdir: Path, *, target_size_m: float = 0.04, min_angle_deg: float = 5.0) -> dict[str, object]:
    if not step_path.is_file() or step_path.stat().st_size == 0:
        raise ValueError(f"STEP input missing or empty: {step_path}")
    if not math.isfinite(target_size_m) or not 0.005 <= target_size_m <= 0.25:
        raise ValueError("target mesh size must be in [0.005, 0.25] m")
    try:
        import gmsh
    except ImportError as exc:
        raise RuntimeError("Gmsh is optional; install integration[cad] or use the pinned container") from exc

    outdir.mkdir(parents=True, exist_ok=True)
    msh_path = outdir / "wedge.msh"
    su2_path = outdir / "wedge.su2"
    gmsh_log: list[str] = []
    gmsh.initialize()
    try:
        # Keep stdout pure JSON so the caller's summary file parses; console
        # messages are captured from the logger and embedded instead.
        gmsh.option.setNumber("General.Terminal", 0)
        gmsh.logger.start()
        gmsh.option.setNumber("Mesh.MshFileVersion", 2.2)
        gmsh.option.setNumber("Mesh.Binary", 0)
        gmsh.option.setNumber("Mesh.ElementOrder", 1)
        gmsh.option.setNumber("Mesh.Algorithm", 6)
        gmsh.option.setNumber("Mesh.MeshSizeMin", target_size_m * 0.3)
        gmsh.option.setNumber("Mesh.MeshSizeMax", target_size_m)
        gmsh.model.add("aeroforge-tagged-wedge")
        gmsh.model.occ.importShapes(str(step_path), highestDimOnly=True)
        gmsh.model.occ.synchronize()
        surfaces = gmsh.model.getEntities(2)
        curves = gmsh.model.getEntities(1)
        if len(surfaces) != 1 or len(curves) < 4:
            raise ValueError(f"expected one planar face and at least four boundary curves; got {len(surfaces)} faces/{len(curves)} curves")
        xmin = min(gmsh.model.getBoundingBox(1, tag)[0] for _, tag in curves)
        xmax = max(gmsh.model.getBoundingBox(1, tag)[3] for _, tag in curves)
        ymin = min(gmsh.model.getBoundingBox(1, tag)[1] for _, tag in curves)
        ymax = max(gmsh.model.getBoundingBox(1, tag)[4] for _, tag in curves)
        span = max(xmax - xmin, ymax - ymin, 1.0)
        tol = span * 1e-7
        groups: dict[str, list[int]] = {"inlet": [], "outlet": [], "farfield": [], "wall": []}
        for _, tag in curves:
            x0, y0, _z0, x1, y1, _z1 = gmsh.model.getBoundingBox(1, tag)
            if abs(x0 - xmin) <= tol and abs(x1 - xmin) <= tol:
                groups["inlet"].append(tag)
            elif abs(x0 - xmax) <= tol and abs(x1 - xmax) <= tol:
                groups["outlet"].append(tag)
            elif abs(y0 - ymax) <= tol and abs(y1 - ymax) <= tol:
                groups["farfield"].append(tag)
            else:
                groups["wall"].append(tag)
        if any(not entities for entities in groups.values()):
            raise ValueError(f"could not resolve all boundary tags from STEP extents: {groups}")
        for physical_id, (name, entities) in enumerate(groups.items(), start=1):
            gmsh.model.addPhysicalGroup(1, entities, physical_id)
            gmsh.model.setPhysicalName(1, physical_id, name)
        gmsh.model.addPhysicalGroup(2, [tag for _, tag in surfaces], 5)
        gmsh.model.setPhysicalName(2, 5, "fluid")
        if gmsh.__version__ != "4.13.1":
            raise RuntimeError(f"expected pinned Gmsh 4.13.1, got {gmsh.__version__}")
        gmsh.model.mesh.generate(2)
        gmsh.write(str(msh_path))
        gmsh_log = gmsh.logger.get()
    finally:
        gmsh.finalize()

    gate = convert_msh22_to_su2(msh_path, su2_path, minimum_angle_deg=min_angle_deg)
    result: dict[str, object] = {
        "schema": "aeroforge.mesh-gate.v1",
        "provenance": "GMSH_GENERATED",
        "tool": {"name": "Gmsh", "version": "4.13.1"},
        "input": {"path": step_path.name, "sha256": hashlib.sha256(step_path.read_bytes()).hexdigest()},
        "outputs": {
            "msh": {"path": msh_path.name, "sha256": hashlib.sha256(msh_path.read_bytes()).hexdigest()},
            "su2": {"path": su2_path.name, "sha256": hashlib.sha256(su2_path.read_bytes()).hexdigest()},
        },
        "target_size_m": target_size_m,
        "gmsh_log": gmsh_log,
        "quality": gate.as_dict(),
        "passed": gate.min_angle_deg >= min_angle_deg and gate.min_area >= 1e-14,
        "limitations": ["first-order 2-D triangles; no boundary-layer inflation", "minimum-angle gate is a basic screen, not full mesh-independence evidence"],
    }
    if not result["passed"]:
        raise ValueError("Gmsh mesh failed quality gates")
    (outdir / "mesh-gate.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("step", type=Path)
    parser.add_argument("--outdir", type=Path, default=Path("build/gmsh-wedge"))
    parser.add_argument("--target-size-m", type=float, default=0.04)
    parser.add_argument("--min-angle-deg", type=float, default=5.0)
    args = parser.parse_args()
    print(json.dumps(mesh_step(args.step, args.outdir, target_size_m=args.target_size_m, min_angle_deg=args.min_angle_deg), indent=2))


if __name__ == "__main__":
    main()
