# Production operator handoff

This document records what the repository now provides and what an operator must
supply before enabling protected or customer workloads. It is intentionally a
checklist, not a production approval.

## Current release profile

The first browser release is `validated-wedge-euler-v1`. Build it with:

```sh
npm run build:production
```

It exposes only Mission Control and the deterministic browser Wedge Verification
panel. It does not expose external CAD/CFD/FEA, retrieval, optimization, or
multi-tenant job panels.

## Engine runner last mile

1. Resolve the approved Python base image digest.
2. Build `integration/container/Dockerfile` with
   `PYTHON_BASE_DIGEST=sha256:<approved digest>`.
3. Push the image to the approved registry.
4. Capture its immutable `repository@sha256:...` identity using
   `integration/container/capture-provenance.sh`.
5. Retain the image inspection, OS package inventory, pip inventory, SBOM,
   vulnerability scan, and preflight output.
6. Obtain and independently verify a signed image provenance/attestation. The
   capture script's `provenance.json` is a hash inventory, not a signature.
7. Fill a reviewed copy of `integration/container/image-lock.example.json`,
   including the retained attestation path.
8. Run the worker rootless with no network, a read-only root, dropped
   capabilities, seccomp/AppArmor, explicit scratch, and resource quotas.

The current sandbox has no container runtime, registry, or Linux worker, so this
step cannot be completed here. The Dockerfile and capture script fail closed
without the missing identity inputs.

## CFD evidence last mile

Run:

```sh
AEROFORGE_IMAGE_DIGEST=sha256:<runner-image-digest> \
AEROFORGE_RUNNER_IDENTITY=/path/to/runner-identity.json \
SU2_BIN=/absolute/path/to/SU2_CFD \
./integration/run_wedge_matrix.sh \
  --workdir-root build/integration-wedge-matrix \
  --sizes 0.08,0.04
```

The matrix runner retains every work directory and writes a matrix summary. It
fails unless every grid has:

- a complete hash manifest;
- immutable runtime identity;
- coordinate-verified restart topology;
- a passed residual gate; and
- a calibrated physics verification record with `status=PASSED`.

The existing extractor is deliberately still `NOT_RUN` until calibration is
reviewed. Do not change that status only to make the matrix green.

## Durable service last mile

The repository provides:

- `integration/migrations/001_initial.sql` for tenants, users, projects,
  memberships, jobs, events, idempotency, artifacts, audit records, queue claim,
  and stale-worker recovery;
- `integration/aeroforge_integration/postgres_store.py` for tenant/project-scoped
  PostgreSQL operations;
- `integration/aeroforge_integration/object_store.py` for the content-addressed
  artifact contract and local test implementation;
- `openapi/aeroforge-v1.yaml` for the versioned API contract;
- `integration/aeroforge_integration/production_app.py`, which is deliberately
  unavailable until the durable adapter is enabled.

Before enabling it:

1. Provision PostgreSQL with encryption, migrations, backups, and a tested
   restore procedure.
2. Provision encrypted object storage with tenant-scoped access, retention,
   deletion/legal-hold rules, and lifecycle logging.
3. Wire the PostgreSQL adapter and object-store implementation into the API and
   worker. Do not route production traffic to `server.py`; that file is the
   SQLite local harness.
4. Generate the TypeScript client from the OpenAPI contract or keep the existing
   typed transport contract synchronized by CI.
5. Run restart, idempotency, retry, cancellation, heartbeat, duplicate-worker,
   quota, and cross-tenant tests against staging.

## Identity and security last mile

Configure:

- OIDC issuer, audience, and a deployment-supplied JWKS file/reference;
- server-side role and tenant/project authorization;
- KMS/HSM signing-key reference and rotation procedure;
- HTTPS ingress with exact origin/CORS/CSRF policy;
- rate limits, request-size limits, concurrency quotas, and abuse controls;
- rootless, network-isolated worker execution;
- audit event retention and alerting;
- independent threat-model and penetration review.

`integration/aeroforge_integration/oidc.py` validates RS256/ES256 JWTs and drops
unknown roles. It does not replace an identity provider, key rotation, ingress,
or a security review.

## Operations gate

Before staged rollout, record:

- queue depth, job latency, CPU, memory, disk, and failure-rate dashboards;
- alerts and on-call ownership;
- cancellation/timeout and failed-run retention tests;
- backup/restore and disaster-recovery objectives;
- staging deployment with the same images and configuration shape;
- a measured Kubernetes worker run;
- a measured Slurm run only if Slurm is part of the supported product;
- internal pilot, design-partner pilot, and general-availability approvals.

Until these records exist, production configuration must remain fail-closed and
the system must not process protected or customer data.
