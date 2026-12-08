# Execution plan from the AeroForge review

**Prepared:** 2026-12-08
**Source reviewed:** [AeroForge AI review & integration strategy (Google Drive)](https://drive.google.com/file/d/1S0YhreYvRId2108tpUFC9jSJeN7LWZ-v/view) — a ZIP containing a React/Vite review app, not a prose-only report.
**Repository baseline:** branch `arena/de04b053-aeroforgeai`, HEAD `a9dd63d`.

## First implementation batch status

PR A (trust/delivery fixes) has now been implemented in the current working tree: the production worker is inline with asynchronous fallback, all routed panels have an exhaustive provenance registry, the export-policy warning is shared by the UI and CEP manifest, README claims have been replaced with a status matrix, and CI now includes a full dependency audit plus Playwright Chromium coverage. Two fixable transitive advisories were patched in the lockfile; `npm audit` now reports zero vulnerabilities. Typecheck, lint, the default suite and production build pass. The Playwright test cases are registered, but browser execution remains pending the CI Chromium install because this sandbox has no browser binary.

## Executive decision

Do not start by adding an LLM, an optimizer, multiple solver families, or cloud/HPC orchestration. First prove one real, reproducible external-engine run and connect it to the existing provenance and verification machinery. Keep the current React cockpit and its browser Euler solver as the offline Tier 1 path; add external engines behind process-isolated adapters and a single job/artifact contract. Grow from a wedge with an analytic answer to a tagged CAD → mesh → CFD → post-processing vertical slice, then add RANS and the more complex inlet use case.

The review's architectural spine is sound: **replace the data source, not the UI; keep physics and provenance contracts stable; wrap heavy/native or copyleft engines; embed only where licensing and operational fit are clear; and declare a run complete only after machine-checkable gates pass.** The repository already implements much of its originally proposed foundation, so the plan below is a reconciliation and execution sequence—not a restart from the review's older snapshot.

## What the review says, and what this checkout establishes

### Capabilities already in the repository

- Derived, tested oblique-shock, atmosphere and material calculations; deterministic intent parsing that rejects unsupported/inconsistent inputs.
- A real in-browser 2-D inviscid Euler solver on structured grids, plus analytic wedge and inlet checks. This is useful as a low-cost verification tier; it is not a viscous/RANS or validated aircraft-design capability.
- Structured mesh/case writers, a planar STEP writer, CEP ZIP/signature/audit primitives, export-policy machinery, and SU2/Slurm scaffolding.
- CI workflows for typechecking, lint, unit tests, build, golden physics, bundle checks, SU2 schema/results-parser checks, and policy/security-related checks.

### Still unproven or absent

- A real SU2 v8.6.0 structured-wedge benchmark passes convergence, restart point-order/topology validation, and both 2% shock gates. The Phase 2 inlet also has a first-order residual-converged run and verified topology, but exploratory first-ramp metrics miss 2% and higher-order attempts did not converge. Synthetic parser fixtures remain separately labelled.
- The local CadQuery 2.5.2 → Gmsh 4.13.1 → SU2 8.6.0 wedge adapter, SU2 history/restart-field diagnostics, provenance bundle, and FastAPI/SQLite job-service harness are now implemented under `integration/`. Contract tests pass, but no real CAD/Gmsh/SU2 end-to-end run has been demonstrated: this runtime lacks the graphics shared libraries required by the CAD wheels and has no pinned/persistent SU2 runner (an ephemeral v8.6.0 binary existed in `/tmp` for the earlier structured-wedge benchmark, which is separate evidence). A typed local API/SSE transport now exists; the front end is not connected to a verified engine. The emitted unstructured-mesh report explicitly leaves physics verification `NOT_RUN`.
- The new service stores jobs/events locally and exposes authenticated job/SSE/cancel/artifact routes, but remains a single-user localhost harness—not a production job service. There is no identity provider, multi-tenant authorization, persistent object store, or safe public deployment. Vercel/static hosting still cannot host CFD execution.
- Knowledge graph, optimization loop, and LLM integration are not functional backends. Treat them as unavailable/simulated until a real service produces evidence.
- Export-control thresholds remain illustrative placeholders; working policy/signature machinery is not legal approval or a security certification.

### Pre-batch verification baseline

The original review of this checkout, before PR A changes, ran the following after `npm ci`:

- `npm run typecheck`: pass.
- `npm run lint`: pass.
- `npm test`: 32 test files; 435 passed, 1 skipped. The default command excludes the slower golden files.
- `npm run build`: pass, but emits `dist/index.html` **and** `dist/solver.worker-cJGUHPM3.js` (25.34 kB). The single-file claim is therefore not true for the worker path.
- `npm audit --omit=dev --audit-level=high`: 0 production vulnerabilities. `npm ci` reports 2 dev-chain findings (1 critical, 1 low); CI currently has no `npm audit` gate.

At review time I had not run SU2, FreeCAD/CadQuery, Gmsh, OpenFOAM, PyVista, Slurm, or a browser end-to-end session. Since then, the real SU2 wedge benchmark passed both 2% gates, and the Phase 2 inlet reached its first-order residual target with restart topology verified. Inlet shock accuracy remains unvalidated (exploratory metrics miss 2%, and higher-order runs did not converge); other engines, Slurm and browser end-to-end execution remain unverified. The review bundle also marks some catalogue licence checks as unverified.

## Priority order

### P0 — Close trust and delivery gaps first

**Scope**

1. Fix the Web Worker failure path: a missing/failed worker script currently takes the asynchronous `worker.onerror` branch and marks the solve failed instead of reaching the inline fallback. Either inline the worker in the production bundle or switch to the inline path on worker startup/runtime failure; preserve cancellation and prevent stale runs from overwriting newer results.
2. Add a browser-level production-build test that serves only the built HTML as intended and proves a wedge solve completes both with the worker and via forced worker failure. Update documentation to describe the actual output format accurately.
3. Rewrite README capability claims against the current implementation and phase docs. Use consistent labels: **DERIVED**, **SOLVED**, **SIMULATED**, **SCAFFOLD**, and **UNAVAILABLE**. Do not advertise IGES/STL/OpenFOAM/FreeCAD/LLM functionality as working when it is only a label or design target.
4. Make provenance a compile-time requirement for each top-level panel (or an equivalent enforced registry) and label mixed-source panels at the point of use. Put “illustrative policy — not legal advice” adjacent to export-control verdicts and inside exported manifests.
5. Add a dependency audit gate (`npm audit --audit-level=high`) covering runtime and development dependencies. Fix the lockfile advisories rather than silently excluding the build toolchain; do not claim an audit gate exists until CI enforces it.

**Exit gate**

- Worker success and fallback are exercised in a browser test against the production build.
- Every panel and every displayed verdict has an explicit source/status.
- README and CI commands match the actual repository; production audit gate is green.

### P1 — First external-engine proof: run the existing SU2 wedge case

This is the highest-value, lowest-scope real-engine experiment because the case generator, schema validator, harness, parser and analytic answer already exist.

**Sequence**

1. Use a pinned SU2 8.6.0 container or an identified binary; first verify the image/tag, binary path and `SU2_CFD --version`. Record image digest, executable version, host/runtime and exact command.
2. Run `scripts/su2-run.sh --check`, then execute the current wedge case in a clean work directory. Keep raw stdout/stderr, config, mesh, convergence history, restart and exit status together.
3. Confirm every expected output exists and is non-empty. Run the existing parser and conservative-state checks; malformed, non-finite, diverged, or missing output must fail closed.
4. Resolve the restart topology rather than assuming order: compare every restart coordinate against the generator's mesh coordinates; report maximum deviation and point count. Only then reshape fields for the existing shock extractor (or add a coordinate-based reconstruction if ordering is not preserved).
5. Extract β and pressure ratio from the actual SU2 field and grade against the analytic θ–β–M result. Compare the same geometry, boundary conditions and grid definition; report solver settings and error, not just a pass badge.
6. Promote the real run to a clearly named, provenance-bearing fixture. Remove/retire synthetic fixtures only when the real parser path is established; synthetic data may remain only if it is impossible to mistake for a real run.
7. Add the proven fixture grading to PR CI. Keep a separate opt-in/nightly/container job for actually rerunning SU2 if the image/runtime cost is too high for every PR.

**Exit gate**

- A real successful SU2 run is reproducible from the checked-in command/configuration and pinned engine identity.
- Restart coordinates/topology are verified; no topology assumption is implicit.
- The independently extracted shock angle and pressure ratio meet the documented wedge tolerance (target: within 2% of theory), and all consistency/error gates pass.
- CI grades a real-run fixture and cannot accidentally report success for synthetic or failed output.

**If the container is unavailable:** stop and record the block. Do not silently substitute another solver/version or promote synthetic fixtures as execution evidence. Arrange a machine or self-hosted runner with the exact engine before marking this phase complete.

### P2 — Build a real tagged CAD → mesh → CFD → report vertical slice

**Implementation scaffold added; execution gate still open.** `integration/` now has a version-checking CadQuery adapter, STEP sidecar tags, a Gmsh physical-group adapter, strict MSH2-to-SU2 conversion and mesh screen, SU2 history/restart-field diagnostics, and hash-checked ZIP manifest. The adapter contract tests use a tiny hand-written MSH fixture; they do not prove the external engines work together. First execute the full wedge pipeline in an environment with the required native libraries and the identified SU2 v8.6.0 binary, then add a case-appropriate unstructured physics oracle before marking P2 complete.

Once the SU2 wedge is proven, connect one real CAD/mesh chain, keeping its scope to the same simple wedge first. Avoid a broad “support every engine” abstraction before one adapter contract is exercised.

**Initial engine choices (subject to version/license verification before shipping)**

- **CAD:** CadQuery for the first parametric wedge, called from a dedicated Python adapter process. Keep its generated code/data constrained; do not execute arbitrary model-generated Python.
- **Mesh:** Gmsh behind a pinned CLI/container boundary; map stable CAD face tags to physical groups and required boundary conditions. Confirm the exact distribution/licence and its linking exception for the selected build.
- **CFD:** SU2 as a separate process/container, using the already schema-checked case writer. Do not introduce OpenFOAM in parallel.
- **Post:** PyVista in a separate worker image/process for fields, figures and KPIs; pin the VTK/PyVista stack and record its version.

**Contracts to establish before implementation**

- SI units at API boundaries; explicit unit conversion only at adapter edges and covered by tests.
- Geometry output: STEP plus stable face-tag metadata and QA report (solid validity, dimensions, volume/area, expected tags). Re-import STEP through a geometry kernel and compare the expected properties.
- Mesh output: solver mesh plus physical groups and quality report (cell count, orientation/Jacobian/quality thresholds, boundary coverage). Fail if any required tag is missing or duplicated.
- Solver request/result: validated schema, immutable input hashes, engine ID/version/image digest, resource/time limits, structured logs/events, typed failure status and output manifest.
- Artifact handoff: content-addressed files and a CEP manifest with hashes, tool identity/licence, inputs, environment, gate results and explicit provenance. Never produce a “validated” bundle after a failed gate.

**Execution boundary**

Run native, copyleft, and user-provided/generated code out of process in pinned images with no network by default, non-root identity, read-only base filesystem, bounded CPU/RAM/disk, timeout, isolated scratch directory and explicit input/output mounts. Keep untrusted execution off the browser and do not expose raw engine/MCP ports.

**Exit gate**

- UI-driven wedge parameters produce a real CAD artifact, tagged mesh, SU2 output, post-processed report and downloadable bundle.
- CAD validity, face-tag mapping, mesh-quality checks, solver consistency, physics golden checks and artifact hashes all pass.
- Every artifact records whether it is derived, solved, synthetic or unavailable, plus the tool/version that produced it.

### P3 — Add a job service and connect it without replacing the cockpit

**Local API scaffold added; production/transport exit gates still open.** `integration/aeroforge_integration/server.py` provides a bearer-protected, single-runner FastAPI service with SQLite metadata/events, SSE, cancellation, a fixed command boundary, and an allowlisted artifact route. It is loopback-default, runner-opt-in, and should remain local until the threat-model requirements in `docs/security-threat-model.md` are addressed. The cockpit now has a typed shared job contract (`src/lib/jobContract.ts`) with `WorkerTransport` (the offline default, semantics unchanged) and an opt-in `SseTransport` reached through a same-origin Vite dev proxy that injects the token server-side; jobs remain `SCAFFOLD`/`NOT_RUN` until a verified engine run exists.

Only after the CLI/container chain is stable, put a thin service around it. Keep the browser solver as the offline implementation of the same job interface.

**Recommended minimum**

- FastAPI + Pydantic schemas as the API contract; a job runner initially invoking the already proven container workflow.
- Job states with explicit transitions, cancellation, bounded concurrency, logs/progress/artifact/gate/result/error events, and durable job metadata. SQLite is acceptable for local development; choose a durable production database before multi-user use. Do not add Redis/Celery until actual concurrency/queue requirements demand it.
- `POST /v1/jobs`, `GET /v1/jobs/{id}`, `GET /v1/jobs/{id}/events` (SSE), cancellation, and content-addressed artifact download endpoints. Use same-origin/relative browser URLs and configure the front-end dev proxy; never have browser code call localhost.
- A shared TypeScript `JobTransport` contract with `WorkerTransport` and `SseTransport`; keep panels transport-agnostic. Keep current deterministic intent parsing as the validator for any future LLM-produced structured intent.
- Authentication/authorization, request limits and sandbox policy before any remote access. Start local-only; a Vercel static deployment is a UI host, not a CFD execution host.

**Exit gate**

- The same wedge scenario produces equivalent job-state semantics using the offline worker and the service transport.
- Disconnect, timeout, cancel, malformed event, retry, duplicate request and worker/service failure behaviors are tested.
- Artifacts can be fetched by hash and verified against their manifest; job results survive a service restart in the intended deployment mode.

### P4 — Raise fidelity deliberately: Euler → RANS → more complex inlet

Do not skip validation tiers or interpret a 2-D inviscid result as a design-grade scramjet result.

1. Preserve analytical relations as Tier 0 and the in-browser Euler solver as Tier 1.
2. Establish SU2 Euler as Tier 2 on shared wedge cases and quantify grid/time-step sensitivity.
3. Add a separate SU2 RANS milestone with a wall-resolved mesh, y+ target, turbulence-model details, boundary-condition verification and convergence/mesh-independence evidence. Compare cases to published/experimental reference data where available; analytic wedge checks alone are not RANS validation.
4. Only then extend the inlet toward cowl, isolator and bleed. Treat shock-train/back-pressure/separation behavior as a new physics scope, not a configuration toggle. Keep unsupported KPIs unavailable rather than inferred.
5. Cache solver evaluations by normalized input hash + mesh + engine image/version + solver settings so regression checks and future optimization are reproducible.

**Exit gate**

Every tier has a written verification/validation basis and a regression case. RANS claims are supported by the relevant reference data and uncertainty; no pass is based solely on convergence or a UI animation.

### P5 — Close security, compliance and operations before broader deployment

An initial threat model for the local harness is now recorded at `docs/security-threat-model.md`, and Python dependencies are pinned/audited. This is not an independent security review or production readiness evidence. The repository contains useful OIDC/RBAC, policy, audit, signatures and deployment scaffolds, but scaffolding/tests do not demonstrate production readiness.

- Replace illustrative export-control limits only with rules reviewed and supplied by qualified export-control counsel; retain an explicit “not legal advice” label until then. Evaluate policy server-side (OPA is the proposed authority); retire the browser policy mirror as an authorization decision while retaining conformance tests.
- Threat-model job submission, artifacts, secrets, dependencies, container escapes, denial-of-service, cross-tenant access and data retention. Add key management/rotation and verify signed manifests on the receiving side.
- Validate K8s and Slurm in a controlled test environment. Begin with one local/container path, then one real cluster run with measured CPU/memory/wall time, scheduler status, cancellation and failure-artifact retention. Site-specific directives must be documented.
- Do not claim ITAR/EAR compliance, AS9100D compliance, production OIDC, or secure deployment solely from the existing UI labels, schemas or unit tests.

**Exit gate**

A reviewed threat model, operational runbook, tested access control, production policy source, managed signing keys, measured deployment run and verified artifact chain exist before the platform is exposed to protected or customer data.

### P6 — Add LLM, knowledge retrieval and optimization only when backed by real services

These are product capabilities, not prerequisites for a real CAD/CFD integration.

- For LLM assistance, use schema-constrained structured intent; preserve quoted evidence and deterministic validation; require user approval for geometry-changing actions. Never let model output directly run as Python or shell.
- Add retrieval only with an indexed, traceable corpus and citations to source documents; unknown queries must remain explicitly unanswered.
- Add optimization only after `evaluate(parameters) → result` is deterministic, cacheable, resource-bounded and validated. Begin with a small sweep or derivative-free search; add pymoo/Bayesian/adjoint methods when the solver cost and gradients justify them.
- Select MCP/plugin interfaces only when a real maintained engine service requires them; do not expose an MCP server as a substitute for authentication, isolation or job orchestration.

**Exit gate**

All generated proposals are schema-checked, attributable and human-reviewable; retrieval results cite exact sources; optimizer runs are reproducible and consume only gated solver results.

## Global implementation rules

1. **One real vertical slice at a time.** Do not add both SU2 and OpenFOAM, multiple CAD kernels, RANS, LLM, and HPC in the same milestone.
2. **Contracts are stable; engines are replaceable.** Keep adapters behind typed, versioned inputs and outputs. Prefer process wrappers for native/coprocess/copyleft tools; embed only after dependency/licence review.
3. **Never collapse provenance states.** `DERIVED` is not `SOLVED`; a valid case file is not a solver run; convergence is not validation; a signed bundle is not a compliance decision.
4. **Fail closed.** Missing artifacts, invalid units, non-finite values, solver divergence, unknown schema fields, failed gates, or unverifiable hashes make the job failed—not green with a warning.
5. **Do not expand scope ahead of evidence.** Keep the browser Euler path and existing physics; retain synthetic fixtures as synthetic; no guessed topology, default geometry, boundary condition or engineering allowable.
6. **Update the docs with each gate.** The phase docs are the run record; this file is the sequencing plan. Change status only with reproducible artifacts and measured results.

## First implementation batch

Recommended PR order:

1. **PR A — trust fixes:** worker fallback + production-browser regression; README/status matrix; required panel provenance; policy disclaimer at verdict/manifest; production dependency audit CI gate.
2. **PR B — real SU2 runs (completed at different scopes):** built SU2 v8.6.0 and ran the structured wedge, verifying actual output/order/topology and passing the 2% shock and pressure-ratio gates. The separate Phase 2 inlet has also reached its first-order residual target and passed topology checks, but its exploratory shock metrics miss 2%; higher-order convergence and inlet physics grading remain follow-up work. Solver data stays external and opt-in integration tests read it when supplied.
3. **PR C — CAD/mesh wedge:** adapter and conversion scaffold now exists (CadQuery/Gmsh version checks, named boundary groups, mesh screen, SU2 unstructured handoff); execute the real chain and establish an unstructured physics oracle before exit.
4. **PR D — artifacts:** provenance/hash ZIP plus SU2 history and nodal conservative-field diagnostics now exist; execute against real output, add validated wall/shock KPIs and field visualizations, and demonstrate end-to-end evidence.
5. **PR E — service transport:** local FastAPI job API/SSE/cancel/artifact scaffold exists; add typed frontend transport and cockpit integration only after the CLI/container chain passes.
6. **PR F — due diligence/security:** standards citations are now explicitly unverified in the UI; Python lock audit passes and an initial threat model exists. Complete authoritative clause mapping, legal/license review, security hardening, and deployment verification.
7. **PR G onward — RANS, inlet complexity, and optional LLM/RAG/optimization**, each with its own acceptance evidence.

The critical dependency is **PR B before claiming a real external solver integration**—now satisfied for the structured wedge only—and **PR C before claiming real CAD-to-CFD**. The entire sequence can stop after any phase with an honest, useful offline application; later phases must not change the status of earlier unproven capabilities by implication.
