"""Fail-closed unstructured SU2 restart extraction (diagnostic only).

This module maps restart values by PointID and actual coordinates, never by row
order. It interpolates fields onto horizontal cuts through the real mesh
triangles, finds a single pressure jump per cut, and fits the shock line across
several cuts. Every input defect raises instead of producing a number.

It is deliberately NOT a physics verdict: the extractor has not been calibrated
against a real SU2 unstructured wedge result, so every successful analysis emits
`physics_verification: NOT_RUN`. Calibration plus two-grid evidence is required
before any acceptance gate may consume these measurements.
"""
from __future__ import annotations

from dataclasses import dataclass
import csv
import math
from pathlib import Path
from typing import Iterable

REQUIRED_MARKERS = frozenset({"inlet", "outlet", "farfield", "wall"})
MIN_AREA = 1e-14


@dataclass(frozen=True)
class Mesh:
    nodes: tuple[tuple[float, float], ...]
    triangles: tuple[tuple[int, int, int], ...]
    boundaries: dict[str, tuple[tuple[int, int], ...]]

    def verify_markers(self) -> None:
        missing = REQUIRED_MARKERS - set(self.boundaries)
        if missing:
            raise ValueError(f"required physical markers missing: {', '.join(sorted(missing))}")
        mesh_edges: dict[tuple[int, int], int] = {}
        for a, b, c in self.triangles:
            for u, v in ((a, b), (b, c), (c, a)):
                key = tuple(sorted((u, v)))
                mesh_edges[key] = mesh_edges.get(key, 0) + 1
                if mesh_edges[key] > 2:
                    raise ValueError(f"non-manifold edge {key}")
        boundary = {edge for edge, count in mesh_edges.items() if count == 1}
        tagged: set[tuple[int, int]] = set()
        for marker, edges in self.boundaries.items():
            for u, v in edges:
                if u == v or min(u, v) < 0 or max(u, v) >= len(self.nodes):
                    raise ValueError(f"invalid boundary edge in {marker}: {(u, v)}")
                key = tuple(sorted((u, v)))
                if key in tagged:
                    raise ValueError(f"duplicate boundary edge {key}")
                tagged.add(key)
        if tagged != boundary:
            raise ValueError(
                f"boundary markers do not cover the mesh boundary: "
                f"missing={len(boundary - tagged)}, extra={len(tagged - boundary)}"
            )


@dataclass(frozen=True)
class RestartPoint:
    point_id: int
    x: float
    y: float
    rho: float
    mx: float
    my: float
    energy: float

    def state(self, gamma: float) -> tuple[float, float]:
        if not 1.0 < gamma <= 2.0 or not math.isfinite(gamma):
            raise ValueError("gamma must be finite and in (1, 2]")
        if self.rho <= 0:
            raise ValueError(f"point {self.point_id}: non-positive density")
        u, v = self.mx / self.rho, self.my / self.rho
        speed = math.hypot(u, v)
        pressure = (gamma - 1.0) * (self.energy - 0.5 * self.rho * speed * speed)
        if not math.isfinite(pressure) or pressure <= 0:
            raise ValueError(f"point {self.point_id}: non-positive or non-finite pressure")
        temperature_term = gamma * pressure / self.rho
        if temperature_term <= 0:
            raise ValueError(f"point {self.point_id}: non-positive sound-speed squared")
        mach = speed / math.sqrt(temperature_term)
        if not math.isfinite(mach):
            raise ValueError(f"point {self.point_id}: non-finite Mach")
        return pressure, mach


# ── strict readers ────────────────────────────────────────────────────────────

