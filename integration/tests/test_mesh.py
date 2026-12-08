from pathlib import Path
import tempfile
import unittest

from aeroforge_integration.mesh import convert_msh22_to_su2

MSH = '''$MeshFormat
2.2 0 8
$EndMeshFormat
$PhysicalNames
5
1 1 "inlet"
1 2 "outlet"
1 3 "farfield"
1 4 "wall"
2 5 "fluid"
$EndPhysicalNames
$Nodes
4
1 0 0 0
2 1 0 0
3 1 1 0
4 0 1 0
$EndNodes
$Elements
6
1 1 2 1 1 4 1
2 1 2 2 2 2 3
3 1 2 3 3 3 4
4 1 2 4 4 1 2
5 2 2 5 1 1 2 3
6 2 2 5 1 1 3 4
$EndElements
'''


class MeshConversionTests(unittest.TestCase):
    def test_converts_supported_2d_mesh_and_preserves_physical_markers(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "tiny.msh"
            target = Path(tmp) / "tiny.su2"
            source.write_text(MSH, encoding="utf8")
            report = convert_msh22_to_su2(source, target)
            text = target.read_text(encoding="utf8")
            self.assertEqual(report.triangles, 2)
            self.assertEqual(report.markers, {"inlet": 1, "outlet": 1, "farfield": 1, "wall": 1})
            self.assertIn("NPOIN= 4", text)
            self.assertIn("NELEM= 2", text)
            for marker in ("inlet", "outlet", "farfield", "wall"):
                self.assertIn(f"MARKER_TAG= {marker}", text)
            self.assertIn("5 0 1 2", text)

    def test_rejects_missing_boundary_group(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "bad.msh"
            target = Path(tmp) / "bad.su2"
            source.write_text(MSH.replace('1 3 "farfield"', '1 3 "outer"'), encoding="utf8")
            with self.assertRaisesRegex(ValueError, "required physical markers"):
                convert_msh22_to_su2(source, target)

    def test_rejects_duplicate_boundary_edges(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "bad.msh"
            target = Path(tmp) / "bad.su2"
            source.write_text(MSH.replace("4 1 2 4 4 1 2", "4 1 2 4 4 4 1"), encoding="utf8")
            with self.assertRaisesRegex(ValueError, "duplicate boundary edge"):
                convert_msh22_to_su2(source, target)

    def test_rejects_unsupported_element_type(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "bad.msh"
            target = Path(tmp) / "bad.su2"
            source.write_text(MSH.replace("1 1 2 1 1 4 1", "1 4 2 1 1 4 1"), encoding="utf8")
            with self.assertRaisesRegex(ValueError, "unsupported Gmsh element type"):
                convert_msh22_to_su2(source, target)


if __name__ == "__main__":
    unittest.main()
