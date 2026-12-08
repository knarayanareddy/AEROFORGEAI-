#!/usr/bin/env python3
"""Summarize spatial SU2 residual hotspots in an ASCII legacy VTK file.

The case must request VOLUME_OUTPUT=(..., RESIDUAL). SU2's vol_solution.vtk
then carries pointwise Residual_Energy and Residual_Density arrays. This tool
checks the expected row-major structured point order before mapping hotspots to
(i,j), and reports how much of the energy-residual squared norm sits near the
upper boundary and downstream exit.
"""
from __future__ import annotations

import argparse
import math
import statistics
from pathlib import Path


def _read_values(lines: list[str], line_index: int, count: int) -> tuple[list[float], int]:
    values: list[float] = []
    while len(values) < count and line_index < len(lines):
        try:
            values.extend(float(token) for token in lines[line_index].split())
        except ValueError as exc:
            raise ValueError(f"expected numeric VTK data at line {line_index + 1}") from exc
        line_index += 1
    if len(values) != count:
        raise ValueError(f"VTK array is truncated: expected {count} values, got {len(values)}")
    return values, line_index


def read_vtk(path: Path, nx: int, ny: int) -> tuple[list[tuple[float, float]], dict[str, list[float]]]:
    lines = path.read_text(encoding="utf-8").splitlines()
    points_line = next((i for i, line in enumerate(lines) if line.startswith("POINTS ")), None)
    if points_line is None:
        raise ValueError("VTK file has no POINTS section")
    point_count = int(lines[points_line].split()[1])
    expected_points = (nx + 1) * (ny + 1)
    if point_count != expected_points:
        raise ValueError(f"VTK has {point_count} points; {nx}x{ny} requires {expected_points}")
    xyz, _ = _read_values(lines, points_line + 1, point_count * 3)
    points = [(xyz[3 * k], xyz[3 * k + 1]) for k in range(point_count)]

    # SU2's structured VTK export is expected to preserve row-major point IDs.
    # Verify x is constant down each column before using k=j*(nx+1)+i.
    coordinate_tol = 2e-6
    for j in range(ny + 1):
        for i in range(nx + 1):
            k = j * (nx + 1) + i
            if abs(points[k][0] - points[i][0]) > coordinate_tol:
                raise ValueError(f"VTK point order is not row-major at i={i}, j={j}")

    point_data_line = next((i for i, line in enumerate(lines) if line.startswith("POINT_DATA ")), None)
    if point_data_line is None or int(lines[point_data_line].split()[1]) != point_count:
        raise ValueError("VTK POINT_DATA count is missing or disagrees with POINTS")

    arrays: dict[str, list[float]] = {}
    i = point_data_line + 1
    while i < len(lines):
        cells = lines[i].split()
        if not cells:
            i += 1
            continue
        if cells[0] == "SCALARS":
            name = cells[1]
            components = int(cells[3]) if len(cells) > 3 else 1
            values, i = _read_values(lines, i + 2, point_count * components)
            if components == 1:
                arrays[name] = values
        elif cells[0] == "VECTORS":
            name = cells[1]
            values, i = _read_values(lines, i + 1, point_count * 3)
            arrays[name] = values
        else:
            i += 1

    for name in ("Residual_Energy", "Residual_Density", "Residual_Momentum"):
        if name not in arrays:
            raise ValueError(f"VTK lacks {name}; enable RESIDUAL in VOLUME_OUTPUT")
    if len(arrays["Residual_Momentum"]) != point_count * 3:
        raise ValueError("Residual_Momentum must have three components per point")
    return points, arrays


def rms(values: list[float]) -> float:
    return math.sqrt(sum(value * value for value in values) / len(values))