def read_su2_mesh(path: Path) -> Mesh:
    """Parse the exact SU2 2-D format written by mesh.convert_msh22_to_su2."""
    lines = [line.strip() for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
    if not lines or lines[0].split("=", 1)[0].strip() != "NDIME" or int(lines[0].split("=")[1]) != 2:
        raise ValueError("SU2 mesh must start with NDIME= 2")
    index = 1

    def take(key: str) -> int:
        nonlocal index
        if index >= len(lines) or lines[index].split("=", 1)[0].strip() != key:
            raise ValueError(f"expected {key} at mesh line {index + 1}")
        value = int(lines[index].split("=", 1)[1])
        index += 1
        return value

    n_nodes = take("NPOIN")
    nodes: dict[int, tuple[float, float]] = {}
    for _ in range(n_nodes):
        cols = lines[index].split()
        index += 1
        if len(cols) != 3:
            raise ValueError(f"expected x y id node row, got {cols!r}")
        x, y, raw_id = map(float, cols)
        node_id = int(raw_id)
        if node_id != raw_id or node_id in nodes:
            raise ValueError(f"duplicate or non-integer node id {raw_id}")
        if not all(math.isfinite(v) for v in (x, y)):
            raise ValueError(f"non-finite node coordinate for id {node_id}")
        nodes[node_id] = (x, y)
    if sorted(nodes) != list(range(n_nodes)):
        raise ValueError("SU2 node ids must be dense and 0-based")

    n_elements = take("NELEM")
    triangles: list[tuple[int, int, int]] = []
    for _ in range(n_elements):
        cols = list(map(int, lines[index].split()))
        index += 1
        if len(cols) != 4 or cols[0] != 5:
            raise ValueError(f"only linear triangle elements (type 5) are supported: {cols!r}")
        tri = tuple(cols[1:])
        if len(set(tri)) != 3 or any(i < 0 or i >= n_nodes for i in tri):
            raise ValueError(f"invalid triangle connectivity {tri}")
        a, b, c = (nodes[i] for i in tri)
        area = abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2
        if not math.isfinite(area) or area < MIN_AREA:
            raise ValueError(f"degenerate triangle {tri} (area {area:.6g})")
        triangles.append(tri)

    n_markers = take("NMARK")
    boundaries: dict[str, tuple[tuple[int, int], ...]] = {}
    for _ in range(n_markers):
        if not lines[index].startswith("MARKER_TAG="):
            raise ValueError(f"expected MARKER_TAG at mesh line {index + 1}")
        tag = lines[index].split("=", 1)[1].strip()
        index += 1
        if not tag or tag in boundaries:
            raise ValueError(f"empty or duplicate marker tag {tag!r}")
        if not lines[index].startswith("MARKER_ELEMS="):
            raise ValueError(f"expected MARKER_ELEMS at mesh line {index + 1}")
        count = int(lines[index].split("=", 1)[1])
        index += 1
        edges: list[tuple[int, int]] = []
        for _ in range(count):
            cols = list(map(int, lines[index].split()))
            index += 1
            if len(cols) != 3 or cols[0] != 3:
                raise ValueError(f"only line boundary elements (type 3) are supported: {cols!r}")
            edges.append((cols[1], cols[2]))
        boundaries[tag] = tuple(edges)
    if index != len(lines):
        raise ValueError("trailing rows in SU2 mesh")
    mesh = Mesh(tuple(nodes[i] for i in range(n_nodes)), tuple(triangles), boundaries)
    mesh.verify_markers()
    return mesh


def read_restart(path: Path, *, gamma: float = 1.4) -> list[RestartPoint]:
    with path.open(newline="", encoding="utf-8-sig") as stream:
        reader = csv.DictReader(stream)
        if not reader.fieldnames:
            raise ValueError("restart CSV has no header")
        columns = {name.strip().strip('"').lower().replace(" ", ""): name for name in reader.fieldnames if name}
        aliases = {
            "pointid": ("pointid",), "x": ("x",), "y": ("y",),
            "rho": ("density", "rho"), "mx": ("momentum_x", "momentumx", "rhou"),
            "my": ("momentum_y", "momentumy", "rhov"),
            "energy": ("energy", "total_energy", "rhoe"),
        }
        fields: dict[str, str] = {}
        for name, options in aliases.items():
            key = next((columns[o] for o in options if o in columns), None)
            if key is None:
                raise ValueError(f"restart missing required field {name}")
            fields[name] = key
        points: list[RestartPoint] = []
        for row_number, row in enumerate(reader, start=2):
            values: dict[str, float] = {}
            for name, column in fields.items():
                raw = (row.get(column) or "").strip()
                try:
                    value = float(raw)
                except ValueError as exc:
                    raise ValueError(f"restart row {row_number} field {name} is malformed: {raw!r}") from exc
                if not math.isfinite(value):
                    raise ValueError(f"restart row {row_number} field {name} is non-finite")
                values[name] = value
            point_id = int(values["pointid"])
            if point_id != values["pointid"]:
                raise ValueError(f"restart row {row_number} has a non-integer PointID")
            # Validate the thermodynamic state at read time: bad pressure never
            # reaches the extraction stage.
            RestartPoint(point_id, values["x"], values["y"], values["rho"],
                         values["mx"], values["my"], values["energy"]).state(gamma)
            points.append(RestartPoint(point_id, values["x"], values["y"],
                                       values["rho"], values["mx"], values["my"],
                                       values["energy"]))
    return points


def verify_topology(mesh: Mesh, points: Iterable[RestartPoint], *, tolerance: float = 1e-9) -> dict[str, object]:
    """Match restart rows to mesh nodes by id and coordinates, not row order."""
    rows = list(points)
    ids = [p.point_id for p in rows]
    if len(set(ids)) != len(ids):
        raise ValueError("duplicate restart PointID")
    expected = set(range(len(mesh.nodes)))
    if set(ids) != expected:
        raise ValueError(
            f"restart PointID set does not match mesh nodes: "
            f"missing={len(expected - set(ids))}, extra={len(set(ids) - expected)}"
        )
    max_error = 0.0
    for point in rows:
        x, y = mesh.nodes[point.point_id]
        error = math.hypot(point.x - x, point.y - y)
        if not math.isfinite(error) or error > tolerance:
            raise ValueError(
                f"restart point {point.point_id} coordinate mismatch: "
                f"distance {error:.6g} exceeds {tolerance:.6g}"
            )
        max_error = max(max_error, error)
    return {
        "status": "PASSED", "points": len(rows), "max_coordinate_error_m": max_error,
        "ordering_assumed": False, "tolerance_m": tolerance,
    }


# ── unstructured sampling and jump detection ─────────────────────────────────

@dataclass(frozen=True)
class Sample:
    x: float
    pressure: float
    mach: float


def sample_cut(mesh: Mesh, points: list[RestartPoint], y: float, gamma: float) -> list[Sample]:
    """Interpolate nodal fields onto y=const by walking real triangle edges."""
    by_id = {p.point_id: p for p in points}
    out: list[Sample] = []
    for tri in mesh.triangles:
        vertices = [(i, mesh.nodes[i], by_id[i].state(gamma)) for i in tri]
        hits: list[tuple[float, float, float]] = []
        for (i0, p0, f0), (i1, p1, f1) in zip(vertices, vertices[1:] + vertices[:1]):
            y0, y1 = p0[1], p1[1]
            if (y0 <= y < y1) or (y1 <= y < y0):
                fraction = (y - y0) / (y1 - y0)
                x = p0[0] + fraction * (p1[0] - p0[0])
                pressure = f0[0] + fraction * (f1[0] - f0[0])
                mach = f0[1] + fraction * (f1[1] - f0[1])
                hits.append((x, pressure, mach))
                del i0, i1
        if len(hits) == 2:
            lo, hi = sorted(hits)
            if hi[0] == lo[0]:
                # A cut exactly on a mesh line can hit the same vertical edge
                # from both adjacent triangles; that is not a sample.
                continue
            mid = (hi[0] + lo[0]) / 2
            fraction = (mid - lo[0]) / (hi[0] - lo[0])
            pressure = lo[1] + fraction * (hi[1] - lo[1])
            mach = lo[2] + fraction * (hi[2] - lo[2])
            out.append(Sample(mid, pressure, mach))
    out.sort(key=lambda s: s.x)
    if len(out) < 3:
        raise ValueError(f"cut y={y} has only {len(out)} samples; need at least 3")
    for previous, current in zip(out, out[1:]):
        if current.x <= previous.x:
            raise ValueError(f"cut y={y} is not strictly ordered in x")
    if any(not math.isfinite(s.pressure) or s.pressure <= 0 or not math.isfinite(s.mach) for s in out):
        raise ValueError(f"cut y={y} has non-finite or non-positive field values")
    return out


def find_jump(samples: list[Sample], *, min_relative_jump: float) -> dict[str, float]:
    if min_relative_jump <= 0:
        raise ValueError("min_relative_jump must be positive")
    # A shock smeared over one or two triangles produces several adjacent
    # small jumps. Compare windows on each side instead of raw neighbours so
    # one physical jump is counted once, while two separated jumps are still
    # reported as an ambiguous extraction.
    window = 2
    jumps: list[tuple[int, float]] = []
    for i in range(len(samples) - 1):
        left = samples[max(0, i - window) : i + 1]
        right = samples[i + 1 : min(len(samples), i + 2 + window)]
        if len(left) < 2 or len(right) < 2:
            continue
        upstream_window = sum(s.pressure for s in left) / len(left)
        downstream_window = sum(s.pressure for s in right) / len(right)
        relative = abs(downstream_window - upstream_window) / min(upstream_window, downstream_window)
        if math.isfinite(relative):
            jumps.append((i, relative))
    if not jumps:
        raise ValueError("cut has no comparable sample windows")
    best_index, best = max(jumps, key=lambda item: item[1])
    if best < min_relative_jump:
        raise ValueError(f"shock not detected on cut: largest pressure jump {best:.4g}")
    candidates = [i for i, score in jumps if score >= min_relative_jump and score >= 0.5 * best]
    scores = dict(jumps)
    distinct: list[int] = []
    for index in sorted(candidates, key=lambda i: -scores[i]):
        if all(abs(index - other) > window + 1 for other in distinct):
            distinct.append(index)
    if len(distinct) > 1:
        raise ValueError(f"multiple candidate jumps on cut: {len(distinct)}")
    left = samples[max(0, best_index - window) : best_index + 1]
    right = samples[best_index + 1 : best_index + 1 + window]
    upstream = sum(s.pressure for s in left) / len(left)
    downstream = sum(s.pressure for s in right) / len(right)
    return {
        "x": (samples[best_index].x + samples[best_index + 1].x) / 2,
        "pressure_ratio": max(upstream, downstream) / min(upstream, downstream),
        "relative_jump": best,
        "samples": float(len(samples)),
    }


def analyze(
    mesh: Mesh,
    points: list[RestartPoint],
    *,
    y_levels: tuple[float, ...],
    gamma: float = 1.4,
    coordinate_tolerance: float = 1e-9,
    min_relative_jump: float = 0.05,
) -> dict[str, object]:
    """Produce diagnostic measurements. Never issues a physics PASS."""
    if len(y_levels) < 2:
        raise ValueError("at least two horizontal cuts are required to fit a shock line")
    topology = verify_topology(mesh, points, tolerance=coordinate_tolerance)
    hits = []
    ratios: list[float] = []
    samples_total = 0
    for y in y_levels:
        if not math.isfinite(y):
            raise ValueError("cut level is not finite")
        jump = find_jump(sample_cut(mesh, points, y, gamma), min_relative_jump=min_relative_jump)
        hits.append((jump["x"], y))
        ratios.append(jump["pressure_ratio"])
        samples_total += int(jump["samples"])
    xs = [h[0] for h in hits]
    ys = [h[1] for h in hits]
    mean_x, mean_y = sum(xs) / len(xs), sum(ys) / len(ys)
    denominator = sum((value - mean_y) ** 2 for value in ys)
    if denominator <= 0:
        raise ValueError("cut levels are degenerate")
    slope = sum((x - mean_x) * (y - mean_y) for x, y in hits) / denominator
    if not math.isfinite(slope) or abs(slope) < 1e-12:
        raise ValueError("shock line fit is degenerate")
    beta = math.degrees(math.atan2(1.0, slope))
    beta = min(beta, 180.0 - beta)
    return {
        "schema": "aeroforge.unstructured-extraction.v1",
        "topology": topology,
        "method": "PointID+coordinate mapping, triangle-edge linear interpolation, single-jump fit",
        "ordering_assumed": False,
        "shock": {
            "beta_deg_diagnostic": beta,
            "pressure_ratio_diagnostic": sum(ratios) / len(ratios),
            "cuts": len(hits),
            "samples": samples_total,
            "min_relative_jump": min_relative_jump,
        },
        "physics_verification": {
            "status": "NOT_RUN", "passed": False,
            "reason": "extractor is not calibrated against a real SU2 unstructured wedge result",
        },
    }


def main() -> None:
    import argparse
    import json

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mesh", type=Path)
    parser.add_argument("restart", type=Path)
    parser.add_argument("--y-levels", required=True, help="comma-separated horizontal cut levels")
    parser.add_argument("--gamma", type=float, default=1.4)
    args = parser.parse_args()
    levels = tuple(float(value) for value in args.y_levels.split(",") if value.strip())
    report = analyze(read_su2_mesh(args.mesh), read_restart(args.restart, gamma=args.gamma),
                     y_levels=levels, gamma=args.gamma)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
