# External-agent run status — 2026-12-08

**Overall status: BLOCKED.** No overall completion claim is made. WP0, WP1, WP2, WP4
and WP5 require external dependencies this sandbox cannot supply. WP3's local
transport milestone was exercised end-to-end through the cockpit UI on loopback
(see below); its production milestone is a separate approval gate and remains
BLOCKED. Jobs remain `SCAFFOLD`/`NOT_RUN`. WP6 is out of scope by the handoff.

This is a task-evidence record, not a physics-validation report. It records what
was reviewed, what was implemented, what was actually executed, and which named
dependency blocks each remaining gate. WP3's local transport milestone has now
been exercised end-to-end through the cockpit UI on a loopback-only dev
machine; its production milestone is a separate approval gate and remains
BLOCKED. Jobs remain `SCAFFOLD`/`NOT_RUN`. WP6 is out of scope by the handoff.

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
| Follow-up (same day): runner provision + real pipeline run | `integration/runner/provision.sh` provisions/re-verifies `build/runner/` (venv CadQuery 2.5.2, Gmsh 4.13.1; official SU2 v8.6.0 binary pinned by SHA-256; identity record valid JSON). `integration/run_wedge_pipeline.sh` executed CadQuery → STEP → Gmsh → SU2 against that runner: SU2 exit 0, topology PASSED (max coordinate error 0.0), residual gate NOT_PASSED (−1.336, flat from ~iteration 500), physics NOT_RUN, bundle sealed `build/integration-wedge/aeroforge-run.zip` sha256 `c1b37f887904440a2f029aabd283d426f70803fb04e46b5351566a0734a40f41`. Mesh deterministic across runs (identical msh/su2 digests). |
| Follow-up: `gmsh_adapter` stdout hygiene | Gmsh console output no longer prepends `mesh-summary.json`; stdout is pure JSON with the Gmsh log embedded as `gmsh_log` (22 lines). `bash -n` on the pipeline and provisioning scripts pass; 43 Python tests OK. |
| Follow-up: local API runner harness repair | Running a real job through the loopback API exposed three defects, all fixed in commit `0169476`: the locked job env fell back to system `python3` (no cadquery/gmsh) — added an operator-pinned `AEROFORGE_PYTHON` (absolute/executable validated like `SU2_BIN`, never request-controlled); `python -m aeroforge_integration.server` exited silently — added the `__main__` guard; `exec_limited` hard-failed on macOS (`RLIMIT_AS` rejected outright, `RLIMIT_NPROC` counts per-UID processes and made fork impossible — now warned-not-dropped, `RLIMIT_NPROC` Linux-only) and the sealed bundle picked up tool-state dirs (`.cache/ezdxf`, `Library/Preferences/fltk.org`) — now excluded from the manifest; 45 Python tests OK. |
| Follow-up: WP3 local gate exercised through the cockpit UI | API server (loopback 127.0.0.1:8377, operator-held token, runner env pinned) + Vite dev proxy (bearer injected from operator env, never `VITE_*`). Browser flow: "Wedge Verification" → "Local engine job" → "Submit local job" → SSE events `1 queued / 2 running / 3 artifacts / 4 succeeded` → job `da92fe0c0f8d44c4890996250c407efd` **succeeded** (~30 s). Bundle `aeroforge-run.zip` sha256 `5fccee6416c7fce3a05631ad72dc92d36f5a5ff2aa5ef3312b6af383f48796f7` — UI "hash verified" note, sidecar and on-disk `shasum` all agree. API-level checks from the same session: unauthenticated `POST /v1/jobs` → 401; non-allowlisted artifact (`wedge.su2`) → 404; sealed manifest clean of tool-state dirs; physics `NOT_RUN`, mesh gate passed, solver exit 0. Bundle retained at `build/job-service-e2e/runs/da92fe0c0f8d44c4890996250c407efd/` (gitignored local evidence). |

Environment facts observed here: at session start there was no CAD/Gmsh virtual
environment; one was then provisioned at `build/runner/venv` (CPython 3.11.17)
and the `libGL.so.1` / `libGLU.so.1` CadQuery/Gmsh import failures from the
2026-12-08 baseline **did not reproduce** — both packages import and both
version probes return the pinned versions. `SU2_CFD` is not on PATH; the
runner uses `build/runner/bin/SU2_CFD` (official macOS v8.6.0 x86_64 build,
running under Rosetta 2 on this arm64 host). `sbatch`, `squeue`, `sacct` and
`srun` are absent. The `docker` executable on this machine is a Redis
compatibility shim, not a container runtime.

`npm ci` failed in this checkout with `Missing:
@tailwindcss/oxide-wasm32-wasi@4.3.4 from lock file`; the lockfile was then
repaired additively (see follow-up rows) and a clean `npm ci` verified.

## Work-package gate status

