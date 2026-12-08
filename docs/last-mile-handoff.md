# Last-mile integrations — external operator handoff

**Prepared:** 2026-12-08
**Purpose:** Everything the external engineering/HPC/legal operator must
bring, in dependency order. This is a checklist, not a PASS claim.
Nothing in this document promotes the local runner, synthetic fixtures,
mesh checks, residual convergence, or a startup run into physics validation.

Current state (as of 2026-12-08): WP0 runner is provisioned locally
(macOS, arm64, official SU2 v8.6.0 binary under Rosetta); the wedge pipeline
is executed against that runner; `docs/external-agent-run-status.md` has the
full, up-to-date gate matrix. This document is the *next* page of that
record, not a replacement.

---

## WP0 — Production engine runner (operator/CI owner)

The local runner (`integration/runner/`, `provision.sh`) is developer
evidence, not the production runner. To close WP0 and unblock WP1/WP2 you
need, on a Linux host (container preferred):

1. **Pinned toolchain** — CadQuery 2.5.2, Gmsh 4.13.1, SU2 v8.6.0 binary or
   source build. Recorded locally: macOS build via the official release zip
   (SHA-256 in `integration/runner/SU2-8.6.0-macos.sha256`).
2. **Immutable image/digest** — build
   `integration/container/Dockerfile` on Linux, record the digest, and
   commit it (e.g., in `docs/external-agent-run-status.md` or an image lock).
   A floating `python:3.11.11-slim-bookworm` tag is not a digest pin.
3. **Inventory** — SBOM (`pip freeze`, `dpkg-query -W` equivalent) and
   vulnerability scan output, retained with the run record.
4. **Sandbox** — non-root identity, network disabled by default,
   read-only root, dropped capabilities, seccomp/AppArmor, CPU/RAM/disk/
   time/process limits, explicit input/output mounts, cleanup verified.
   `integration/aeroforge_integration/exec_limited.py` enforces resource
   limits but is **not** a sandbox — do not claim isolation.
5. **Artifact store** — run bundles outside Git (object storage or a
   managed run directory), with retention policy and access control.

Exit gate: every WP0 preflight probe passes from a clean runner
(`cadquery`, `gmsh`, `gmsh --version`, `SU2_CFD --help | head -1` identifies
SU2 8.6.0) and a test job preserves full workdir + logs. Then WP1 may run
on it.

## WP1 — Wedge end-to-end (unblocked by WP0 or this local runner)

Exit gate: repeatable CAD → Gmsh → SU2 run, verified topology, passing
mesh/residual gates, unstructured physics extraction at **two grids**
(e.g., target sizes 0.08 and 0.04 m), provenance bundle.

Already implemented and test-backed: typed pipeline (`run_wedge_pipeline.sh`),
fail-closed topology gate (`pipeline_diagnostics` — restart rows matched by
PointID + actual coordinates, never row order), extractor (`unstructured.py`),
hash-sealed manifest with `verification.json` attached. The extractor is
**uncalibrated** and stays `NOT_RUN` until calibrated against a real
unstructured SU2 wedge result (two grids).

What remains:

- Run on a clean runner (local or production) and confirm the gate above.
- Add the **two-grid sensitivity** and an **independent extraction
  calibration** record to `docs/external-agent-run-status.md` before any
  physics verdict can be issued.

## WP2 — Phase 2 inlet validation (engineering owner)

**Non-negotiable controls** (from the handoff; keep them):

- Freeze the design point, geometry, mesh baseline, material assumptions,
  and shock definitions before experimentation.
- Keep the density residual criterion at **log10 −8**. Do not relax it.
- Change **one boundary-treatment factor per comparison**; keep the physical
  case and every other factor fixed. Write the changed line/parameter and the
  expected observable before the run.
- Keep structured-wedge evidence separate. No inlet validity may be inferred
  from wedge results, first-order convergence, a schema pass, or topology
  alone.

Required before this package can pass:

1. **Approved operating point + reference data** — engineering sign-off of
   the inlet inflow/ramp treatment, back-pressure range, and the reference
   benchmark/method for the two-ramp shock angles and successive pressure
   ratios. See `docs/phase-5-inlet-run.md` and `docs/isolator-rans.md`
   for the current state (first-order baseline: topology pass, residual
   convergence `rms[Rho] = −8.000826`, exploratory ramp metrics miss 2%,
   higher-order attempts did not converge).
