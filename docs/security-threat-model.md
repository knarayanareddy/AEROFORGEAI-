# Integration threat model and deployment gates

**Scope:** the new `integration/` local wedge runner and FastAPI job harness. This is an engineering review note, not a third-party security assessment, legal opinion, or compliance attestation.

## Trust boundaries

- Browser/static Vercel hosting is untrusted and does not execute solver work. No API origin has been wired into the cockpit.
- The API process accepts only a strict numeric wedge schema. It never accepts shell text, arbitrary executable paths, uploaded geometry, LLM code, or arbitrary environment variables.
- The API invokes one fixed repository script with argument arrays (no shell); it creates one private run directory, uses a minimal environment, one active job, a fixed binary path from operator configuration, and a finite wall-clock limit. A separate launcher applies CPU, address-space, file-size, file-descriptor, process-count, and core-dump limits.
- Artifacts are hash-listed and served only through a small filename allowlist for a succeeded job. Bundle assembly re-hashes inputs immediately before archiving.
- Job metadata is local SQLite. The service marks in-flight jobs failed after restart rather than claiming they resumed; generated run files remain for operator review.

## Threats and current controls

| Threat | Current control | Residual / required before remote or protected use |
| --- | --- | --- |
| Command injection / arbitrary process execution | Closed Pydantic schema; fixed command and executable; no request-controlled paths; `shell=False` | Review all future adapters and ensure no user-provided config becomes executable input |
| Unauthorized job/artifact access | Constant-time bearer-token check on job routes; 32-character minimum; no default token | Shared single-user token is not identity/RBAC; rotate/secret-store it; add OIDC, per-user ownership and audit before remote use |
| Public exposure / browser CSRF | Loopback default, no CORS, bearer header (not cookie); remote bind requires explicit risk acknowledgment | No TLS, network policy, reverse-proxy hardening or CSRF threat assessment for remote mode; leave loopback only |
| Resource exhaustion | One concurrent job; wall timeout; POSIX rlimits; no user uploads; output size cap for captured API log | No filesystem quota, process sandbox, seccomp/AppArmor profile, cgroup budget, request rate limit, or multi-tenant scheduler |
| Solver/CAD library compromise | Separate process from API; selected tools run in version-checked environment | Pipeline currently runs on the same host; container is not yet digest-pinned or configured `--network=none`, read-only root, dropped capabilities, or cgroup constraints. Do not treat rlimits as a sandbox |
| Artifact tampering / path traversal | SHA-256 manifest and re-hash before bundle; path containment checks; download allowlist | No managed signing-key service, key rotation, receiving-side signature verification, immutable object store, or retention policy |
| Service restart / lost execution state | SQLite job/event store; interrupted jobs become `failed` on restart | No durable queue or resumable checkpointing; operator must reconcile orphaned files |
| Misleading engineering conclusions | Mesh, residual and physics gates are separate; unstructured physics status defaults to `NOT_RUN` | No unstructured shock extractor, mesh independence, external reference comparison, or V&V approval in this path |
| Export-control / standards misstatement | Existing UI/manifest disclaimer remains; this technical integration makes no legal ruling | Qualified export-control counsel must supply/approve policy. Standard citations need clause-by-clause engineering/legal review |

## Required production gates

1. Threat-model review by security owner and penetration tests of auth, isolation, artifact access, cancellation, request limits, and multi-tenant boundaries.
2. Dedicated execution worker/container with pinned image digest, no network, non-root identity, read-only root, bounded scratch disk/CPU/RAM/processes, seccomp/AppArmor policy, short-lived credentials, and verified cleanup.
3. OIDC or equivalent identity, authorization by job owner and project, CSRF/CORS policy appropriate to deployment, TLS, rate limiting, audit retention, incident handling, and secret/key rotation.
4. Durable database/queue and artifact store with retention, deletion, backup, signed manifests, receiving-side verification, and tested recovery.
5. Qualified legal review of export-control policy and standards provenance. No `ITAR/EAR`, AS9100D, production security, or export authorization claim is supported by this code.
6. Run-specific provenance: CAD/Gmsh/SU2 versions, immutable image digest, source revision, full input hashes, hardware/runtime, resource limits, raw logs, output hashes, and gate results.

Until all gates are closed, the service is a local engineering harness only and must not be exposed to customer, sensitive, or export-controlled data.
