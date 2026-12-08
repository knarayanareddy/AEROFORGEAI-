"""Strict Gmsh 2.2 ASCII reader, SU2 converter, and first-pass mesh gates.

The parser intentionally accepts only the small subset emitted by the pinned
Gmsh adapter: 2-D linear triangles and line boundary elements. It fails closed
on unknown element types, missing physical groups, duplicate boundary edges,
non-finite points, inverted/degenerate cells, or poor minimum angles.
"""
from __future__ import annotations

from dataclasses import dataclass
import math
from pathlib import Path

REQUIRED_MARKERS = {"inlet", "outlet", "farfield", "wall"}


@dataclass(frozen=True)
class MeshGate:
    nodes: int
    triangles: int
    boundary_edges: int
    min_angle_deg: float
    min_area: float
    markers: dict[str, int]

    def as_dict(self) -> dict[str, object]:
        return {
            "nodes": self.nodes,
            "triangles": self.triangles,
            "boundary_edges": self.boundary_edges,
            "min_angle_deg": self.min_angle_deg,
            "min_area": self.min_area,
            "markers": dict(sorted(self.markers.items())),
            "thresholds": {"minimum_angle_deg": 5.0, "minimum_area_m2": 1e-14},
            "passed": self.min_angle_deg >= 5.0 and self.min_area >= 1e-14,
        }


def _section(lines: list[str], name: str) -> list[str]:
    begin = f"${name}"
    end = f"$End{name}"
    try:
        start = lines.index(begin)
        stop = lines.index(end, start + 1)
    except ValueError as exc:
        raise ValueError(f"MSH file has missing or malformed ${name} section") from exc
    return lines[start + 1 : stop]


def parse_msh22(path: Path) -> tuple[list[tuple[float, float]], list[tuple[int, int, int]], dict[str, list[tuple[int, int]]]]:
    lines = path.read_text(encoding="utf-8").splitlines()
    try:
        fmt = _section(lines, "MeshFormat")
        if not fmt or not fmt[0].startswith("2.2 0 8"):
            raise ValueError("only Gmsh 2.2 ASCII (8-byte floats) is supported")
    except ValueError:
        raise

    names_section = _section(lines, "PhysicalNames")
    if not names_section:
        raise ValueError("MSH has no physical names")
    count = int(names_section[0])
    physical_names: dict[int, str] = {}
    for row in names_section[1 : count + 1]:
        parts = row.split(maxsplit=2)
        if len(parts) != 3:
            raise ValueError(f"invalid physical-name row: {row!r}")
        dimension, tag = int(parts[0]), int(parts[1])
        label = parts[2].strip().strip('"')
        if not label:
            raise ValueError(f"empty physical tag name for {tag}")
        if dimension == 1:
            if tag in physical_names:
                raise ValueError(f"duplicate 1-D physical tag {tag}")
            physical_names[tag] = label
        elif dimension not in (2, 3):
            raise ValueError(f"unsupported physical dimension {dimension}")

    node_rows = _section(lines, "Nodes")
    if not node_rows:
        raise ValueError("MSH has no nodes")
    n_nodes = int(node_rows[0])
    nodes_by_id: dict[int, tuple[float, float]] = {}
    for row in node_rows[1 : n_nodes + 1]:
        cols = row.split()
        if len(cols) != 4:
            raise ValueError(f"expected node id,x,y,z; got {row!r}")
        node_id = int(cols[0])
        x, y, z = map(float, cols[1:])
        if node_id in nodes_by_id or not all(map(math.isfinite, (x, y, z))) or abs(z) > 1e-12:
            raise ValueError(f"duplicate, non-finite, or non-planar node {node_id}")
        nodes_by_id[node_id] = (x, y)
    node_ids = sorted(nodes_by_id)
    if node_ids != list(range(1, n_nodes + 1)):
        raise ValueError("Gmsh node IDs must be dense and 1-based")
    nodes = [nodes_by_id[i] for i in node_ids]

    elem_rows = _section(lines, "Elements")
    n_elements = int(elem_rows[0])
    triangles: list[tuple[int, int, int]] = []
    boundaries: dict[str, list[tuple[int, int]]] = {}
    for row in elem_rows[1 : n_elements + 1]:
        cols = list(map(int, row.split()))
        if len(cols) < 3:
            raise ValueError(f"malformed element row {row!r}")
        _element_id, element_type, n_tags = cols[:3]
        tags = cols[3 : 3 + n_tags]
        conn = cols[3 + n_tags :]
        if len(tags) != n_tags:
            raise ValueError(f"truncated element tags in {row!r}")
        if element_type == 2:
            if len(conn) != 3:
                raise ValueError("only first-order triangles are supported")
            triangles.append(tuple(i - 1 for i in conn))
        elif element_type == 1:
            if len(conn) != 2 or not tags:
                raise ValueError("boundary line is missing its physical group")
            label = physical_names.get(tags[0])
            if label is None:
                raise ValueError(f"boundary uses unknown physical group {tags[0]}")
            boundaries.setdefault(label, []).append((conn[0] - 1, conn[1] - 1))
        else:
            raise ValueError(f"unsupported Gmsh element type {element_type}; expected line(1)/triangle(2)")
    if not triangles:
        raise ValueError("mesh has no triangles")
    for name, edges in boundaries.items():
        if not edges:
            raise ValueError(f"physical marker {name!r} has no boundary edges")
    missing = REQUIRED_MARKERS - boundaries.keys()
    if missing:
        raise ValueError(f"required physical markers missing: {', '.join(sorted(missing))}")

    edge_uses: dict[tuple[int, int], int] = {}
    for tri in triangles:
        if len(set(tri)) != 3 or any(node < 0 or node >= len(nodes) for node in tri):
            raise ValueError(f"invalid triangle connectivity {tri}")
        for a, b in ((tri[0], tri[1]), (tri[1], tri[2]), (tri[2], tri[0])):
            edge = tuple(sorted((a, b)))
            edge_uses[edge] = edge_uses.get(edge, 0) + 1
            if edge_uses[edge] > 2:
                raise ValueError(f"non-manifold edge shared by more than two triangles: {edge}")
    mesh_boundary = {edge for edge, uses in edge_uses.items() if uses == 1}
    physical_boundary: set[tuple[int, int]] = set()
    for marker, edges in boundaries.items():
        for a, b in edges:
            if a < 0 or b < 0 or a >= len(nodes) or b >= len(nodes) or a == b:
                raise ValueError(f"invalid boundary connectivity in {marker}: {(a, b)}")
            edge = tuple(sorted((a, b)))
            if edge in physical_boundary:
                raise ValueError(f"duplicate boundary edge across physical groups: {edge}")
            physical_boundary.add(edge)
    missing_edges = mesh_boundary - physical_boundary
    extra_edges = physical_boundary - mesh_boundary
    if missing_edges or extra_edges:
        raise ValueError(f"physical groups do not exactly cover mesh boundary; missing={len(missing_edges)}, extra={len(extra_edges)}")
    return nodes, triangles, boundaries