2. **One-factor study** — for each unresolved boundary factor, document the
   expected observable first, run it with the same physical case and grid,
   and record the one-factor outcome. Rejected sensitivities (e.g.
   all-supersonic-top backflow) stay rejected, not candidate acceptance cases.
3. **Second grid + calibrated extractor** — reproduce the accepted
   boundary treatment on a finer grid, verify convergence and topology
   independently on both, calibrate the two-ramp extractor on an independent
   benchmark/mesh-resolution study, then apply the 2%-per-ramp + 2%-per-ratio
   gate.
4. Preserve residual histories, solver configs, restart states, scripts and
   hashes; attach an immutable evidence record per run.

Exit gate: both ramps pass 2% on the converged field **and** a second grid;
both topologies and conservation/consistency checks pass. Otherwise
`NOT_VALIDATED` with exact failed criteria.

## WP4 — Isolator RANS + real Slurm (HPC owner)

**Inputs required from the engineering/HPC owner:** cluster name,
scheduler/partition, account allocation, SU2 binary/container identity
(v8.6.0), MPI/module environment, scratch/persistent storage policy,
wall-time and resource limits, and the approved isolator operating point
(boundary-layer profile, temperature/pressure/Mach, turbulence inputs,
back-pressure range, physical intent behind each assumption) plus the
reference data/uncertainty basis for the shock-train/isolator quantities.

**What already exists (scripts, not runtime evidence):**
`deploy/slurm/` — `preflight.sh` (schema + banner checks, no submit),
`submit.sh` (submits `su2-inlet.sbatch`, polls sacct/squeue),
`su2-inlet.sbatch` (hardened fail-fast scaffold; the CFL note was corrected
to the accepted CFL 2 baseline; still untested against a real controller).

**Sequence:**

1. Fill `deploy/slurm/site-env.example.sh` into a site env file (never
   commit site paths or credentials), load with `load-shell.sh`, run
   `preflight.sh` on the login node.
2. Submit a **bounded harmless test job**; capture job ID, squeue/sacct
   states, exact submitted script, CPU/RAM/wall time, cancellation, timeout,
   copied-back failure logs.
3. Submit the isolator RANS smoke case and verify inputs/outputs.
4. Run **multiple duct convective times** (~1.53 ms ≈ 1,530 physical steps
   at 1 μs) — not just 20 startup steps. Track residuals, time histories,
   mass conservation, pressure profile, shock location/length, wall shear,
   and y+ from developed wall shear.
5. Time-step, inner-iteration, near-wall and refined-grid studies; compare
   to independent reference data with uncertainty and expert review.
6. Test cancellation, timeout, restart handling, scratch cleanup, artifact
   retention; update scripts/runbooks with measured site-specific values.

Exit gate: a real completed Slurm job and independent review of converged /
time- and mesh-sensitive RANS evidence. Until then: `RANS STARTUP SMOKE
ONLY`, `SLURM NOT SUBMITTED`.

## WP5 — Standards, compliance, licensing (engineering + legal owners)

Automated tools cannot complete this package. Required:

1. For each standard/reference in the inventory, record: genuine title and
   revision, authorized source, exact clause/table/page, applicability,
   assumptions, units, requirement, code mapping, test evidence,
   uncertainty, reviewer approval. Cite **only** authorized clause-level
   source material; anything without a traceable source stays unavailable.
2. Engineering/quality owner: engineering heuristics vs compliance
   distinction reviewed line-by-line.
3. Qualified counsel: review CadQuery, OCP, Gmsh, SU2, PyVista/VTK,
   native/transitive libraries, linking/distribution, attribution/notices,
   source-offer obligations, and the intended delivery architecture.
   Licensing of the wheels in `integration/requirements.lock` and the SU2
   binary is included here.
4. Pin final image digest and OS packages; retain SBOM, notices,
   vulnerability evidence, image provenance, and the signing-key process.

Exit gate: written independent engineering/quality approval and counsel
review. Until then: standards `UNVERIFIED`, distribution/licensing
`REVIEW REQUIRED`.

## WP6 — Out of scope

LLM/RAG/optimization is not in the acceptance path. If separately authorized
later, schema-constrained output, source-versioned/cited retrieval, and
reproducible optimizer inputs/results consuming only validated solver
evaluations are the minimum requirements (see the handoff §WP6).

---

**Reminder:** one evidence record per run (commit + clean/dirty state,
runner identity + digests, physical inputs, exact commands/env, exit code,
wall time, hashes, per-gate statuses, limitations/reviewer, one overall
status). Missing evidence never becomes a pass.
