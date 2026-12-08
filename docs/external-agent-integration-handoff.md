# External-agent handoff: complete the AeroForge integration gates

**Prepared:** 2026-12-08
**Repository baseline:** PR #12 merged; the current checkout contains follow-up working-tree documentation updates. Confirm the latest `main` commit before starting work.
**Purpose:** Assignable, evidence-driven work packages for the remaining CAD/CFD, inlet, service, HPC, and due-diligence integrations. This is a task specification—not a claim that these gates have passed.

## Mission

Complete and document a reproducible, auditable aerospace-analysis workflow while keeping each result's provenance honest. Work in dependency order, preserve failed runs, and do not promote fixture data, mesh validity, residual convergence, or a short startup run into physics validation.

**Do not report overall completion until every required work package has either passed its exit gate or is explicitly marked `BLOCKED` with the external dependency named.** LLM, RAG, and optimization are optional later capabilities and are outside this assignment's acceptance gates.

## Current baseline: verified facts

- The structured SU2 v8.6.0 wedge benchmark is separate evidence: M=5.5, θ=10°, 200×100 quadrilaterals; residual `−8.009653`; restart topology passed; β error `+1.135%`; pressure-ratio error `+0.037%`. This does **not** validate the inlet or the CAD-generated unstructured path.
- The default Phase 2 inlet first-order case reached `rms[Rho] = −8.000826` and passed restart topology at 120×60. It was topology-only; it has no accepted physics verdict.
- Prior inlet boundary-treatment and grid experiments are recorded in `docs/phase-5-inlet-run.md`. None meets the required combination of convergence, physical boundary conditions, both ramp-shock errors ≤2%, and another grid. The all-supersonic-top experiment had backflow and is not an acceptable fix.
- The CadQuery → Gmsh → SU2 adapters, local API harness, artifact manifest, and fixture-based contracts exist under `integration/`. The full generated-CAD/unstructured-SU2 path has not run. The current sandbox's `.venv` has CadQuery 2.5.2 and Gmsh 4.13.1, but imports fail without `libGL.so.1` and `libGLU.so.1`; the only SU2 executable found was ephemeral at `/tmp/SU2-install/bin/SU2_CFD`. Docker/Podman and Slurm commands/controller are unavailable in this sandbox.
- The React cockpit is not connected to the FastAPI service. The service is local-only and single-user; do not deploy it remotely as-is.
- Standards and license references are inventoried, not legally approved or clause-verified.
- The browser-worker serialization defect is fixed. The production browser CI passed after the fix; do not conflate this UI/worker pass with external-engine validation.

## Work package 0 — provision a persistent engine runner

**Dependency:** This must pass before executing Work Package 1.
**Owner needed:** Platform/CI or HPC operator.

### Tasks

1. Provide a stable Linux runner or controlled host with persistent access to CadQuery 2.5.2, Gmsh 4.13.1, and SU2 8.6.0. A container is preferred; the current `integration/container/Dockerfile` installs CAD/mesh dependencies but deliberately does not bundle SU2.
2. Install native libraries required by CadQuery/OpenCascade/Gmsh (currently missing GL runtime libraries), plus all compiler/runtime dependencies if SU2 is built from source. Do not modify the package lock merely to make an import appear to pass.
3. Pin the OS/container image by immutable digest, tool versions/build IDs, and OS package inventory. Retain SBOM and vulnerability output.
4. Enforce non-root execution, isolated scratch space, bounded CPU/RAM/disk/time/processes, no network by default, and explicit input/output mounts. Treat the existing adapter container as a packaging scaffold, not a sandbox by itself.
5. Store raw run data in an artifact store or managed run directory, not Git. Keep exact commands, input hashes, stdout/stderr, exit status, solver history, restart, and image/binary identity.

### Preflight and evidence

Run and record, using the pinned environment:

```bash
python -c 'import cadquery; print(cadquery.__version__)'
python -c 'import gmsh; print(gmsh.__version__)'
gmsh --version
SU2_CFD --help | head -1
```

