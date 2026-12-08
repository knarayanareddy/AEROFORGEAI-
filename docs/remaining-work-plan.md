# Remaining work plan — evidence to a usable CFD workflow

**Status date:** 2026-12-08

**Baseline:** PR #12 is merged. The production browser-worker failure was fixed by keeping callback functions out of structured-clone worker events; the regression test and production browser CI pass. This plan covers the remaining execution, validation, deployment, and due-diligence gates. It does not upgrade any existing result's provenance.

## Goal and completion rule

Deliver one auditable workflow from an explicitly parameterized design through CAD, mesh, CFD, post-processing, artifact verification, and (eventually) a controlled service boundary. Every stage must retain inputs, versions, hashes, raw output, and honest status. A phase is complete only when its exit evidence exists; code generation, schema checks, residual convergence, a smoke run, or green CI alone do not prove physical accuracy or production readiness.

## Critical path at a glance

1. **Provision an engine-capable runner** — the current environment cannot execute the full CAD/Gmsh/SU2 chain.
2. **Prove the tagged CAD → mesh → SU2 wedge path** — first external-engine end-to-end gate; implement the unstructured physics oracle before claiming success.
3. **Close inlet physics independently** — preserve the physical case and the `−8` residual gate; change one boundary-treatment factor at a time; require both ramp shocks within 2% on a converged field and another grid.
4. **Integrate the proven runner through the API and cockpit** — first local transport, then production controls; do not deploy an unrestricted local harness.
5. **Run and validate the isolator RANS case on an actual cluster** — requires cluster access; its existing short startup run is only smoke evidence.
6. **Close standards, licensing, and operational due diligence** — prerequisites for any compliance, distribution, or protected-data claim.

LLM, RAG, and optimization remain optional later capabilities. They are not prerequisites for the above gates and should not be used to mask them.

## Workstreams and acceptance gates

### 0. Obtain a reproducible engine environment

**Current state:** The sandbox contains a usable SU2 v8.6.0 executable at `/tmp/SU2-install/bin/SU2_CFD` (not on `PATH`), and the locked CadQuery 2.5.2 / Gmsh 4.13.1 Python packages are in `.venv`. The SU2 structured wedge and first-order inlet baselines were rerun successfully as recorded below. However, CadQuery import fails on missing `libGL.so.1`; Gmsh import fails on missing `libGLU.so.1`; Docker/Podman are absent; and the SU2 binary/source location is ephemeral. Thus the full CadQuery → Gmsh → SU2 path is still blocked and has not been run.

**Actions**

- Choose a dedicated Linux runner or controlled host that can run the selected CadQuery, Gmsh, and SU2 versions. A container is preferred; a documented native environment is acceptable for the first experiment if container execution is unavailable.
- Verify the exact binaries and imports before attempting a case: CadQuery import, `gmsh --version`, and `SU2_CFD --version`. Record OS/architecture, package/build identity, image digest if applicable, and required shared libraries.
- Pin the engine environment and dependencies. Capture an SBOM and license notices; do not distribute the image until licensing review is complete.
- Use an isolated, non-root workspace with bounded time, CPU, memory, and disk. Keep raw inputs and logs outside Git under an explicitly managed artifact location.

**Exit gate:** A clean runner can execute the three engine preflights with recorded versions and can preserve a complete work directory. A missing engine is a blocker—not a reason to substitute synthetic output or a different solver silently.

### 1. Prove CAD → Gmsh → SU2 on the simple wedge

**Current state:** The adapter chain and mesh/case contract tests are implemented. The mesh tests use fixtures; the unstructured-grid physics verdict remains `NOT_RUN`.

**Actions**

