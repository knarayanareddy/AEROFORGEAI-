# External-agent run status — 2026-12-08

**Overall status: BLOCKED.** No overall completion claim is made. WP0, WP1, WP2, WP4
and WP5 require external dependencies this sandbox cannot supply. WP3's local
transport milestone is implemented and tested; its production milestone is a
separate approval gate and remains BLOCKED. WP6 is out of scope by the handoff.

This is a task-evidence record, not a physics-validation report. It records what
was reviewed, what was implemented, what was actually executed, and which named
dependency blocks each remaining gate.

## Baseline and source state

- Repository: `https://github.com/knarayanareddy/AEROFORGEAI-`
- Confirmed `main` commit: `e67ca03b9beb6753ad125424c246659b38087a2c`
  (`Merge pull request #13 ...`, 2026-12-08 16:59:15 +0100). The handoff text says
  "PR #12 merged"; PR #13 was already merged when work started, so this status
  record supersedes that baseline statement.
- The handoff in `docs/external-agent-integration-handoff.md` is a specification.
  Nothing in this document promotes a fixture, mesh screen, residual convergence,
  short startup run, or browser-worker pass into a physics verdict.

## What was implemented in this session

| Path | Change | Gate it serves |
|---|---|---|
| `src/lib/jobContract.ts` | Versioned job DTO (`browser-euler` / `su2-wedge`), state and event schemas, guards that drop unknown or malformed records, server-body and worker-body mappings. | WP3.1 |
| `src/lib/jobTransports.ts` | `WorkerTransport` (offline worker + inline fallback) and `SseTransport` (relative same-origin `/v1` URLs, replay, cancel, idempotency-keyed submit, artifact hash check) behind one interface. | WP3.2–3.4 |
| `src/hooks/useJobSolve.ts`, `src/hooks/useWedgeSolve.ts` | Offline hook now consumes the shared contract through `WorkerTransport`; the public hook shape and inline fallback are preserved. | WP3.3, WP3.5 |
| `src/components/phase1/EngineJobPanel.tsx`, `src/components/phase1/WedgeVerificationPanel.tsx` | Opt-in local engine job card, explicitly `SCAFFOLD / NOT_RUN`; server artifact bundle is never rendered as the browser Euler verdict. | WP3.5 |
| `vite.config.ts` | Same-origin `/v1` proxy for dev and preview; bearer token injected from the operator environment, not from `VITE_*`; proxy fails closed when the token is absent. | WP3.2, WP3.4 |
| `integration/aeroforge_integration/server.py` | `Idempotency-Key` bound to exact request bytes with replay, `Last-Event-ID` resume support, `response_model=None` for the dual response type. Command, env, cwd and artifact allowlist unchanged. | WP3.2–3.4 |
| `integration/tests/test_service.py` | Auth, typed DTO rejection, idempotent replay, SSE replay/resume, cancel, 429 capacity, artifact allowlist and unavailable-artifact tests. | WP3.3–3.4 |
| `integration/aeroforge_integration/unstructured.py`, `integration/tests/test_unstructured.py` | Fail-closed unstructured restart↔mesh topology verification and shock/pressure extraction with synthetic-field tests. Diagnostic only; `physics_verification: NOT_RUN`. | WP1.4, WP1.6 |
| `integration/README.md`, `docs/execution-plan-from-review.md` | Corrected the "no SU2 binary" contradiction to "no pinned/persistent runner" and documented the new limits. | reporting |

## Verification actually run in this sandbox

| Command | Observed |
|---|---|
| `npm run typecheck` | pass (zero diagnostics) |
| `npm run lint` | pass |
| `npm test` | 36 files, **474 passed / 4 skipped** (includes 33 new contract/transport tests) |
| `npm run build` | pass; single-file `dist/index.html`, 1085.31 kB |
| `PYTHONPATH=integration uv run --with fastapi --with httpx --with pydantic python -m unittest discover -s integration/tests -v` | **31 tests, OK** (18 service/artifact/mesh/residual + 13 unstructured) |
| `git log -1 --format=%H` on `main` | `e67ca03...` |
| Follow-up (same day): Python integration suite after the findings fixes | **43 tests, OK** (12 added: pipeline diagnostics ×6, exec-limit tracking ×4, manifest log exclusion, shuffled-row field summary) |
| Follow-up: `npm ci` in a clean temp dir with repaired lockfile | pass (213 packages, including the previously missing `@tailwindcss/oxide-wasm32-wasi` subtree; lockfile diff is purely additive, 96 insertions / 0 modifications) |
| Follow-up: post-SU2 pipeline smoke with synthetic mesh/restart/history | postprocess → diagnostics → artifacts chain seals a manifest whose physics gate is `NOT_RUN` and whose topology is `PASSED` on shuffled rows; full script still needs CadQuery/Gmsh/SU2 (WP0) |

Environment facts observed here: system Python 3.9.6 without `cadquery`, `gmsh`,
`fastapi` or `pytest`; Python tests were run with `uv` (CPython 3.14 environment)
because the pinned integration dependencies are not installed system-wide. At
session start `npm ci` failed in this checkout with `Missing:
@tailwindcss/oxide-wasm32-wasi@4.3.4 from lock file`; the lockfile was then
repaired additively (see follow-up rows) and a clean `npm ci` verified.
`SU2_CFD` is not on PATH, no pinned runner exists, and
the `docker` executable on this machine is a Redis compatibility shim, not a
container runtime. `sbatch`, `squeue`, `sacct` and `srun` are absent.

The `libGL.so.1` / `libGLU.so.1` import failures are carried from the verified
2026-12-08 baseline record; they were not re-created in this sandbox because no
CAD/Gmsh virtual environment is present here. They remain blockers.

## Work-package gate status