def cell_quality(points: list[tuple[float, float]], nx: int, ny: int) -> list[tuple[float, float, float, float]]:
    """Return (edge aspect ratio, minimum angle, center x, center y) per quad."""
    result: list[tuple[float, float, float, float]] = []
    for j in range(ny):
        for i in range(nx):
            ids = [j * (nx + 1) + i, j * (nx + 1) + i + 1,
                   (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i]
            quad = [points[k] for k in ids]
            lengths = []
            angles = []
            for k, (x, y) in enumerate(quad):
                prev = quad[(k - 1) % 4]
                nxt = quad[(k + 1) % 4]
                a = (prev[0] - x, prev[1] - y)
                b = (nxt[0] - x, nxt[1] - y)
                la = math.hypot(*a)
                lb = math.hypot(*b)
                lengths.append(lb)
                cosine = max(-1.0, min(1.0, (a[0] * b[0] + a[1] * b[1]) / (la * lb)))
                angles.append(math.degrees(math.acos(cosine)))
            result.append((max(lengths) / min(lengths), min(angles),
                           sum(x for x, _ in quad) / 4, sum(y for _, y in quad) / 4))
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("vtk", type=Path, help="SU2 ASCII vol_solution.vtk with residual fields")
    parser.add_argument("--nx", type=int, required=True, help="structured x-cell count")
    parser.add_argument("--ny", type=int, required=True, help="structured y-cell count")
    parser.add_argument("--top-rows", type=int, default=3, help="number of uppermost nodal rows to group")
    parser.add_argument("--last-x-fraction", type=float, default=0.2, help="fraction of x-domain treated as downstream region")
    parser.add_argument("--top", type=int, default=12, help="number of absolute energy-residual hotspots to list")
    args = parser.parse_args()
    if args.nx < 2 or args.ny < 2 or not (1 <= args.top_rows <= args.ny + 1):
        parser.error("nx, ny must be >= 2 and top-rows must be in [1, ny+1]")
    if not (0 < args.last_x_fraction < 1) or args.top < 1:
        parser.error("last-x-fraction must be in (0,1) and top must be positive")

    points, fields = read_vtk(args.vtk, args.nx, args.ny)
    energy = fields["Residual_Energy"]
    density = fields["Residual_Density"]
    momentum_components = fields["Residual_Momentum"]
    momentum = [math.sqrt(sum(momentum_components[3 * k + d] ** 2 for d in range(3)))
                for k in range(len(points))]
    n_points = len(points)
    if not all(math.isfinite(value) for value in energy + density + momentum_components):
        raise ValueError("residual field contains a non-finite value")

    total_energy_sq = sum(value * value for value in energy)
    x_min = min(x for x, _ in points)
    x_max = max(x for x, _ in points)
    downstream_x_min = x_max - args.last_x_fraction * (x_max - x_min)

    def region(indices: list[int]) -> tuple[float, float, float]:
        values = [energy[k] for k in indices]
        sq = sum(value * value for value in values)
        return rms(values), max(abs(value) for value in values), sq / total_energy_sq

    top_indices = [
        j * (args.nx + 1) + i
        for j in range(max(0, args.ny + 1 - args.top_rows), args.ny + 1)
        for i in range(args.nx + 1)
    ]
    upper_downstream = [
        k for k in top_indices if points[k][0] >= downstream_x_min
    ]
    interior = [
        j * (args.nx + 1) + i
        for j in range(1, args.ny)
        for i in range(1, args.nx)
    ]

    print(f"Points: {n_points} ({args.nx}x{args.ny} structured cells)")
    print(f"Residual_Energy RMS: {rms(energy):.6g} (log10 {math.log10(rms(energy)):.6f})")
    print(f"Residual_Density RMS: {rms(density):.6g} (log10 {math.log10(rms(density)):.6f})")
    print(f"Residual_Momentum magnitude RMS: {rms(momentum):.6g}")
    for label, ids in ((f"top {args.top_rows} rows", top_indices),
                       (f"top {args.top_rows} rows, downstream", upper_downstream),
                       ("interior nodes", interior)):
        print(f"{label}: RMS(|Momentum|)={rms([momentum[k] for k in ids]):.6g}, "
              f"max|Rho|={max(abs(density[k]) for k in ids):.6g}, "
              f"max|Momentum|={max(momentum[k] for k in ids):.6g}")
    for label, ids in ((f"top {args.top_rows} rows", top_indices),
                       (f"top {args.top_rows} rows, downstream x >= {downstream_x_min:.6g}", upper_downstream),
                       ("interior nodes", interior)):
        region_rms, region_max, share = region(ids)
        print(f"{label}: RMS(E)={region_rms:.6g}, max|E|={region_max:.6g}, squared-norm share={100*share:.2f}%")

    quality = cell_quality(points, args.nx, args.ny)
    aspect = [cell[0] for cell in quality]
    min_angle = [cell[1] for cell in quality]
    print(f"Cell edge-aspect ratio: median={statistics.median(aspect):.6g}, "
          f"p99={sorted(aspect)[int(0.99 * (len(aspect) - 1))]:.6g}, max={max(aspect):.6g}")
    print(f"Cell minimum angle: min={min(min_angle):.6g} degrees, "
          f"p1={sorted(min_angle)[int(0.01 * (len(min_angle) - 1))]:.6g} degrees")
    # Treat each cell's four vertices as a simple proxy for its local residual;
    # report overlap by ranking cells separately on residual proxy and geometry.
    cell_energy = []
    for j in range(args.ny):
        for i in range(args.nx):
            vertices = [j * (args.nx + 1) + i, j * (args.nx + 1) + i + 1,
                        (j + 1) * (args.nx + 1) + i + 1, (j + 1) * (args.nx + 1) + i]
            proxy = math.sqrt(sum(energy[k] ** 2 for k in vertices) / 4)
            cell_energy.append(proxy)
    quality_order = sorted(range(len(quality)), key=lambda k: quality[k][0], reverse=True)
    residual_order = sorted(range(len(cell_energy)), key=lambda k: cell_energy[k], reverse=True)
    for count in (10, 100):
        geometry_hot = set(quality_order[:count])
        residual_hot = set(residual_order[:count])
        print(f"Top {count} by edge aspect vs top {count} by residual proxy: "
              f"{len(geometry_hot & residual_hot)} overlapping cells")
    print("Worst-aspect cells (edge ratio; minimum angle; center; residual proxy):")
    for cell_id in quality_order[:args.top]:
        i, j = cell_id % args.nx, cell_id // args.nx
        ratio, angle, cx, cy = quality[cell_id]
        print(f"  cell={cell_id:5d} i={i:3d} j={j:3d} aspect={ratio:.6g} "
              f"min_angle={angle:.3f} x={cx:.6f} y={cy:.6f} "
              f"resE_proxy={cell_energy[cell_id]:.6g}")

    print("Largest |Residual_Energy| nodes:")
    energy_hotspots = sorted(range(n_points), key=lambda k: abs(energy[k]), reverse=True)[:args.top]
    for k in energy_hotspots:
        i = k % (args.nx + 1)
        j = k // (args.nx + 1)
        x, y = points[k]
        print(f"  point={k:5d} i={i:3d} j={j:3d} x={x: .6f} y={y: .6f} "
              f"resE={energy[k]: .6g} resRho={density[k]: .6g} "
              f"resMomentumMagnitude={momentum[k]: .6g}")
    momentum_hotspots = sorted(range(n_points), key=lambda k: momentum[k], reverse=True)[:args.top]
    print("Largest residual-momentum magnitudes:")
    for k in momentum_hotspots:
        i, j = k % (args.nx + 1), k // (args.nx + 1)
        x, y = points[k]
        print(f"  point={k:5d} i={i:3d} j={j:3d} x={x: .6f} y={y: .6f} "
              f"resMomentumMagnitude={momentum[k]: .6g} resE={energy[k]: .6g} "
              f"resRho={density[k]: .6g}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
