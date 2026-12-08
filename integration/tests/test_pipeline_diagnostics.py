"""Pipeline diagnostics: hard topology gate, honest NOT_RUN extraction record."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from aeroforge_integration.pipeline_diagnostics import CUT_FRACTIONS, cut_levels, diagnose
from aeroforge_integration.unstructured import RestartPoint
from test_unstructured import GAMMA, grid_mesh, points_for, step_field, su2_text, write_restart

INTEGRATION_ROOT = Path(__file__).resolve().parents[1]


def _write_case(tmp: str, points) -> tuple[Path, Path]:
    mesh = grid_mesh(nx=24, ny=9, spacing=0.05)
    mesh_path = Path(tmp) / "wedge.su2"
    mesh_path.write_text(su2_text(mesh), encoding="utf-8")
    restart_path = Path(tmp) / "restart.csv"
    write_restart(restart_path, list(points))
    return mesh_path, restart_path


class PipelineDiagnosticsTests(unittest.TestCase):
    def setUp(self):
        self.mesh = grid_mesh(nx=24, ny=9, spacing=0.05)
        self.points = points_for(self.mesh, step_field)

    def test_topology_gate_passes_with_shuffled_rows_and_stays_not_run(self):
        with tempfile.TemporaryDirectory() as tmp:
            mesh_path, restart_path = _write_case(tmp, reversed(self.points))
            result = diagnose(mesh_path, restart_path, gamma=GAMMA)
            self.assertEqual(result["topology"]["status"], "PASSED")
            self.assertFalse(result["topology"]["ordering_assumed"])
            self.assertIsNotNone(result["extraction"])
            self.assertIsNone(result["extraction_error"])
            verification = result["physics_verification"]
            self.assertEqual(verification["status"], "NOT_RUN")
            self.assertFalse(verification["passed"])

    def test_topology_gate_fails_closed_on_coordinate_mismatch(self):
        bad = [RestartPoint(p.point_id, p.x + 0.01, p.y, p.rho, p.mx, p.my, p.energy)
               if p.point_id == 7 else p for p in self.points]
        with tempfile.TemporaryDirectory() as tmp:
            mesh_path, restart_path = _write_case(tmp, bad)
            with self.assertRaisesRegex(ValueError, "coordinate mismatch"):
                diagnose(mesh_path, restart_path, gamma=GAMMA)

    def test_extraction_failure_is_recorded_not_raised(self):
        uniform = points_for(self.mesh, lambda x, y: 1.0)
        with tempfile.TemporaryDirectory() as tmp:
            mesh_path, restart_path = _write_case(tmp, uniform)
            result = diagnose(mesh_path, restart_path, gamma=GAMMA)
            self.assertEqual(result["topology"]["status"], "PASSED")
            self.assertIsNone(result["extraction"])
            self.assertIn("shock not detected", result["extraction_error"])
            verification = result["physics_verification"]
            self.assertEqual(verification["status"], "NOT_RUN")
            self.assertFalse(verification["passed"])
            self.assertIn("extraction failed", verification["reason"])

    def test_cut_levels_are_deterministic_fractions_of_mesh_extent(self):
        levels = cut_levels(self.mesh)
        self.assertEqual(len(levels), len(CUT_FRACTIONS))
        ys = [node[1] for node in self.mesh.nodes]
        for level, fraction in zip(levels, CUT_FRACTIONS):
            self.assertAlmostEqual(level, min(ys) + fraction * (max(ys) - min(ys)))

    def _run_cli(self, mesh_path: Path, restart_path: Path, outdir: Path) -> subprocess.CompletedProcess:
        env = dict(os.environ)
        env["PYTHONPATH"] = str(INTEGRATION_ROOT) + os.pathsep + env.get("PYTHONPATH", "")
        return subprocess.run(
            [sys.executable, "-m", "aeroforge_integration.pipeline_diagnostics",
             str(mesh_path), str(restart_path), "--outdir", str(outdir)],
            capture_output=True, text=True, env=env, timeout=120,
        )

    def test_cli_success_writes_summaries_and_not_run_verification(self):
        with tempfile.TemporaryDirectory() as tmp:
            mesh_path, restart_path = _write_case(tmp, self.points)
            proc = self._run_cli(mesh_path, restart_path, Path(tmp))
            self.assertEqual(proc.returncode, 0, proc.stderr)
            summary = json.loads((Path(tmp) / "unstructured-summary.json").read_text())
            self.assertEqual(summary["schema"], "aeroforge.pipeline-diagnostics.v1")
            self.assertEqual(summary["topology"]["status"], "PASSED")
            verification = json.loads((Path(tmp) / "verification.json").read_text())
            self.assertEqual(verification["status"], "NOT_RUN")
            self.assertFalse(verification["passed"])

    def test_cli_topology_failure_exits_3_with_failure_record(self):
        bad = [RestartPoint(p.point_id, p.x, p.y + 0.05, p.rho, p.mx, p.my, p.energy)
               if p.point_id == 3 else p for p in self.points]
        with tempfile.TemporaryDirectory() as tmp:
            mesh_path, restart_path = _write_case(tmp, bad)
            proc = self._run_cli(mesh_path, restart_path, Path(tmp))
            self.assertEqual(proc.returncode, 3)
            failure = json.loads((Path(tmp) / "topology-summary.json").read_text())
            self.assertEqual(failure["status"], "FAILED")
            self.assertFalse(failure["passed"])


if __name__ == "__main__":
    unittest.main()