| WP | Status | Evidence / exact missing dependency |
|---|---|---|
| 0 — persistent engine runner | **BLOCKED (local runner provisioned; production runner open)** | Local runner provisioned on macOS arm64: venv (CadQuery 2.5.2, Gmsh 4.13.1) + official SU2 v8.6.0 binary (x86_64 under Rosetta 2), identity record in `build/runner/runner-identity.json`, digests pinned in `integration/runner/`. **Production gate still open**: no Linux container image digest (Dockerfile uses floating tag), no OS inventory/SBOM, no non-root sandbox, no quotas, no managed artifact store. Owner: Platform/CI or HPC operator. |
| 1 — tagged CAD → Gmsh → SU2 wedge | **PARTIAL — pipeline verified end-to-end, physics NOT_RUN** | Real run on local runner (2026-12-08, `build/integration-wedge/`): CadQuery → STEP (sha256 recorded) → Gmsh 4.13.1 → 2,776 nodes / 5,303 triangles (min angle 38.6°), all four markers, gates passed → SU2 v8.6.0 exit 0 (24 s wall). Topology verified against actual coordinates (max error 0.0, ordering not assumed). **Not converged**: density residual −1.336 after 3,000 iterations (target −8), flat from ~iteration 500. The log's "Local time stepping (steady state simulation)" confirms a steady solve, so `Outer/Time_Iter = 0` in the history is expected local-time-stepping behaviour, not a defect. Extractor refuses to issue a verdict ("multiple candidate jumps on cut: 3"). Bundle sealed with physics `NOT_RUN`. Two-grid sensitivity and extractor calibration remain open. |
| 2 — Phase 2 inlet | **NOT_VALIDATED** | Baseline `rms[Rho] = −8.000826`, 120×60 topology only. Prior ramp errors exceed 2%, higher-order attempts did not reach −8, and the all-supersonic-top case had backflow. No frozen one-factor study, calibrated two-ramp extractor, or second grid. Depends on a real solver runner and engineering approval. |
| 3 — cockpit: local transport | **LOCAL GATE MET (loopback, dev machine only) — not production acceptance** | Typed contract, both transports, proxy, server idempotency/replay and 45 tests in place; **verified end-to-end through the cockpit UI on 2026-12-08** (see verification table follow-up row): real engine job `da92fe0c…` succeeded via the same typed contract the offline worker uses; hash-verified artifact download; allowlist enforced (404 on non-allowlisted artifact); offline worker path preserved. Jobs remain `SCAFFOLD`/`NOT_RUN`; residual/topology/physics verdicts in this panel remain NOT_RUN. No security posture is claimed beyond loopback + operator-held token. |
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

## Evidence record — WP1 wedge pipeline on local runner (2026-12-08)

One record for the executed run. Pre-run state: `main` at `440e784`, working
tree dirty with the runner infrastructure (`integration/runner/`,
`integration/run_wedge_pipeline.sh`, `integration/aeroforge_integration/gmsh_adapter.py`,
`integration/container/`, `docs/`). No commits were made from this session's
runner changes at execution time.

- **Runner / environment:** macOS arm64 (Darwin 25.2.0), Apple clang 21.0.0,
  8 cores. `build/runner/venv` CPython 3.11.17; CadQuery **2.5.2**, Gmsh
  **4.13.1**; SU2 **v8.6.0 "Harrier"** — official macOS x86_64 release zip
  running under Rosetta 2 on arm64 (recorded as such; not a native production
  runner). Runner identity: `build/runner/runner-identity.json`
  (`aeroforge.runner.v1`). SU2 archive SHA-256 `8f3c0abb25de7d11107920935a258475746500808f22949b6c234d1f27833e8a`
  (pin file `integration/runner/SU2-8.6.0-macos.sha256`); extracted binary
  SHA-256 `926a2a230eaa7599be8d7fc42495cc3d6e69bf21933411d78fc112822a24fa71`
  (recorded in `runner-identity.json`).
- **Physical inputs:** inviscid wedge, Mach 5.5, θ = 10°, AoA 0°,
  P∞ = 100,000 Pa, T∞ = 300.0 K, REF_LENGTH 1.0 m, γ = 1.4
  (calorically perfect). Gmsh target size 0.04 m. Case generated by
  `scripts/build-su2-wedge.py` from the CAD-produced STEP
  (`build/integration-wedge/cad/wedge.step`, sha256 recorded in
  `mesh-summary.json` as `98b78db2e194d29ad97d9c4a3c09a91f1ea1400e4e4945336a446bdc7a319ed1`).
- **Solver config:** EULER, `AUSMPLUSUP`, MUSCL + Venkatakrishnan, implicit
  local time stepping (steady solve), CFL 2.0, `LINEAR_SOLVER=FGMRES` /
  `LU_SGS`, `ITER=3000`, `CONV_RESIDUAL_MINVAL=-8`, `OUTPUT_WRT_FREQ=3000`.