1. Start with the same simple wedge and explicitly recorded physical case as the existing structured wedge benchmark. Do not treat that structured benchmark as evidence for the CAD-generated unstructured path.
2. Generate STEP in CadQuery; record geometry validity, dimensions, and stable face tags. Re-import and compare geometry properties.
3. Mesh in Gmsh; verify all required physical groups, boundary coverage, cell orientation, and configured quality limits. Convert to SU2 and independently inspect the resulting mesh.
4. Run the selected SU2 version in the isolated runner. Preserve the config, mesh, engine identity, stdout/stderr, exit status, history, restart, and all generated artifacts.
5. Implement and review an unstructured-field shock/pressure extraction oracle before grading physics. Verify restart coordinates/topology by coordinates, not assumed node order.
6. Compare extracted values to the analytic wedge theory using the documented tolerances. Run a second grid and report grid sensitivity; record failures as failures.
7. Add an opt-in real-engine regression job or immutable real-run fixture to CI. Label synthetic fixtures separately and never let them satisfy the real-run gate.

**Exit gate:** Reproducible CAD, tagged mesh, SU2 execution, topology verification, independently extracted physical quantities, physics comparison, and hash-verified artifact bundle all succeed. Only then mark the unstructured wedge path as executed; do not generalize that result to the inlet.

### 2. Establish inlet physics without changing the acceptance basis

**Current state:** A first-order inlet run reached the residual target and restart topology was checked. Exploratory ramp-shock metrics missed the 2% targets; the inlet is not physics-validated. Higher-order runs did not establish the required result.

**Actions**

- Freeze and record the physical inlet geometry, design point, mesh definition, solver version, case settings, and acceptance script as the comparison baseline.
- Preserve the existing log-residual convergence gate of `−8`. Do not relax it to obtain a green result.
- Create a controlled boundary-treatment experiment: change exactly one boundary-treatment factor per case, keeping the physical case and all other settings fixed. Record each change, reason, and raw result; do not select a boundary condition only because it produces a favorable metric.
- Use a converged field and a second grid for the selected treatment. Verify topology on each grid. Implement/verify extraction of both ramp shocks independently.
- Report both shock-angle errors, pressure and conservation checks, residual histories, and grid-to-grid sensitivity. If either shock misses its 2% target, if the field fails the `−8` gate, or if the second-grid result is absent, the result remains unvalidated.

**Exit gate:** Both ramp shocks meet their 2% targets on a converged field and another grid, with topology and consistency checks passing. Keep wedge benchmark evidence separate from this inlet verdict.

### 3. Connect the proven job path to the cockpit, then harden for deployment

**Current state:** A local, bearer-protected, single-user FastAPI/SQLite harness and contract tests exist. The React cockpit is not connected to it. The API is not production-ready.

**3A — Local transport integration (after Workstream 1 passes)**

- Define a typed job contract shared by the current browser-worker transport and the API/SSE transport.
- Add a same-origin, relative-URL frontend transport; use the development proxy for local API routing. The browser must never call `localhost` directly.
- Test job start, progress, result, artifact retrieval/hash verification, cancellation, disconnect/reconnect, malformed events, duplicate requests, and service failure. Keep the worker usable as an offline path.
- Keep raw solver execution behind a fixed, allowlisted process boundary; do not execute arbitrary generated Python, shell, or user-supplied commands.

**3B — Production readiness (before external access or protected/customer data)**

- Select an identity provider and implement OIDC plus server-enforced user/tenant authorization; remove the single shared bearer-token trust model for remote use.
- Terminate TLS at a reviewed ingress; apply origin/CSRF protections as applicable, request and upload limits, rate/concurrency quotas, and explicit tenant isolation.
- Run solvers in rootless, pinned, network-restricted containers with read-only base filesystems, bounded CPU/RAM/disk/time, isolated scratch, explicit mounts, and validated inputs/outputs.
- Choose durable metadata and content-addressed artifact storage, encryption, retention/deletion rules, backup/restore, and signed-manifest verification. Define key provisioning and rotation.
- Complete threat modeling, dependency/image scanning, SBOM retention, incident logging, deployment runbooks, and an independent security review.
- Host the UI and execution service separately if needed: static hosting (including Vercel) is not the CFD execution boundary.

