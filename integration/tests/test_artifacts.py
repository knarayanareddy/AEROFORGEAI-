import json
from pathlib import Path
import tempfile
import unittest
import zipfile

from aeroforge_integration.artifacts import build_manifest, write_bundle


class ArtifactTests(unittest.TestCase):
    def test_default_manifest_never_claims_physics_pass_and_bundle_hashes_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "run"
            root.mkdir()
            (root / "run.log").write_text("solver exited normally\n")
            geometry = {"step": {"path": "wedge.step", "sha256": "abc"}}
            mesh = {"tool": {"name": "Gmsh", "version": "4.13.1"}, "quality": {"passed": True}, "outputs": {}}
            solver = {"name": "SU2_CFD", "exit_code": 0}
            manifest = build_manifest(root, case={"mach": 5.5}, geometry=geometry, mesh_gate=mesh, solver=solver)
            self.assertFalse(manifest["gates"]["physics_verification"]["passed"])
            self.assertEqual(manifest["gates"]["physics_verification"]["status"], "NOT_RUN")
            bundle = root / "run.zip"
            digest = write_bundle(root, manifest, bundle)
            self.assertEqual(len(digest), 64)
            self.assertEqual((root / "run.zip.sha256").read_text(encoding="ascii"), f"{digest}  run.zip\\n")
            with zipfile.ZipFile(bundle) as archive:
                stored = json.loads(archive.read("manifest.json"))
                record = next(item for item in stored["artifacts"] if item["path"] == "run.log")
                self.assertEqual(record["sha256"], manifest["artifacts"][0]["sha256"])
                self.assertEqual(archive.read("run.log"), b"solver exited normally\n")

    def test_tool_state_dirs_are_excluded_from_manifest(self):
        # The job env points HOME at the workdir, so macOS tools (ezdxf font
        # cache, FLTK preferences) write state there. It must not be sealed
        # into the bundle.
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "run"
            root.mkdir()
            (root / "run.log").write_text("solver exited normally\n")
            cache_dir = root / ".cache" / "ezdxf"
            cache_dir.mkdir(parents=True)
            (cache_dir / "font_manager_cache.json").write_text("{}")
            fltk = root / "Library" / "Preferences" / "fltk.org"
            fltk.mkdir(parents=True)
            (fltk / "fltk.prefs").write_text("x=y\n")
            (root / "Library").is_dir()
            manifest = build_manifest(root, case={}, geometry={}, mesh_gate={}, solver={})
            paths = {record["path"] for record in manifest["artifacts"]}
            self.assertEqual(paths, {"run.log"})

    def test_live_server_transport_logs_are_excluded_from_manifest(self):
        # The raw log is appended by the server while the bundle is built, so
        # hashing it would seal a hash of a moving target. Both server logs
        # must stay out of the manifest (and the zip) entirely.
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "run"
            root.mkdir()
            (root / "run.log").write_text("solver exited normally\n")
            (root / "api-runner-raw.log").write_text("live stream\n")
            (root / "api-runner.log").write_text("trimmed copy\n")
            manifest = build_manifest(root, case={}, geometry={}, mesh_gate={}, solver={})
            paths = {record["path"] for record in manifest["artifacts"]}
            self.assertEqual(paths, {"run.log"})
            bundle = root / "run.zip"
            write_bundle(root, manifest, bundle)
            with zipfile.ZipFile(bundle) as archive:
                self.assertEqual(set(archive.namelist()), {"manifest.json", "run.log"})

    def test_bundle_rejects_artifact_tampering_after_manifest(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "run"
            root.mkdir()
            artifact = root / "run.log"
            artifact.write_text("initial\n")
            manifest = build_manifest(root, case={}, geometry={}, mesh_gate={}, solver={})
            artifact.write_text("changed\n")
            with self.assertRaisesRegex(ValueError, "changed or escaped"):
                write_bundle(root, manifest, root / "run.zip")


if __name__ == "__main__":
    unittest.main()