The banner must identify SU2 v8.6.0. Record host/OS, architecture, package lock hash, container digest, and all versions. If a preflight fails, mark the dependent work package `BLOCKED`; do not silently substitute tools or versions.

**Exit gate:** All imports and version probes pass from a clean runner, and a test job can preserve its full working directory and logs.

## Work package 1 — run the tagged CAD → Gmsh → SU2 wedge

**Dependency:** Work package 0.
**Existing entry point:** `integration/run_wedge_pipeline.sh`.

### Tasks

1. Use the existing simple wedge with explicitly recorded M=5.5, θ=10° physical inputs first. Keep this separate from the structured wedge benchmark.
2. Generate STEP using the pinned CadQuery adapter. Validate one planar face, expected bounds/area, valid STEP re-import, stable boundary metadata, and geometry hash. Confirm that the sidecar tags are not trusted as proof: inspect geometry after re-import.
3. Generate Gmsh mesh with named `inlet`, `outlet`, `farfield`, and `wall` physical groups. Validate full boundary-edge coverage, connectivity, positive area/orientation, quality thresholds, marker counts, and mesh hash. Record mesh-size and cell-count settings.
4. Run SU2 v8.6.0 on the generated mesh. Check process status, all expected outputs, finite conservative states, residual trend and the required residual gate. Verify restart point coordinates/topology against the actual mesh; never assume point ordering.
5. Build a deliberately coarse and a refined unstructured mesh; report sensitivity. Current minimum-angle checks are only a basic mesh screen and do not substitute for boundary-layer adequacy or grid-independence evidence.
6. Implement an **unstructured** shock/pressure extraction method that maps actual restart coordinates/fields to the mesh without assumed ordering. It must be tested against controlled synthetic fields and, critically, calibrated against a real SU2 unstructured wedge result before it can issue a physics verdict. If not calibrated, keep `physics_verification: NOT_RUN`.
7. Compare the extracted wedge β and pressure ratio against the analytic θ–β–M result at the documented 2% limits. Preserve the raw field and extraction report so another reviewer can reproduce the measurements.
8. Produce a hash-verified run bundle with provenance: source revision, parameters, tool IDs, exact commands, inputs, outputs, residual/mesh/physics gate statuses, and limitations. Include no `PASS` if any required check is missing.

### Required tests

- Unit tests for the unstructured parser/extractor: node reordering, shuffled rows, missing nodes, duplicate IDs, malformed/non-finite fields, degenerate mesh cells, shock not detected, multiple candidate jumps, pressure nonpositivity, and wrong boundary markers must fail closed.
- Test on at least two independently generated grid sizes and compare metric movement; never tune against analytic values and then treat that same case as independent validation.
- Exercise the actual container/runner path end to end, not only fixture conversion.

**Exit gate:** A repeatable real CAD → Gmsh → SU2 wedge run, verified topology, passing solver/mesh gates, validated unstructured physics extraction at two grids, and provenance bundle. Until then, keep the unstructured physics status `NOT_RUN`.

## Work package 2 — validate the Phase 2 inlet separately

**Dependencies:** Real solver runner; a reviewed inlet extraction method; the existing saved case and mesh evidence.
**Relevant sources:** `docs/phase-5-inlet-run.md`, `scripts/su2-run.sh`, `src/lib/su2Results.ts`.

### Non-negotiable controls

- Freeze the physical design point, geometry, mesh baseline, material assumptions, and target shock definitions before experimentation.
- Preserve the density residual criterion at **log10 `−8`**. Do not relax it to achieve a green result.
- Change **one boundary-treatment factor per comparison**; keep the physical case and every other solver/mesh factor fixed. Name and justify each change before running it. Keep questionable treatments (including top-boundary backflow) as rejected sensitivities, not candidate acceptance cases.
- Keep the structured wedge result separate. Do not claim inlet validity from wedge, first-order convergence, a schema pass, or topology alone.

### Tasks