**Exit gate:** Local worker and API produce the same job semantics; production access control, isolation, persistence, retention, recovery, and operational tests pass. Until then, label the API local-only and keep it off the public internet.

### 4. Validate isolator RANS and execute Slurm on a real cluster

**Current state:** The standalone isolator SST RANS generator and mesh exist. A 20-time-step startup run only established that SU2 read the case and advanced; it was not converged and did not establish a shock train or validation result. Slurm scripts exist but have never been submitted. This environment has no scheduler client/controller.

**Prerequisites**

- Arrange access to a named cluster/partition and its scheduler, SU2 v8.6.0-compatible binary/container, site modules, permitted storage, and an authorized account. Record site-specific submission directives. No local mock or `--dry-run` counts as a cluster execution.
- Obtain an engineering-approved isolator operating point, inlet/boundary-layer profile, and justified back-pressure range. Current uniform inflow and exploratory back-pressure are not accepted operating conditions.

**Actions**

1. Verify the Slurm preflight and submit a low-risk, bounded test job. Record job ID, scheduler transitions, CPU/memory/wall time, cancellation behavior, and retained failure logs.
2. Submit the isolator case as a smoke job; confirm inputs and outputs, then scale to multiple duct convective times (the current documented estimate is about 1.53 ms, roughly 1,530 steps at 1 μs).
3. Track residuals, mass conservation, pressure profile, shock position/length, and wall shear over physical time. Reassess `y+` from developed wall shear; refine wall spacing as needed.
4. Perform time-step, inner-iteration, and at least one refined-grid study. Compare to an independent, applicable shock-train/isolator reference and document uncertainty and mismatches.
5. Test cancellation, timeout, scratch cleanup, and failure-artifact retention under Slurm; update site runbooks using measured—not guessed—resource limits.

**Exit gate:** A real Slurm job is completed and reproducible; scheduler evidence is retained; RANS is adequately converged in physical time and mesh/time-step sensitivity; wall treatment and KPIs are supported; comparison to independent data is reviewed. Until then, report `RANS scaffold / smoke only` and `Slurm not submitted`.

### 5. Close standards and licensing due diligence

**Current state:** References are inventoried and visibly unverified. Existing policy thresholds are illustrative, not approved limits. Package metadata is not legal approval; OCP/native distribution obligations remain open.

**Actions**

- An engineering/quality owner obtains authorized standards and source documents. Build a traceability record for each requirement: title/edition/revision, clause/page/table, applicability, equation/limit, assumptions, units, software mapping, verification test, and reviewer approval.
- Remove or keep unavailable any criterion without authoritative evidence. Have the responsible compliance/quality authority determine what certification applies; do not infer AS9100, ITAR/EAR, or other compliance from software tests.
- Have qualified counsel review CadQuery, OCP, Gmsh, SU2, PyVista/VTK, transitive native libraries, linking/distribution, notices, source obligations, and the intended delivery model.
- Pin image digests and native/package versions; retain SBOMs, vulnerability results, license notices, build provenance, and artifact signatures.

**Exit gate:** Engineering/quality approves clause traceability and counsel signs off the distribution model; deployment manifests and deliverables contain the required notices. Until then, keep references marked `UNVERIFIED` and avoid compliance or legal-approval claims.

### 6. Optional later: LLM, RAG, and optimization

Defer until the real solver path, job/result contract, and provenance controls are stable. If approved later: constrain LLM output to typed intent with human approval; retrieve only from a versioned, traceable corpus with citations; optimize only deterministic, resource-bounded, validated solver evaluations. These are explicitly not gates for Workstreams 0–5.

## Decision gates and stop conditions

- **No runner or engine identity:** stop Workstream 1 and arrange a suitable environment; do not claim a CAD-to-CFD run.
- **No validated unstructured oracle:** the CAD/Gmsh/SU2 job may establish execution and artifact plumbing, but its physics remains `NOT_RUN`.
- **Inlet misses either shock target, `−8` residual, or second grid:** preserve the failure and continue one-factor-at-a-time diagnosis; no inlet validation claim.
- **No cluster access:** Slurm/RANS cluster execution remains blocked; do not substitute local execution or label scripts as submitted.
- **No security, standards, or legal approval:** keep service private/local and all compliance/licensing status unverified.

