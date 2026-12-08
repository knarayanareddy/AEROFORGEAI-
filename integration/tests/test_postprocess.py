from pathlib import Path
import tempfile
import unittest

from aeroforge_integration.postprocess import summarize_history, summarize_restart


class PostprocessTests(unittest.TestCase):
    def test_reports_residual_gate_separately_from_physics_validation(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "history.csv"
            path.write_text("Inner_Iter,rms[Rho],rms[RhoE]\n1,-2.0,-1.0\n2,-5.0,-2.0\n3,-8.5,-4.0\n")
            result = summarize_history(path)
            self.assertTrue(result["residual_gate"]["passed"])
            self.assertEqual(result["last_iteration"], 3)

    def test_residual_plateau_does_not_pass_even_below_threshold(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "history.csv"
            path.write_text("Inner_Iter,rms[Rho]\n1,-8.0\n2,-8.0\n3,-8.0\n")
            result = summarize_history(path)
            self.assertFalse(result["residual_gate"]["passed"])
            self.assertFalse(result["residual_still_decreasing"])

    def test_rejects_non_finite_history(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "history.csv"
            path.write_text("Inner_Iter,rms[Rho]\n1,-1\n2,nan\n3,-8\n")
            with self.assertRaisesRegex(ValueError, "non-finite"):
                summarize_history(path)

    def test_uses_conservative_restart_fields_for_pointwise_diagnostics_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "restart.csv"
            velocity = (1.4 * 100_000.0) ** 0.5 * 2.0
            energy = 100_000.0 / 0.4 + 0.5 * velocity**2
            path.write_text(
                "PointID,x,y,Density,Momentum_x,Momentum_y,Energy\n"
                + "\n".join(f"{i},{i/2},0,1,{velocity},0,{energy}" for i in range(3))
                + "\n"
            )
            result = summarize_restart(path)
            self.assertEqual(result["points"], 3)
            self.assertAlmostEqual(result["statistics"]["mach"]["mean"], 2.0, places=10)
            self.assertAlmostEqual(result["statistics"]["pressure_pa"]["mean"], 100_000.0, places=7)
            self.assertFalse(result["physics_verification"]["passed"])
            self.assertEqual(result["field_location"], "restart points (nodal values)")

    def test_rejects_bad_point_order_and_nonphysical_pressure(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "restart.csv"
            path.write_text("PointID,x,y,Density,Momentum_x,Momentum_y,Energy\n0,0,0,1,0,0,0\n1,1,0,1,0,0,0\n2,2,0,1,0,0,0\n")
            with self.assertRaisesRegex(ValueError, "non-positive or non-finite ideal-gas pressure"):
                summarize_restart(path)
            path.write_text("PointID,x,y,Density,Momentum_x,Momentum_y,Energy\n1,0,0,1,0,0,300000\n1,1,0,1,0,0,300000\n2,2,0,1,0,0,300000\n")
            with self.assertRaisesRegex(ValueError, "not sequential"):
                summarize_restart(path)


if __name__ == "__main__":
    unittest.main()
