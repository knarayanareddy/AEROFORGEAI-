"""Fail-closed tests for the unstructured restart extractor (diagnostics only)."""
import math
from pathlib import Path
import tempfile
import unittest

from aeroforge_integration.unstructured import (
    Mesh,
    RestartPoint,
    analyze,
    find_jump,
    read_restart,
    read_su2_mesh,
    sample_cut,
    verify_topology,
)

GAMMA = 1.4


def grid_mesh(nx: int = 12, ny: int = 5, spacing: float = 0.1) -> Mesh:
    nodes = tuple((i * spacing, j * spacing) for j in range(ny) for i in range(nx))
    index = lambda i, j: j * nx + i
    triangles = []
    for j in range(ny - 1):
        for i in range(nx - 1):
            a, b = index(i, j), index(i + 1, j)
            c, d = index(i, j + 1), index(i + 1, j + 1)
            triangles.extend(((a, b, d), (a, d, c)))
    boundaries = {
        "wall": tuple((index(i, 0), index(i + 1, 0)) for i in range(nx - 1)),
        "farfield": tuple((index(i, ny - 1), index(i + 1, ny - 1)) for i in range(nx - 1)),
        "inlet": tuple((index(0, j), index(0, j + 1)) for j in range(ny - 1)),
        "outlet": tuple((index(nx - 1, j), index(nx - 1, j + 1)) for j in range(ny - 1)),
    }
    return Mesh(nodes, tuple(triangles), boundaries)


def points_for(mesh: Mesh, field) -> list[RestartPoint]:
    out = []
    for point_id, (x, y) in enumerate(mesh.nodes):
        pressure = field(x, y)
        out.append(RestartPoint(point_id, x, y, 1.0, 0.0, 0.0, pressure / (GAMMA - 1.0)))
    return out


def step_field(x: float, y: float, *, slope: float = 0.2, intercept: float = 0.4,
               low: float = 1.0, high: float = 1.2) -> float:
    return high if x > intercept + slope * y else low


def write_restart(path: Path, points: list[RestartPoint]) -> None:
    lines = ["PointID,X,Y,Density,MomentumX,MomentumY,Energy"]
    for p in points:
        lines.append(f"{p.point_id},{p.x},{p.y},{p.rho},{p.mx},{p.my},{p.energy}")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def su2_text(mesh: Mesh) -> str:
    lines = ["NDIME= 2", f"NPOIN= {len(mesh.nodes)}"]
    lines.extend(f"{x} {y} {i}" for i, (x, y) in enumerate(mesh.nodes))
    lines.append(f"NELEM= {len(mesh.triangles)}")
    lines.extend(f"5 {a} {b} {c}" for a, b, c in mesh.triangles)
    lines.append(f"NMARK= {len(mesh.boundaries)}")
    for tag, edges in sorted(mesh.boundaries.items()):
        lines.append(f"MARKER_TAG= {tag}")
        lines.append(f"MARKER_ELEMS= {len(edges)}")
        lines.extend(f"3 {a} {b}" for a, b in edges)
    return "\n".join(lines) + "\n"


