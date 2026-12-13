import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from uuid import uuid4
from aeroforge_integration.artifacts import build_manifest
from aeroforge_integration.evidence import evaluate_matrix, inspect_run
from aeroforge_integration.http_security import FixedWindowRateLimiter
from aeroforge_integration.object_store import LocalContentAddressedStore
from aeroforge_integration.postgres_store import PostgresJobStore
from aeroforge_integration.retention import delete_candidates, find_expired


class ProductionFoundationTests(unittest.TestCase):
    def test_content_addressed_store_is_atomic_and_detects_tampering(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = LocalContentAddressedStore(Path(tmp))
            artifact = store.put(b"evidence", media_type="application/octet-stream")
            self.assertEqual(artifact.sha256, hashlib.sha256(b"evidence").hexdigest())
            self.assertEqual(store.get(artifact.sha256), b"evidence")
            path = Path(tmp) / artifact.sha256[:2] / artifact.sha256
            path.write_bytes(b"tampered")
            with self.assertRaises(IOError):
                store.get(artifact.sha256)

    def test_manifest_production_gate_requires_strict_runtime_attestation(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "artifact.txt").write_text("evidence", encoding="utf-8")
            common = {
                "case": {"kind": "wedge"},
                "geometry": {"step": "artifact.txt"},
                "mesh_gate": {"quality": {"status": "PASSED"}, "outputs": []},
                "solver": {"residual_summary": {"history": {"residual_gate": {"status": "PASSED"}}}},
            }
            blocked = build_manifest(root, **common, runtime={
                "image_digest": "sha256:not-a-digest",
                "runner_identity": {"runner_id": "runner-1"},
                "provenance_status": "RECORDED",
            })
            self.assertEqual(blocked["execution"]["production_gate"], "BLOCKED")
            passed = build_manifest(root, **common, runtime={
                "image_digest": "sha256:" + "a" * 64,
                "runner_identity": {"runner_id": "runner-1"},
                "provenance_status": "RECORDED",
            })
            self.assertEqual(passed["execution"]["production_gate"], "PASSED")

    def test_evidence_matrix_requires_runtime_and_all_three_gates(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for slug in ("size-0p08", "size-0p04"):
                workdir = root / slug
                workdir.mkdir()
                (workdir / "artifact.txt").write_text("run", encoding="utf-8")
                (workdir / "manifest.json").write_text(json.dumps({
                    "execution": {"runtime": {"image_digest": "UNRECORDED", "runner_identity": "UNRECORDED"}},
                    "artifacts": [{"path": "artifact.txt", "sha256": hashlib.sha256(b"run").hexdigest()}],
                }), encoding="utf-8")
                (workdir / "solver.json").write_text(json.dumps({"residual_summary": {"history": {"residual_gate": {"status": "PASSED"}}}}), encoding="utf-8")
                (workdir / "topology-summary.json").write_text(json.dumps({"status": "PASSED"}), encoding="utf-8")
                (workdir / "verification.json").write_text(json.dumps({"status": "PASSED"}), encoding="utf-8")
            report = evaluate_matrix(root, [0.08, 0.04])
            self.assertFalse(report["passed"])
            self.assertEqual(report["status"], "BLOCKED")
            self.assertIn("immutable runtime identity is missing", report["runs"][0]["issues"])

    def test_evidence_inspection_rejects_missing_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            result = inspect_run(Path(tmp))
            self.assertFalse(result["passed"])
            self.assertIn("manifest.json is missing or malformed", result["issues"])

    def test_rate_limiter_is_bounded(self):
        limiter = FixedWindowRateLimiter(limit=2, window_seconds=10)
        self.assertTrue(limiter.allow("tenant-1", now=0))
        self.assertTrue(limiter.allow("tenant-1", now=1))
        self.assertFalse(limiter.allow("tenant-1", now=2))
        self.assertTrue(limiter.allow("tenant-1", now=11))
        self.assertTrue(limiter.allow("tenant-2", now=2))

    def test_retention_is_dry_run_until_explicit_confirmation(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            old = root / "old.bin"
            old.write_bytes(b"old")
            candidates = find_expired(root, older_than_days=1, now=old.stat().st_mtime + 86401)
            self.assertEqual(len(candidates), 1)
            with self.assertRaises(PermissionError):
                delete_candidates(candidates)
            self.assertEqual(delete_candidates(candidates, confirm=True), 1)
            self.assertFalse(old.exists())

    def test_postgres_store_rejects_local_backend_and_malformed_submission_inputs(self):
        with self.assertRaises(ValueError):
            PostgresJobStore("sqlite:///not-production")
        store = PostgresJobStore("postgresql://db/aeroforge", connect=lambda *_args, **_kwargs: None)
        with self.assertRaises(ValueError):
            store.submit(
                tenant_id=uuid4(),
                project_id=uuid4(),
                user_id=uuid4(),
                engine="unknown",
                request={},
                idempotency_key="a" * 64,
                request_sha256="b" * 64,
            )
        with self.assertRaises(ValueError):
            store.submit(
                tenant_id=uuid4(),
                project_id=uuid4(),
                user_id=uuid4(),
                engine="browser-euler",
                request={},
                idempotency_key="not-a-hash",
                request_sha256="a" * 64,
            )


if __name__ == "__main__":
    unittest.main()
