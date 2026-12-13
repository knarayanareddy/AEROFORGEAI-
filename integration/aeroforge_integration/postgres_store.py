"""PostgreSQL repository for the durable job boundary.

The local FastAPI harness intentionally keeps its SQLite store. This adapter is
the production-facing foundation and is only instantiated with an explicit
PostgreSQL DSN. It scopes every read/write by tenant and project membership and
uses the migration's SKIP LOCKED claim function for workers.
"""
from __future__ import annotations

from dataclasses import dataclass
import json
from pathlib import Path
import re
from typing import Any, Callable
from uuid import UUID, uuid4

try:
    import psycopg
    from psycopg.rows import dict_row
except ImportError:  # pragma: no cover - local installs may omit the durable extra
    psycopg = None
    dict_row = None


@dataclass(frozen=True)
class DurableJobReceipt:
    id: UUID
    status: str
    events_url: str


class PostgresJobStore:
    def __init__(self, dsn: str, *, connect: Callable[..., Any] | None = None):
        if not dsn.startswith(("postgres://", "postgresql://")):
            raise ValueError("PostgresJobStore requires a PostgreSQL DSN")
        if psycopg is None and connect is None:
            raise RuntimeError("install the integration durable extra: psycopg[binary]")
        self.dsn = dsn
        self._connect = connect or psycopg.connect  # type: ignore[union-attr]

    def connection(self):
        kwargs = {"row_factory": dict_row} if dict_row is not None else {}
        return self._connect(self.dsn, **kwargs)

    def migrate(self, migration_file: Path) -> None:
        sql = migration_file.read_text(encoding="utf-8")
        with self.connection() as conn:
            with conn.cursor() as cur:
                cur.execute(sql)

    def submit(
        self,
        *,
        tenant_id: UUID,
        project_id: UUID,
        user_id: UUID,
        engine: str,
        request: dict[str, Any],
        idempotency_key: str,
        request_sha256: str,
    ) -> DurableJobReceipt:
        if not re.fullmatch(r"[0-9a-f]{64}", idempotency_key) or not re.fullmatch(r"[0-9a-f]{64}", request_sha256):
            raise ValueError("idempotency and request hashes must be lowercase SHA-256 hex")
        if engine not in {"browser-euler", "su2-wedge"}:
            raise ValueError("unsupported durable engine")
        encoded_request = json.dumps(request, allow_nan=False, separators=(",", ":"))
        if len(encoded_request.encode("utf-8")) > 1_048_576:
            raise ValueError("job request exceeds 1 MiB")
        job_id = uuid4()
        with self.connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    # Serialize only requests sharing the same tenant/key so a
                    # concurrent retry replays the first receipt instead of
                    # creating a second job or surfacing a unique-key error.
                    cur.execute(
                        "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))",
                        (f"{tenant_id}:{idempotency_key}",),
                    )
                    cur.execute(
                        "SELECT request_sha256, response_json FROM idempotency_keys WHERE tenant_id=%s AND key_sha256=%s FOR UPDATE",
                        (tenant_id, idempotency_key),
                    )
                    existing = cur.fetchone()
                    if existing is not None:
                        stored_hash = existing["request_sha256"] if isinstance(existing, dict) else existing[0]
                        if stored_hash != request_sha256:
                            raise ValueError("idempotency key was reused for different request bytes")
                        response = existing["response_json"] if isinstance(existing, dict) else existing[1]
                        if isinstance(response, str):
                            response = json.loads(response)
                        return DurableJobReceipt(UUID(str(response["id"])), response["status"], response["events_url"])
                    cur.execute(
                        """
                        SELECT 1
                        FROM project_members pm
                        JOIN projects p ON p.id=pm.project_id AND p.tenant_id=pm.tenant_id
                        JOIN users u ON u.id=pm.user_id AND u.tenant_id=pm.tenant_id
                        WHERE pm.tenant_id=%s AND pm.project_id=%s AND pm.user_id=%s AND pm.role IN ('engineer', 'admin')
                        """,
                        (tenant_id, project_id, user_id),
                    )
                    if cur.fetchone() is None:
                        raise PermissionError("user is not an engineer/admin member of the project")
                    cur.execute(
                        "INSERT INTO jobs(id, tenant_id, project_id, submitted_by, engine, request_json, status) VALUES (%s,%s,%s,%s,%s,%s,'queued')",
                        (job_id, tenant_id, project_id, user_id, engine, encoded_request),
                    )
                    cur.execute(
                        "INSERT INTO job_events(job_id, sequence, event, payload) VALUES (%s,1,'queued','{}'::jsonb)",
                        (job_id,),
                    )
                    receipt = {"id": str(job_id), "status": "queued", "events_url": f"/v1/jobs/{job_id}/events"}
                    cur.execute(
                        "INSERT INTO idempotency_keys(tenant_id,key_sha256,request_sha256,job_id,response_json) VALUES (%s,%s,%s,%s,%s)",
                        (tenant_id, idempotency_key, request_sha256, job_id, json.dumps(receipt)),
                    )
        return DurableJobReceipt(job_id, "queued", receipt["events_url"])

    def get_authorized(self, *, tenant_id: UUID, project_id: UUID, job_id: UUID, user_id: UUID) -> dict[str, Any] | None:
        with self.connection() as conn, conn.cursor() as cur:
            cur.execute(
                """
                SELECT j.id, j.status, j.cancel_requested, j.request_json, j.created_at, j.started_at,
                       j.finished_at, j.error_code, j.error_detail
                FROM jobs j
                JOIN project_members pm ON pm.tenant_id=j.tenant_id AND pm.project_id=j.project_id AND pm.user_id=%s
                WHERE j.id=%s AND j.tenant_id=%s AND j.project_id=%s
                """,
                (user_id, job_id, tenant_id, project_id),
            )
            row = cur.fetchone()
            return dict(row) if row is not None else None

    def events_since(
        self,
        *,
        tenant_id: UUID,
        project_id: UUID,
        job_id: UUID,
        user_id: UUID,
        after_sequence: int = 0,
        limit: int = 1000,
    ) -> list[dict[str, Any]]:
        if after_sequence < 0 or not 1 <= limit <= 10_000:
            raise ValueError("after_sequence must be non-negative and limit must be 1..10000")
        with self.connection() as conn, conn.cursor() as cur:
            cur.execute(
                """
                SELECT e.sequence, e.event, e.payload, e.created_at
                FROM job_events e
                JOIN jobs j ON j.id=e.job_id AND j.tenant_id=%s AND j.project_id=%s
                JOIN project_members pm ON pm.tenant_id=j.tenant_id AND pm.project_id=j.project_id AND pm.user_id=%s
                WHERE e.job_id=%s AND e.sequence>%s
                ORDER BY e.sequence
                LIMIT %s
                """,
                (tenant_id, project_id, user_id, job_id, after_sequence, limit),
            )
            return [dict(row) for row in cur.fetchall()]

    def request_cancel(
        self,
        *,
        tenant_id: UUID,
        project_id: UUID,
        job_id: UUID,
        user_id: UUID,
    ) -> dict[str, Any] | None:
        """Request cancellation without allowing a caller to cancel another tenant's job."""
        with self.connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT j.status, j.cancel_requested
                        FROM jobs j
                        JOIN project_members pm ON pm.tenant_id=j.tenant_id AND pm.project_id=j.project_id AND pm.user_id=%s
                        WHERE j.id=%s AND j.tenant_id=%s AND j.project_id=%s
                          AND pm.role IN ('engineer', 'admin')
                        FOR UPDATE
                        """,
                        (user_id, job_id, tenant_id, project_id),
                    )
                    row = cur.fetchone()
                    if row is None:
                        return None
                    current = row["status"] if isinstance(row, dict) else row[0]
                    cancel_requested = row["cancel_requested"] if isinstance(row, dict) else row[1]
                    if current in {"succeeded", "failed", "cancelled"}:
                        return {"id": str(job_id), "status": current}
                    if cancel_requested:
                        return {"id": str(job_id), "status": "cancelling"}
                    next_status = "cancelled" if current == "queued" else current
                    cur.execute(
                        """
                        UPDATE jobs
                        SET cancel_requested=true,
                            status=%s,
                            finished_at=CASE WHEN %s='cancelled' THEN now() ELSE finished_at END
                        WHERE id=%s AND tenant_id=%s AND project_id=%s
                        RETURNING status
                        """,
                        (next_status, next_status, job_id, tenant_id, project_id),
                    )
                    cur.execute("SELECT COALESCE(MAX(sequence),0)+1 AS next FROM job_events WHERE job_id=%s", (job_id,))
                    sequence_row = cur.fetchone()
                    sequence = int(sequence_row["next"] if isinstance(sequence_row, dict) else sequence_row[0])
                    cur.execute(
                        "INSERT INTO job_events(job_id,sequence,event,payload) VALUES (%s,%s,'cancel_requested',%s)",
                        (job_id, sequence, json.dumps({"status": next_status})),
                    )
                    return {"id": str(job_id), "status": "cancelled" if next_status == "cancelled" else "cancelling"}

    def claim_next(self, worker_id: str) -> dict[str, Any] | None:
        with self.connection() as conn, conn.cursor() as cur:
            cur.execute("SELECT * FROM claim_next_job(%s)", (worker_id,))
            row = cur.fetchone()
            return dict(row) if row is not None else None

    def heartbeat(self, job_id: UUID, worker_id: str) -> bool:
        with self.connection() as conn, conn.cursor() as cur:
            cur.execute(
                "UPDATE jobs SET heartbeat_at=now() WHERE id=%s AND worker_id=%s AND status='running' AND cancel_requested=false",
                (job_id, worker_id),
            )
            return cur.rowcount == 1

    def append_event(self, job_id: UUID, event: str, payload: dict[str, Any]) -> int:
        if not event or len(event) > 64:
            raise ValueError("event name must be 1..64 characters")
        encoded_payload = json.dumps(payload, separators=(",", ":"), allow_nan=False)
        if len(encoded_payload.encode("utf-8")) > 1_048_576:
            raise ValueError("event payload exceeds 1 MiB")
        with self.connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute("SELECT id FROM jobs WHERE id=%s FOR UPDATE", (job_id,))
                    if cur.fetchone() is None:
                        raise KeyError(str(job_id))
                    cur.execute("SELECT COALESCE(MAX(sequence),0)+1 AS next FROM job_events WHERE job_id=%s", (job_id,))
                    sequence_row = cur.fetchone()
                    sequence = int(sequence_row["next"] if isinstance(sequence_row, dict) else sequence_row[0])
                    cur.execute(
                        "INSERT INTO job_events(job_id,sequence,event,payload) VALUES (%s,%s,%s,%s)",
                        (job_id, sequence, event, encoded_payload),
                    )
                    return sequence

    def transition(self, job_id: UUID, worker_id: str, status: str, *, error_code: str | None = None, error_detail: str | None = None) -> bool:
        if status not in {"running", "succeeded", "failed", "cancelled"}:
            raise ValueError(f"unsupported job transition {status}")
        if error_code is not None and (not error_code or len(error_code) > 128):
            raise ValueError("error_code must be 1..128 characters")
        if error_detail is not None and len(error_detail) > 4096:
            raise ValueError("error_detail must not exceed 4096 characters")
        with self.connection() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        UPDATE jobs SET status=%s, error_code=%s, error_detail=%s,
                          finished_at=CASE WHEN %s IN ('succeeded','failed','cancelled') THEN now() ELSE finished_at END,
                          heartbeat_at=now()
                        WHERE id=%s AND worker_id=%s AND status IN ('queued','running')
                          AND (NOT cancel_requested OR %s <> 'succeeded')
                        RETURNING id
                        """,
                        (status, error_code, error_detail, status, job_id, worker_id, status),
                    )
                    updated = cur.fetchone()
                    if updated is None:
                        return False
                    cur.execute("SELECT COALESCE(MAX(sequence),0)+1 AS next FROM job_events WHERE job_id=%s", (job_id,))
                    sequence_row = cur.fetchone()
                    sequence = int(sequence_row["next"] if isinstance(sequence_row, dict) else sequence_row[0])
                    cur.execute(
                        "INSERT INTO job_events(job_id,sequence,event,payload) VALUES (%s,%s,%s,%s)",
                        (job_id, sequence, f"status_{status}", json.dumps({"status": status, "error_code": error_code})),
                    )
                    return True