1. Reproduce the current first-order baseline and verify its run inputs, logs, residual history, restart coordinates, and mesh connectivity. Preserve it as the control.
2. Review prior boundary tests. Identify exactly one unresolved physical boundary factor to test next, write down the changed line/parameter and expected observable before the run, and use the same physical design and grid for the one-factor comparison.
3. Diagnose numerical stability without relaxing `−8`: record flux, limiter, CFL, reconstruction order, and all other unchanged settings. When a numerical change is tested, keep boundary conditions fixed. Do not bundle a boundary change with a mesh or flux change.
4. Establish the intended physically acceptable boundary setup and obtain a converged field at `−8` or lower. Check finite conservative variables and topology.
5. Run a second grid with the same physical model and accepted boundary treatment. Verify convergence and topology independently on both grids.
6. Calibrate the two-ramp extractor on an independent benchmark/mesh-resolution study before using its output as an acceptance gate. Report β1, β2, p2/p1, p3/p2, uncertainty/sample count, and extraction failure conditions.
7. Compare both ramp shock angles against their analytic references and require **each** angle and each successive pressure ratio to be within 2% on the converged solution and the second grid. Preserve residual histories, solver configs, restart states, scripts, and hashes.

**Exit gate:** Both ramps pass the 2% targets on a converged physical field and another grid; both topologies and conservation/consistency checks pass. Otherwise report `NOT_VALIDATED` with exact failed criteria.

## Work package 3 — connect the proven runner to the cockpit

**Dependency:** Work package 1's runner contract; do not connect the UI to an unverified arbitrary command path.

### Local transport milestone

1. Define a versioned typed job DTO and state/event schema shared by `WorkerTransport` and `SseTransport`.
2. Add frontend API/SSE transport via relative same-origin URLs and Vite dev proxy. Browser code must never call `localhost` or hard-code sandbox hostnames.
3. Preserve browser-worker offline mode. Exercise submit, status, event replay/reconnect, cancel, result, artifact download/hash check, malformed/unknown events, disconnect, retries/idempotency, timeouts, and server errors.
4. Ensure server routes verify artifacts and return only allowlisted content. Do not accept request-supplied commands, executable paths, arbitrary environment, or generated Python/shell.
5. Test equivalent UI semantics for worker and API paths; keep jobs as `SCAFFOLD`/`NOT_RUN` until actual engine evidence exists.

**Local gate:** The cockpit can run a local API job through the same typed job contract; offline worker mode still works and no security posture is implied.

### Production deployment milestone — separate approval gate

Before remote/customer/protected-data access:

- Implement an organization-selected OIDC provider, server-side user and tenant authorization, owner-scoped jobs/artifacts, audit controls, and secret/key rotation.
- Terminate TLS at reviewed ingress; set explicit origin/CSRF/CORS, rate/concurrency, request-size, and abuse limits.
- Run each engine in a pinned rootless sandbox with network disabled, read-only root, dropped capabilities, seccomp/AppArmor, CPU/RAM/process/time/disk quotas, isolated scratch, explicit mounts, and verified cleanup.
- Add durable metadata and artifact stores with encryption, retention/deletion rules, backup/restore, signature creation/verification, and recovery tests.
- Complete threat-model review, penetration/security review, incident/runbook work, vulnerability scanning, SBOM retention, and an operational deployment trial.
- Keep UI hosting separate from CFD execution. Static hosting is not the compute boundary.

**Production gate:** Independent security and operations approval. Until approved, the API remains loopback/local-only.

## Work package 4 — isolator RANS and real Slurm execution

**Dependencies:** Named cluster access, authorized user/account, site runbook, and engineering-approved operating point. Do not request or store cluster secrets in chat or Git; use an approved secret store or cluster-native authentication.

### Inputs required from the engineering/HPC owner

- Cluster, scheduler/partition, account allocation, SU2 binary/container identity, MPI/module environment, scratch/persistent storage policy, wall-time and resource limits.
- Approved isolator inflow/boundary-layer profile, temperature/pressure/Mach, turbulence inputs, back-pressure range, and the physical intent behind each assumption.
- Reference data/source and uncertainty basis for shock-train/isolator quantities.

