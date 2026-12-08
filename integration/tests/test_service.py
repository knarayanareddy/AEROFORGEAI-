"""Local harness contract tests: auth, typed DTO, idempotency, replay, artifacts."""
from hashlib import sha256
import json
import os
from pathlib import Path
import tempfile
import time
import unittest

from fastapi.testclient import TestClient

from aeroforge_integration.server import WedgeJob, create_app

TOKEN = "test-token-" + "a" * 40
HEADERS = {"Authorization": f"Bearer {TOKEN}"}


def key_for(body: dict[str, object]) -> str:
    return sha256(json.dumps(body, separators=(",", ":")).encode()).hexdigest()


def submit(client: TestClient, body: dict[str, object] | None = None):
    payload = body or {"kind": "wedge"}
    return client.post(
        "/v1/jobs",
        headers={**HEADERS, "Idempotency-Key": key_for(payload)},
        json=payload,
    )


def wait_for_status(client: TestClient, job_id: str, status: str) -> dict[str, object]:
    for _ in range(200):
        response = client.get(f"/v1/jobs/{job_id}", headers=HEADERS)
        data = response.json()
        if data["status"] == status:
            return data
        time.sleep(0.01)
    return data


class ServiceTests(unittest.TestCase):
    def test_local_service_requires_bearer_and_runner_opt_in(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = create_app(data_dir=Path(tmp), token=TOKEN, runner_enabled=False)
            client = TestClient(app)
            self.assertEqual(client.get("/health").status_code, 200)
            self.assertEqual(client.get("/v1/jobs/missing").status_code, 401)
            self.assertEqual(client.get("/v1/jobs/missing", headers=HEADERS).status_code, 404)
            response = submit(client)
            self.assertEqual(response.status_code, 503)
            self.assertIn("disabled", response.json()["detail"])

    def test_request_contract_rejects_extra_fields_bad_ranges_and_missing_key(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = create_app(data_dir=Path(tmp), token=TOKEN, runner_enabled=True)
            client = TestClient(app)
            extra = submit(client, {"kind": "wedge", "command": "rm -rf /"})
            bad_mach = submit(client, {"kind": "wedge", "mach": 0.2})
            self.assertEqual(extra.status_code, 422)
            self.assertEqual(bad_mach.status_code, 422)
            self.assertEqual(client.post("/v1/jobs", headers=HEADERS, json={}).status_code, 400)
            conflicting = client.post(
                "/v1/jobs",
                headers={**HEADERS, "Idempotency-Key": "0" * 64},
                json={"kind": "wedge"},
            )
            self.assertEqual(conflicting.status_code, 409)
            # A schema-valid request still cannot start without a solver binary.
            unavailable = submit(client)
            self.assertEqual(unavailable.status_code, 202)
            job_id = unavailable.json()["id"]
            state = wait_for_status(client, job_id, "failed")
            self.assertEqual(state["status"], "failed")
            self.assertIn("runner disabled", state["error"])

    def test_database_marks_interrupted_jobs_failed_on_restart(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = create_app(data_dir=Path(tmp), token=TOKEN, runner_enabled=False)
            store = app.state.store
            job_id = "c" * 32
            store.create(job_id, WedgeJob(), Path(tmp) / "runs" / job_id)
            app2 = create_app(data_dir=Path(tmp), token=TOKEN, runner_enabled=False)
            self.assertEqual(app2.state.store.get(job_id)["status"], "failed")

    def test_idempotent_replay_returns_original_receipt(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = create_app(data_dir=Path(tmp), token=TOKEN, runner_enabled=False)
            client = TestClient(app)
            payload = {"kind": "wedge"}
            first = submit(client, payload)
            self.assertEqual(first.status_code, 503)
            # 503 happens before reservation, so enable the runner for the replay test.
            app2 = create_app(data_dir=Path(tmp), token=TOKEN, runner_enabled=True)
            client2 = TestClient(app2)
            first = submit(client2, payload)
            replay = submit(client2, payload)
            self.assertEqual(first.status_code, 202)
            self.assertEqual(replay.status_code, 200)
            self.assertEqual(replay.headers["Idempotency-Replayed"], "true")
            self.assertEqual(first.json()["id"], replay.json()["id"])

    def test_sse_replay_and_last_event_id_header(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = create_app(data_dir=Path(tmp), token=TOKEN, runner_enabled=True)
            client = TestClient(app)
            job_id = submit(client).json()["id"]
            wait_for_status(client, job_id, "failed")
            full = client.get(
                f"/v1/jobs/{job_id}/events?last_event_id=0",
                headers=HEADERS,
            )
            self.assertEqual(full.status_code, 200)
            self.assertIn("event: queued", full.text)
            self.assertIn("event: failed", full.text)
            resumed = client.get(
                f"/v1/jobs/{job_id}/events",
                headers={**HEADERS, "Last-Event-ID": "1"},
            )
            self.assertIn("event: failed", resumed.text)
            self.assertNotIn("event: queued", resumed.text)

    def test_artifact_allowlist_and_failed_job_has_no_artifacts(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = create_app(data_dir=Path(tmp), token=TOKEN, runner_enabled=True)
            client = TestClient(app)
            job_id = submit(client).json()["id"]
            wait_for_status(client, job_id, "failed")
            response = client.get(
                f"/v1/jobs/{job_id}/artifacts/manifest.json", headers=HEADERS
            )
            self.assertEqual(response.status_code, 404)
            response = client.get(
                f"/v1/jobs/{job_id}/artifacts/../../etc/passwd", headers=HEADERS
            )
            self.assertIn(response.status_code, (404, 422))

    def test_invalid_aeroforge_python_fails_closed_with_clear_error(self):
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, "tool").write_text("#!/bin/sh\nexit 0\n")
            Path(tmp, "tool").chmod(0o755)
            fake_su2 = Path(tmp, "fake-su2")
            fake_su2.write_text("#!/bin/sh\nexit 0\n")
            fake_su2.chmod(0o755)
            previous = {name: os.environ.get(name) for name in ("AEROFORGE_ENABLE_RUNNER", "SU2_BIN", "AEROFORGE_PYTHON")}
            os.environ["SU2_BIN"] = str(fake_su2.resolve())
            os.environ["AEROFORGE_PYTHON"] = "relative/python"
            try:
                app = create_app(data_dir=Path(tmp), token=TOKEN, runner_enabled=True)
                client = TestClient(app)
                response = submit(client)
                self.assertEqual(response.status_code, 202)
                job_id = response.json()["id"]
                state = wait_for_status(client, job_id, "failed")
                self.assertIn("AEROFORGE_PYTHON", str(state["error"]))
                # Absolute but non-executable also fails closed.
                os.environ["AEROFORGE_PYTHON"] = str(Path(tmp, "tool").parent / "missing-python")
                response = submit(client, {"kind": "wedge", "theta_deg": 11})
                self.assertEqual(response.status_code, 202)
                job_id = response.json()["id"]
                state = wait_for_status(client, job_id, "failed")
                self.assertIn("AEROFORGE_PYTHON", str(state["error"]))
            finally:
                for name, value in previous.items():
                    if value is None:
                        os.environ.pop(name, None)
                    else:
                        os.environ[name] = value

    def test_cancel_and_single_runner_capacity(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = create_app(data_dir=Path(tmp), token=TOKEN, runner_enabled=True)
            client = TestClient(app)
            store = app.state.store
            job_id = "a" * 32
            store.create(job_id, WedgeJob(), Path(tmp) / "runs" / job_id)
            response = submit(client)
            self.assertEqual(response.status_code, 429)
            cancelled = client.post(f"/v1/jobs/{job_id}/cancel", headers=HEADERS)
            self.assertEqual(cancelled.status_code, 200)
            self.assertEqual(cancelled.json()["status"], "cancelled")


if __name__ == "__main__":
    unittest.main()