| WP | Status | Evidence / exact missing dependency |
|---|---|---|
| 0 — persistent engine runner | **BLOCKED** | No pinned Linux runner or immutable image digest; missing GL/GLU runtime for CadQuery/Gmsh; SU2 v8.6.0 exists only as an ephemeral `/tmp` binary from earlier work, not a retained runner; no SBOM/OS inventory, non-root sandbox, quotas or artifact store. Owner: Platform/CI or HPC operator. Preflight commands in the handoff have not passed from a clean runner. |
| 1 — tagged CAD → Gmsh → SU2 wedge | **NOT_RUN / BLOCKED** | Contract code, fail-closed extraction, and the pipeline topology gate exist (the shell pipeline now invokes coordinate-based topology verification and attaches the extractor's `NOT_RUN` record), but the actual generated-CAD/unstructured-SU2 case has never run. `physics_verification` stays `NOT_RUN`; the extractor is uncalibrated against a real unstructured SU2 wedge result, and no two-grid sensitivity exists. Depends on WP0. |
| 2 — Phase 2 inlet | **NOT_VALIDATED** | Baseline `rms[Rho] = −8.000826`, 120×60 topology only. Prior ramp errors exceed 2%, higher-order attempts did not reach −8, and the all-supersonic-top case had backflow. No frozen one-factor study, calibrated two-ramp extractor, or second grid. Depends on a real solver runner and engineering approval. |
| 3 — cockpit: local transport | **IMPLEMENTED, NOT ACCEPTED** | Typed contract, both transports, proxy, server idempotency/replay and tests are in place. Local gate requires an actual engine job through a verified runner; jobs remain `SCAFFOLD`/`NOT_RUN`. No security posture is claimed. |
| 3 — cockpit: production | **BLOCKED** | No OIDC, tenant authorization, reviewed TLS ingress, hardened rootless engine sandbox, durable encrypted artifact store, key rotation, threat-model sign-off, penetration review or operational trial. API stays loopback/local-only. |
| 4 — isolator RANS + Slurm | **BLOCKED** | `RANS STARTUP SMOKE ONLY`, `SLURM NOT SUBMITTED`. No cluster, account, partition, site runbook, approved operating point or reference data; no scheduler client present. |
| 5 — standards / licensing | **BLOCKED** | Standards `UNVERIFIED`, distribution/licensing `REVIEW REQUIRED`. No authorized clause-level source material, qualified engineering/quality reviewer, or counsel review. |
| 6 — LLM / RAG / optimization | **OUT OF SCOPE** | Explicitly optional and outside the acceptance gates in the handoff. |

## Review findings — fixed in same-day follow-up

All five findings from the first pass were locally fixable and have been fixed
and re-verified (see follow-up rows in the verification table). None of these
changes advances any work-package gate; WP0/WP1/WP2/WP4/WP5 remain blocked on
their external dependencies.

- `run_wedge_pipeline.sh` hardcoded exit status `0` and never passed
  `--verification` → **fixed**: the script records SU2's actual exit code in
  `solver.json` (written before the fail-closed exit, so failures leave honest
  evidence), invokes `pipeline_diagnostics` after post-processing, and passes
  `--verification verification.json` to the artifacts step. The attached record
  is the extractor's own `NOT_RUN` (still uncalibrated — by construction, now
  from evidence rather than by omission).
- `summarize_restart` required sequential `PointID` → **fixed**: it now checks
  integer/uniqueness only (statistics are order-independent), and ordering
  authority moved to the coordinate-based topology gate, which the shell
  pipeline now invokes as a hard fail-closed step before sealing any bundle.
- `api-runner.log` written after the bundle was hashed → **fixed**:
  `artifacts.build_manifest` excludes both server transport logs
  (`api-runner-raw.log` is still being appended while the bundle is built, so
  hashing it would seal a hash of a moving target; the trimmed copy is derived
  after exit). Both remain downloadable via the API allowlist as operator logs,
  outside the sealed manifest — now stated in the manifest limitations.
- `exec_limited` CPU limit (3600 s) contradicted the server wall timeout
  (1800+120 s) → **fixed**: the CPU soft limit now derives from
  `AEROFORGE_SU2_TIMEOUT` (soft = timeout+120 = server wall, hard = soft+timeout),
  clamped to the server's [30, 7200] range. Still true and still open: resource
  limits are not a sandbox — no network denial, rootless user, read-only root,
  capabilities drop, seccomp/AppArmor, or verified cleanup. That is WP0/WP3-production
  work, not a code tweak.
- `npm ci` lock drift blocked CI → **fixed**: the lockfile was regenerated
  deliberately; the diff is purely additive (the missing
  `@tailwindcss/oxide-wasm32-wasi@4.3.4` subtree, 96 insertions, no version
  changes) and a clean-directory `npm ci` was verified.
- `deploy/slurm/su2-inlet.sbatch` comment assumed CFL 6 → **fixed**: comment
  corrected to the accepted CFL 2 first-order baseline and notes the cfg in
  `CASE_DIR` governs (the script sets no CFL). Still an untested scaffold:
  no cluster run exists.

## Immutable evidence record template for any future run

Attach one record per run containing: commit and clean/dirty state; runner
identity, OS/architecture, exact tool versions, image/binary digest and package
inventory; physical inputs, units, boundary conditions, mesh parameters, solver
config and any declared one-factor change; exact commands and environment without
secrets; start/end times, exit code and scheduler IDs; SHA-256 of geometry, mesh,
config, history, restart, logs and final manifest; raw artifact location and
retention policy; separate mesh/topology/residual/physics/security statuses;
failed and skipped checks; limitations and reviewer; one overall `PASS`, `FAIL`,
`BLOCKED` or `NOT_RUN`. Missing evidence never becomes a pass.
