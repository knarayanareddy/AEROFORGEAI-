from pathlib import Path
import tempfile
import unittest

from fastapi.testclient import TestClient

from aeroforge_integration.server import create_app

TOKEN = "test-token-" + "a" * 40


class ServiceTests(unittest.TestCase):
    def test_local_service_requires_bearer_and_runner_opt_in(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = create_app(data_dir=Path(tmp), token=TOKEN, runner_enabled=False)
            client = TestClient(app)
            self.assertEqual(client.get("/health").status_code, 200)
            self.assertEqual(client.get("/v1/jobs/missing").status_code, 401)
            headers = {"Authorization": f"Bearer {TOKEN}"}
            self.assertEqual(client.get("/v1/jobs/missing", headers=headers).status_code, 404)
            response = client.post("/v1/jobs", headers=headers, json={"kind": "wedge"})
            self.assertEqual(response.status_code, 503)
            self.assertIn("disabled", response.json()["detail"])

    def test_request_contract_rejects_extra_fields_and_bad_ranges(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = create_app(data_dir=Path(tmp), token=TOKEN, runner_enabled=True)
            client = TestClient(app)
            headers = {"Authorization": f"Bearer {TOKEN}"}
            extra = client.post("/v1/jobs", headers=headers, json={"kind": "wedge", "command": "rm -rf /"})
            bad_mach = client.post("/v1/jobs", headers=headers, json={"kind": "wedge", "mach": 0.2})
            self.assertEqual(extra.status_code, 422)
            self.assertEqual(bad_mach.status_code, 422)
            # A schema-valid request still cannot start without a configured solver binary.
            unavailable = client.post("/v1/jobs", headers=headers, json={"kind": "wedge"})
            self.assertEqual(unavailable.status_code, 202)
            job_id = unavailable.json()["id"]
            # The fixed runner fails closed when SU2_BIN is absent; it never accepts a request command.
            import time
            for _ in range(100):
                response = client.get(f"/v1/jobs/{job_id}", headers=headers)
                if response.json()["status"] == "failed":
                    break
                time.sleep(0.01)
            self.assertEqual(response.json()["status"], "failed")
            self.assertIn("runner disabled", response.json()["error"])

    def test_database_marks_interrupted_jobs_failed_on_restart(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = create_app(data_dir=Path(tmp), token=TOKEN, runner_enabled=False)
            store = app.state.store
            from aeroforge_integration.server import WedgeJob
            job_id = "c" * 32
            store.create(job_id, WedgeJob(), Path(tmp) / "runs" / job_id)
            # Constructing a new app over the same database simulates a process restart.
            app2 = create_app(data_dir=Path(tmp), token=TOKEN, runner_enabled=False)
            self.assertEqual(app2.state.store.get(job_id)["status"], "failed")


if __name__ == "__main__":
    unittest.main()