### Tasks

1. Review `docs/isolator-rans.md` and case builder. Replace exploratory uniform inflow/back-pressure assumptions only with the approved operating point; keep alternate points as clearly labeled sensitivity cases.
2. Validate Slurm preflight and submit a bounded harmless test job. Capture job ID, `squeue`/`sacct` states, exact submitted script, CPU/RAM/wall time, cancellation, timeout, and copied-back failure logs.
3. Submit the isolator RANS smoke case and verify all inputs/outputs; then run multiple duct convective times (documented estimate ≈1.53 ms, about 1,530 physical steps at 1 μs), not just 20 startup steps.
4. Track residuals, time histories, mass conservation, pressure profile, shock location/length, wall shear, and y+ from developed wall shear. Assess inlet/outlet behavior and boundary validity.
5. Perform time-step, inner-iteration, near-wall, and refined-grid studies. Compare to independent reference data with uncertainty and expert review.
6. Test scheduler cancellation, timeout, restart handling, scratch cleanup, and artifact retention. Update scripts/runbooks with measured site-specific values.

**Exit gate:** A real completed Slurm job and independent review of converged/time- and mesh-sensitive RANS evidence. Until then, state `RANS STARTUP SMOKE ONLY` and `SLURM NOT SUBMITTED`.

## Work package 5 — standards, compliance, and licensing review

**Dependency:** Engineering/quality owner, authorized source material, and qualified counsel. Automated tools cannot complete this work package.

- For each standard/reference, record the genuine title and revision, authorized source, exact clause/table/page, applicability, assumptions, units, requirement, code mapping, test evidence, uncertainty, and reviewer approval.
- Remove or keep unavailable any threshold without a traceable source. Distinguish engineering heuristics from compliance. Do not claim AS9100, ITAR/EAR, export authorization, or certification based on this software.
- Ask qualified counsel to review CadQuery, OCP, Gmsh, SU2, PyVista/VTK, native/transitive libraries, linking/distribution, attribution/notices, source-offer obligations, and intended delivery architecture.
- Pin final image digest and OS packages; retain SBOM, notices, vulnerability evidence, image provenance, and signing-key process.

**Exit gate:** Written independent engineering/quality approval and counsel review. Until then keep standards `UNVERIFIED` and distribution/licensing `REVIEW REQUIRED`.

## Work package 6 — optional later capabilities

LLM, RAG, and optimization are excluded from the critical path. If separately authorized after the validated job/result contract exists, require schema-constrained output and human approval for model proposals, source-versioned/cited retrieval, and reproducible optimizer inputs/results using only validated solver evaluations. Never let model output execute arbitrary code or bypass validation gates.

## Reporting checklist for every run

The external agent should attach or link an immutable evidence record containing:

- Commit and clean/dirty source state; runner identity, OS/architecture, exact tool/image versions and digest.
- Physical inputs, units, boundary conditions, mesh parameters, solver config, and declared one-factor change (if applicable).
- Exact commands and environment (excluding secrets); start/end time, exit code, scheduler IDs when applicable.
- Hashes for geometry, mesh, config, history, restart, logs, and final manifest; raw artifact location and retention policy.
- Mesh/topology/residual/physics/security checks as separate statuses; failed and skipped checks; limitations and reviewer.
- One overall status: `PASS`, `FAIL`, `BLOCKED`, or `NOT_RUN`. Never convert missing evidence into a pass.

## Current blockers the project owner must arrange

1. Stable engine runner with GL/GLU native runtime, pinned CadQuery/Gmsh/SU2, and a safe place to retain raw artifacts.
2. Cluster access and site-specific Slurm details for the RANS/cluster work package.
3. Engineering approval of inlet/isolator physical operating assumptions and reference benchmarks.
4. Authorized standards/reference material and qualified engineering/legal reviewers.
5. For production API deployment: identity-provider, ingress/TLS, compute isolation, and storage/retention decisions.

Do not include credentials in the repository or in an agent prompt. Provision them using the project's approved secret management and access-control mechanism.
