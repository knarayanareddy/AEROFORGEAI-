# ADR-001: Initial production scope

**Status:** Accepted for the first release boundary
**Date:** 2026-12-13
**Scope identifier:** `validated-wedge-euler-v1`

## Decision

The first production-profile release is a deliberately narrow **offline wedge/Euler
verification cockpit**:

- A deterministic in-browser finite-volume Euler solve.
- A comparison against exact oblique-shock theory.
- User-visible residual, shock-angle, pressure-ratio, cancellation, and run-log
  state for that browser solve.
- A narrowly scoped STEP/report/CEP download produced by that browser run.
- Explicit provenance and limitations for every result.

The production profile exposes only Mission Control and Wedge Verification. The
extended CAD, external CFD, knowledge, validation-preview, optimization, and
export-handoff panels remain demo-profile capabilities and are not reachable from
the production navigation.

## Explicitly not in this release

The following are not production capabilities in `validated-wedge-euler-v1`:

- CadQuery, Gmsh, SU2, OpenFOAM, CalculiX, AgentFEM, or any other external
  engine execution.
- General-purpose CAD generation or arbitrary CAD format conversion.
- Phase 2 inlet validation, RANS, isolator, Slurm, or cluster execution.
- FEA, thermal analysis, material allowables, or safety factors.
- Multi-user jobs, customer data, tenant isolation, or protected-data handling.
- Retrieval, knowledge-graph answers, LLM orchestration, or optimization.
- Export-control, ITAR/EAR, AS9100, certification, or legal compliance claims.
- IGES, STL, BREP, OBJ, DXF, VTK, OpenFOAM-case, PDF, or generic CFD exports.

## Why this boundary is safe to implement now

The browser wedge solver has deterministic tests and an exact analytic reference.
It does not depend on a missing external runner, cluster, database, identity
provider, artifact store, or unverified engineering assumption. Keeping the
external-engine panels out of the production profile prevents a fixture or local
harness from being mistaken for a production CFD result.

This is a release boundary, not a claim that the broader AeroForge roadmap is
complete. A later release may promote external CAD/CFD or structural features
only after the corresponding runtime, V&V, security, and operations gates are
met.

## Promotion gates for the next scope

A future `cad-cfd-v2` profile must have, at minimum:

1. An immutable Linux runner image and retained SBOM/provenance.
2. A reproducible CadQuery → Gmsh → SU2 run at two mesh resolutions.
3. Independent topology, residual, and physics gates with no `NOT_RUN` result.
4. Durable metadata/object storage and a reviewed worker sandbox.
5. Server-side identity, project/tenant authorization, retention, backup, and
   operational evidence.
6. A production UI gate that rejects simulated/scaffold provenance.

Until those artifacts exist, the production profile must not expand.