- **Commands (local, loopback only, no secrets):**
  `PYTHON=build/runner/venv/bin/python SU2_BIN=build/runner/bin/SU2_CFD integration/run_wedge_pipeline.sh --workdir build/integration-wedge`
- **Outcome / exit codes:** pipeline exit 0; SU2 exit 0, ~23–24 s solver
  wall. Mesh: 2,776 nodes, 5,303 triangles, 247 boundary edges,
  min angle 38.64°, all four markers (`inlet` 25 / `outlet` 21 / `farfield`
  100 / `wall` 101) — **mesh gate PASSED**.
- **Hashes:** msh `8ac0656397992585ae7d5dd97f738c3b3160ab9fc84ca5260544461bed837428`;
  su2 `4d790df8391518adad195c36c3c6576a139d29db58a4b1f793da3aaa852e2345`;
  bundle `build/integration-wedge/aeroforge-run.zip` sha256
  `c1b37f887904440a2f029aabd283d426f70803fb04e46b5351566a0734a40f41`
  (artifacts workdir is gitignored local evidence only; no managed store).
- **Gates:** topology **PASSED** (2,776 points, max coordinate error 0.0 m,
  tolerance 4×10⁻⁷ m, row order not assumed); residual gate **NOT_PASSED**
  (density log10 residual −1.336 after 3,000 iterations; flat from ~iteration
  500; `residual_still_decreasing: true`, far above the −8 target);
  physics verification **NOT_RUN** (extractor refused: "multiple candidate
  jumps on cut: 3"; field statistics and topology recorded independently);
  security **not assessed** (local loopback only).
- **Artifacts / retention:** raw workdir retained at `build/integration-wedge/`
  on the dev machine only; no retention policy; not a managed artifact store.
- **Limitations / reviewer:** steady local-time-stepping Euler solve on a
  first-order unstructured 2-D triangle mesh; physics verdict requires
  extractor calibration on a real unstructured result and a two-grid
  comparison (open); x86_64 binary under Rosetta 2 is not evidence for the
  production Linux runner; no review has been performed by a second party.
- **Overall status: BLOCKED** (WP1 partial; production WP0 open). No
  completion or physics claim is made.

## Evidence record — WP3 local transport gate, browser-verified (2026-12-08)

- **State under test:** commit `0169476` (`fix(integration): repair local API
  runner harness and seal clean bundles`) — unpushed at browser-verification
  time; pushed together with this record.
- **Topology:** browser → Vite dev server (127.0.0.1:5199) → same-origin `/v1`
  proxy injects `Authorization: Bearer <operator token>` (from operator env,
  never a `VITE_*` var; proxy fails closed without it) → loopback FastAPI job
  service (127.0.0.1:8377, token `/tmp/aeroforge-e2e-token`, uncommitted,
  64 hex) → `exec_limited` → `run_wedge_pipeline.sh` → runner (CadQuery
  2.5.2 / Gmsh 4.13.1 venv, SU2 v8.6.0 binary under Rosetta 2).
- **Browser flow observed:** "Wedge Verification" → "Local engine job · typed
  transport · SCAFFOLD / NOT_RUN" panel → "Submit local job" → SSE `1 queued`,
  `2 running`, `3 artifacts`, `4 succeeded` → job id
  `da92fe0c0f8d44c4890996250c407efd`, `status: succeeded`, ~30 s wall.
  Panel rendered `aeroforge-run.zip · sha256 5fccee6416c7… · hash verified`.
- **Independently checked on disk/API:** sidecar and `shasum -a 256` agree on
  `5fccee6416c7fce3a05631ad72dc92d36f5a5ff2aa5ef3312b6af383f48796f7`;
  unauthenticated `POST /v1/jobs` → 401; `GET artifacts/wedge.su2` → 404
  (allowlist); sealed manifest lists no `.cache/` or `Library/` entries (19
  artifacts; fix verified in a real run, previously sealed the ezdxf/FLTK
  tool state); physics verdict remains `NOT_RUN`, residual verdict remains
  `NOT_PASSED` in the pipeline output; the panel carries an explicit
  artifact-handling-only disclaimer.
- **Not evidence of:** any production security posture, any physics validation,
  the Linux runner, or engine-verified acceptance of the WP3 *production*
  milestone (OIDC, TLS, tenant authz, hardened sandbox, durable store, key
  rotation, pentest, ops trial — all still open). The pre-exclusion API job
  `56af4fd7…` (bundle sha256 `1afcc1af…`) sealed tool-state dirs; it was
  superseded by the exclusion fix and is not part of the evidence.
- **Retention:** raw run retained at gitignored
  `build/job-service-e2e/runs/da92fe0c0f8d44c4890996250c407efd/`; operator
  logs (`api-runner.log`, `api-runner-raw.log`) are outside the sealed
  manifest by design and are not hashed evidence.
- **Overall: LOCAL GATE MET (loopback only).** Production WP3 remains BLOCKED.
  No completion or physics claim is made.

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