def _triangle_quality(nodes: list[tuple[float, float]], tri: tuple[int, int, int]) -> tuple[float, float]:
    if len(set(tri)) != 3 or any(i < 0 or i >= len(nodes) for i in tri):
        raise ValueError(f"invalid triangle connectivity {tri}")
    a, b, c = (nodes[i] for i in tri)
    cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    area = abs(cross) / 2
    if not math.isfinite(area) or area <= 0:
        raise ValueError(f"degenerate triangle {tri}")
    lengths = [math.dist(a, b), math.dist(b, c), math.dist(c, a)]
    angles = []
    for opposite, side1, side2 in ((lengths[1], lengths[0], lengths[2]), (lengths[2], lengths[0], lengths[1]), (lengths[0], lengths[1], lengths[2])):
        cosine = max(-1.0, min(1.0, (side1**2 + side2**2 - opposite**2) / (2 * side1 * side2)))
        angles.append(math.degrees(math.acos(cosine)))
    return min(angles), area


def convert_msh22_to_su2(source: Path, destination: Path, *, minimum_angle_deg: float = 5.0) -> MeshGate:
    nodes, triangles, boundaries = parse_msh22(source)
    oriented: list[tuple[int, int, int]] = []
    for a, b, c in triangles:
        pa, pb, pc = nodes[a], nodes[b], nodes[c]
        cross = (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0])
        oriented.append((a, b, c) if cross > 0 else (a, c, b))
    triangles = oriented
    qualities = [_triangle_quality(nodes, tri) for tri in triangles]
    min_angle = min(q[0] for q in qualities)
    min_area = min(q[1] for q in qualities)
    if min_angle < minimum_angle_deg:
        raise ValueError(f"mesh minimum angle {min_angle:.3f}° is below {minimum_angle_deg:.3f}° gate")
    if min_area < 1e-14:
        raise ValueError(f"mesh minimum triangle area {min_area:.6g} m² is below 1e-14 gate")

    out = ["NDIME= 2", f"NPOIN= {len(nodes)}"]
    out.extend(f"{x:.16e} {y:.16e} {i}" for i, (x, y) in enumerate(nodes))
    out.append(f"NELEM= {len(triangles)}")
    out.extend(f"5 {a} {b} {c}" for a, b, c in triangles)
    out.append(f"NMARK= {len(boundaries)}")
    for marker, edges in sorted(boundaries.items()):
        out.extend((f"MARKER_TAG= {marker}", f"MARKER_ELEMS= {len(edges)}"))
        out.extend(f"3 {a} {b}" for a, b in edges)
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text("\n".join(out) + "\n", encoding="utf-8")
    return MeshGate(
        nodes=len(nodes), triangles=len(triangles),
        boundary_edges=sum(map(len, boundaries.values())), min_angle_deg=min_angle,
        min_area=min_area, markers={name: len(edges) for name, edges in boundaries.items()},
    )
