-- AeroForge durable production metadata schema.
-- Apply with a reviewed migration runner (Alembic, Sqitch, or psql) against
-- PostgreSQL 15+; this file is not executed by the local SQLite harness.

CREATE TABLE IF NOT EXISTS tenants (
  id uuid PRIMARY KEY,
  external_subject text NOT NULL UNIQUE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  subject text NOT NULL,
  email text,
  roles text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, subject),
  UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS projects (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  name text NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id),
  CONSTRAINT projects_creator_tenant_fk FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS project_members (
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  project_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('viewer', 'engineer', 'reviewer', 'export_officer', 'admin')),
  PRIMARY KEY (project_id, user_id),
  CONSTRAINT project_members_project_tenant_fk FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT project_members_user_tenant_fk FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS jobs (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  project_id uuid NOT NULL,
  submitted_by uuid NOT NULL,
  engine text NOT NULL CHECK (engine IN ('browser-euler', 'su2-wedge')),
  request_json jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  cancel_requested boolean NOT NULL DEFAULT false,
  attempt integer NOT NULL DEFAULT 0,
  worker_id text,
  error_code text,
  error_detail text,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  heartbeat_at timestamptz,
  UNIQUE (tenant_id, id),
  CONSTRAINT jobs_project_tenant_fk FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id),
  CONSTRAINT jobs_submitter_tenant_fk FOREIGN KEY (tenant_id, submitted_by) REFERENCES users(tenant_id, id)
);

ALTER TABLE jobs ADD COLUMN IF NOT EXISTS cancel_requested boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS jobs_queue_idx ON jobs(status, created_at) WHERE status = 'queued' AND cancel_requested = false;
CREATE INDEX IF NOT EXISTS jobs_project_idx ON jobs(tenant_id, project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS job_events (
  job_id uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  sequence bigint NOT NULL,
  event text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (job_id, sequence)
);


CREATE TABLE IF NOT EXISTS idempotency_keys (
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  key_sha256 char(64) NOT NULL,
  request_sha256 char(64) NOT NULL,
  job_id uuid NOT NULL,
  response_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, key_sha256),
  CONSTRAINT idempotency_key_format CHECK (key_sha256 ~ '^[0-9a-f]{64}$' AND request_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT idempotency_job_tenant_fk FOREIGN KEY (tenant_id, job_id) REFERENCES jobs(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS artifacts (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  project_id uuid NOT NULL,
  job_id uuid NOT NULL,
  object_key text NOT NULL,
  sha256 char(64) NOT NULL,
  bytes bigint NOT NULL CHECK (bytes >= 0),
  media_type text NOT NULL,
  manifest_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  UNIQUE (tenant_id, sha256),
  CONSTRAINT artifact_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT artifacts_project_tenant_fk FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id),
  CONSTRAINT artifacts_job_tenant_fk FOREIGN KEY (tenant_id, job_id) REFERENCES jobs(tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS artifacts_retention_idx ON artifacts(expires_at) WHERE expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS audit_events (
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  sequence bigint GENERATED ALWAYS AS IDENTITY,
  actor_subject text NOT NULL,
  action text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('allow', 'deny')),
  subject text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, sequence)
);

CREATE OR REPLACE FUNCTION enforce_job_tenant_consistency()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM jobs
    WHERE id = NEW.job_id
      AND tenant_id = NEW.tenant_id
      AND project_id = NEW.project_id
  ) THEN
    RAISE EXCEPTION 'job does not belong to artifact tenant/project';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS artifacts_job_tenant_check ON artifacts;
CREATE TRIGGER artifacts_job_tenant_check
  BEFORE INSERT OR UPDATE ON artifacts
  FOR EACH ROW EXECUTE FUNCTION enforce_job_tenant_consistency();

-- The worker claims one queued job atomically. User/tenant/project membership
-- is checked at submission and read time; the worker must execute only the
-- tenant/project context returned by this function and must not invent scope.
CREATE OR REPLACE FUNCTION claim_next_job(p_worker_id text)
RETURNS SETOF jobs
LANGUAGE sql
AS $$
  WITH candidate AS (
    SELECT id
    FROM jobs
    WHERE status = 'queued' AND cancel_requested = false
    ORDER BY created_at
    FOR UPDATE SKIP LOCKED
    LIMIT 1
  )
  UPDATE jobs AS j
  SET status = 'running', worker_id = p_worker_id,
      attempt = j.attempt + 1, started_at = COALESCE(j.started_at, now()),
      heartbeat_at = now()
  FROM candidate
  WHERE j.id = candidate.id
  RETURNING j.*;
$$;

-- A stale worker must not silently reappear as a successful job. Recovery moves
-- only running jobs with an expired heartbeat back to queued, bounded by a
-- deployment-selected retry policy in the worker.
CREATE OR REPLACE FUNCTION stale_running_jobs(p_heartbeat_before timestamptz)
RETURNS SETOF jobs
LANGUAGE sql
AS $$
  UPDATE jobs
  SET status = CASE WHEN cancel_requested THEN 'cancelled' ELSE 'queued' END,
      worker_id = NULL,
      heartbeat_at = NULL,
      finished_at = CASE WHEN cancel_requested THEN now() ELSE finished_at END
  WHERE status = 'running' AND heartbeat_at < p_heartbeat_before
  RETURNING *;
$$;