## Progress record

Update this document only when new evidence is reproducible. For each gate, record the commit, runner/cluster, engine and image identity, input/artifact hashes, commands, raw output location, measured criteria, reviewer, and a direct `PASS`, `FAIL`, `BLOCKED`, or `NOT_RUN` status. Do not use `PASS` for missing evidence.

### Verified in this sandbox on 2026-12-08

| Work item | Status | Evidence / boundary |
|---|---|---|
| Engine preflight | **PARTIAL / BLOCKED for CAD+mesh** | Python 3.11.2; `.venv` has CadQuery 2.5.2 and Gmsh 4.13.1. CadQuery import fails: `libGL.so.1` missing. Gmsh import fails: `libGLU.so.1` missing. Docker, Podman, `sbatch`, `squeue`, and `sacct` are unavailable. `/tmp/SU2-install/bin/SU2_CFD` is present and reports `SU2 v8.6.0 "Harrier"`, but this is an ephemeral path, not a provisioned/pinned runner. |
| Structured SU2 wedge | **PASS for this benchmark only** | Re-ran `scripts/su2-wedge-run.sh` with `/tmp/SU2-install/bin/SU2_CFD` to `build/su2-wedge-plan-run`. M=5.5, θ=10°, 200×100 structured quads; 20,301 restart points / 20,000 cells; final density residual `−8.009653`; restart topology/coordinates verified; β error `+1.135%`; pressure-ratio error `+0.037%`. This does not validate the inlet or the CAD-generated unstructured path. |
| Default Phase 2 inlet baseline | **PASS convergence/topology; physics not graded** | Re-ran `scripts/su2-run.sh` with the same SU2 executable to `build/remaining-plan/inlet-baseline`. Default 120×60 cosine, first-order AUSM+-up, CFL 2; 7,420 iterations; final `rms[Rho] = −8.000826`; all 7,200 quad connectivities checked and 7,381 restart points matched with zero printed coordinate error. The command used `--topology-only`; no inlet physics PASS was produced. |
| CAD → Gmsh → SU2 | **BLOCKED / NOT_RUN** | Attempted `integration/run_wedge_pipeline.sh` with the explicit SU2 path and locked `.venv` Python. It stopped at CadQuery import on missing `libGL.so.1`, before geometry or mesh generation. A direct Gmsh import separately fails on missing `libGLU.so.1`. |
| Inlet accuracy | **NOT_VALIDATED** | Prior controlled boundary-treatment and grid runs remain as documented in `docs/phase-5-inlet-run.md`: none satisfies the full requirement (both ramp shocks within 2% on a converged physical field and another grid). The residual gate remains `−8`; the all-supersonic top-boundary sensitivity had backflow and is not an acceptable substitute. |
| Cockpit/API production connection | **NOT_STARTED past local API harness** | No remote identity provider, tenant authorization, production execution isolation, TLS ingress, object storage, retention controls, or connected frontend transport were provisioned. Keep the service local-only. |
| Isolator RANS / Slurm | **BLOCKED for requested cluster evidence** | Existing 20-step RANS startup smoke is not converged or validated. No scheduler client/controller or cluster credentials are available; no Slurm job was submitted. |
| Standards / license sign-off | **BLOCKED on authoritative sources/reviewers** | Repository inventory remains `UNVERIFIED`; no controlled standards corpus or qualified engineering/legal approval was supplied. |

The run outputs are under ignored `build/` for this sandbox session; the SU2 executable and earlier experiment directories under `/tmp` are ephemeral and are not committed. Reproduce the structured wedge and inlet baselines with an explicit `SU2_BIN` on a provisioned runner. Do not cite the structured wedge pass as unstructured-mesh or inlet evidence.
