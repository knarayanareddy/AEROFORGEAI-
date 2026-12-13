# Production Kubernetes foundation

These manifests are a hardened deployment skeleton, not a claim that the
production service is deployable from this repository as-is. They intentionally
contain unresolved image digests and external service references. Run
`scripts/check-production-manifests.py` after substituting reviewed values.

Required operator inputs:

- API and worker image digests, built from the immutable runner process.
- Secret references for OIDC/JWKS, PostgreSQL, object storage, and KMS/HSM.
- NetworkPolicy egress rules for the chosen PostgreSQL/object-store endpoints.
- Reviewed ingress/TLS/CSRF/origin configuration.
- A durable queue/worker implementation using `integration/migrations/001_initial.sql`.
- Backup, restore, retention, alerting, and security-review evidence.

The worker has no network egress in the default policy. The API is not granted
broad egress here; the deployment operator must add narrowly scoped rules for
the selected managed services and document them.