class UnstructuredExtractionTests(unittest.TestCase):
    def setUp(self):
        self.mesh = grid_mesh(nx=24, ny=9, spacing=0.05)
        self.points = points_for(self.mesh, step_field)
        self.levels = (0.075, 0.175, 0.275, 0.375)

    def test_shuffled_rows_and_reordered_nodes_are_mapped_by_id(self):
        shuffled = list(reversed(self.points))
        report = analyze(self.mesh, shuffled, y_levels=self.levels, gamma=GAMMA)
        self.assertEqual(report["topology"]["status"], "PASSED")
        self.assertFalse(report["topology"]["ordering_assumed"])
        self.assertEqual(report["physics_verification"]["status"], "NOT_RUN")
        self.assertFalse(report["physics_verification"]["passed"])

    def test_diagnostic_beta_and_pressure_ratio_match_the_synthetic_shock(self):
        report = analyze(self.mesh, self.points, y_levels=self.levels, gamma=GAMMA)
        expected_beta = math.degrees(math.atan(1.0 / 0.2))
        self.assertLess(abs(report["shock"]["beta_deg_diagnostic"] - expected_beta), 5.0)
        self.assertGreater(report["shock"]["pressure_ratio_diagnostic"], 1.12)
        self.assertLess(report["shock"]["pressure_ratio_diagnostic"], 1.22)
        self.assertGreater(report["shock"]["samples"], 0)

    def test_missing_node_fails_closed(self):
        with self.assertRaises(ValueError):
            verify_topology(self.mesh, self.points[:-1])

    def test_duplicate_ids_fail_closed(self):
        with self.assertRaises(ValueError):
            verify_topology(self.mesh, self.points[:-1] + [self.points[0]])

    def test_coordinate_mismatch_fails_closed(self):
        bad = [RestartPoint(p.point_id, p.x + 0.01, p.y, p.rho, p.mx, p.my, p.energy)
               for p in self.points]
        with self.assertRaises(ValueError):
            verify_topology(self.mesh, bad)

    def test_non_finite_and_malformed_fields_fail_at_read(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "restart.csv"
            bad = list(self.points)
            bad[3] = RestartPoint(3, math.nan, bad[3].y, 1.0, 0.0, 0.0, bad[3].energy)
            write_restart(path, bad)
            with self.assertRaises(ValueError):
                read_restart(path, gamma=GAMMA)
            path.write_text("PointID,X,Y,Density,MomentumX,MomentumY,Energy\n1,0,0,not-a-number,0,0,1\n")
            with self.assertRaises(ValueError):
                read_restart(path, gamma=GAMMA)

    def test_pressure_nonpositivity_fails_closed(self):
        bad = points_for(self.mesh, lambda x, y: -1.0)
        with self.assertRaises(ValueError):
            analyze(self.mesh, bad, y_levels=self.levels, gamma=GAMMA)

    def test_degenerate_mesh_cell_fails_closed(self):
        nodes = self.mesh.nodes[:3]
        degenerate = Mesh(nodes, ((0, 1, 2),), {
            "wall": ((0, 1),), "farfield": ((1, 2),),
            "inlet": ((2, 0),), "outlet": (),
        })
        with self.assertRaises(ValueError):
            read_su2_mesh(self._mesh_path(degenerate))

    def test_wrong_boundary_markers_fail_closed(self):
        boundaries = dict(self.mesh.boundaries)
        boundaries["wall"] = boundaries.pop("inlet")
        with self.assertRaises(ValueError):
            Mesh(self.mesh.nodes, self.mesh.triangles, boundaries).verify_markers()

    def test_shock_not_detected_fails_closed(self):
        uniform = points_for(self.mesh, lambda x, y: 1.0)
        with self.assertRaises(ValueError):
            analyze(self.mesh, uniform, y_levels=self.levels, gamma=GAMMA)

    def test_multiple_candidate_jumps_fail_closed(self):
        def two_steps(x: float, y: float) -> float:
            if x < 0.3:
                return 1.0
            if x < 0.6:
                return 1.3
            return 1.6
        points = points_for(self.mesh, two_steps)
        with self.assertRaises(ValueError):
            analyze(self.mesh, points, y_levels=self.levels, gamma=GAMMA, min_relative_jump=0.05)

    def test_strict_mesh_reader_rejects_trailing_rows(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "mesh.su2"
            path.write_text(su2_text(self.mesh) + "5 0 1 2\n", encoding="utf-8")
            with self.assertRaises(ValueError):
                read_su2_mesh(path)

    def test_su2_mesh_round_trip_and_cut_sampling(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "mesh.su2"
            path.write_text(su2_text(self.mesh), encoding="utf-8")
            parsed = read_su2_mesh(path)
        self.assertEqual(len(parsed.nodes), len(self.mesh.nodes))
        samples = sample_cut(parsed, self.points, 0.15, GAMMA)
        jump = find_jump(samples, min_relative_jump=0.05)
        self.assertGreater(jump["pressure_ratio"], 1.1)

    def _mesh_path(self, mesh: Mesh) -> Path:
        handle = tempfile.NamedTemporaryFile(mode="w", suffix=".su2", delete=False)
        handle.write(su2_text(mesh))
        handle.close()
        self.addCleanup(lambda: Path(handle.name).unlink(missing_ok=True))
        return Path(handle.name)


if __name__ == "__main__":
    unittest.main()
