# AeroForge AI

AeroForge is a React/TypeScript engineering cockpit with a tested analytical core and a deterministic in-browser 2-D Euler wedge benchmark. The first release profile is intentionally narrow: `validated-wedge-euler-v1` exposes only Mission Control and Wedge Verification. It is **not** a connected CAD/CFD platform, a certification tool, or a multi-tenant service.

The extended cockpit remains available only as an explicitly labelled demo build. Its local integration harness, durable-service contracts, and deployment manifests are scaffolds for operator review; none are production, compliance, or physics-validation evidence. Read [`docs/adr-001-initial-production-scope.md`](docs/adr-001-initial-production-scope.md) for the release decision and [`docs/production-operator-handoff.md`](docs/production-operator-handoff.md) for the blocked last-mile gates. The Drive roadmap reconciliation is in [`docs/review-implementation-2026-12-13.md`](docs/review-implementation-2026-12-13.md).

## Capability status

| Area | Current status | Boundary |
| --- | --- | --- |
| Wedge benchmark | Browser finite-volume Euler solve, exact oblique-shock comparison, deterministic tests, cancellation and hash-manifested local downloads | A reproducible browser software result is not an external solver record, measurement, certification, or production CFD evidence |
| External CFD / CAD / FEA | `UNAVAILABLE` in the production profile; immutable-runner, provenance, evidence, and API interfaces exist as fail-closed foundations | No external engine is connected or promoted; no RANS, structural, general CAD, or measured result is claimed |
| Geometry / export | Production downloads are limited to `wedge.step`, `report.md`, and `cep.bundle.zip` from the browser wedge run | No general STEP/IGES/STL/BREP/OBJ/DXF/VTK/OpenFOAM/PDF export service exists |
| Durable service | PostgreSQL schema/repository, content-addressed-store contract, OpenAPI, OIDC/RBAC, retention and Kubernetes foundations | The production API/worker intentionally returns unavailable/blocked until the durable adapters and operator controls are wired |
| Compliance / policy | Deterministic policy, audit, signature, and readiness checks are available for development | Thresholds and labels are illustrative; there is no legal, export-control, standards, or security certification |
| Knowledge / optimization / LLM | Demo-only panels are excluded from the production build | No connected graph/retrieval service, optimizer, Ollama, or remote LLM gateway |
| Deployment | Production build scope check, image-lock/SBOM/scan contract, evidence matrix, and hardened Kubernetes skeleton | No immutable runner, registry, cluster, Slurm host, object store, identity provider, or production deployment is available in this sandbox |

**Provenance labels:** `DERIVED` means computed from tested relations; `SOLVED` means produced by the browser benchmark solver or an actually executed tool, without implying validation; `EVALUATED` means deterministic software rules ran, without implying their authority; `SIMULATED` means fixtures/timers; `SCAFFOLD` means prepared for an external engine but not executed by it; `UNAVAILABLE` means no defensible value exists yet; `MIXED SOURCES` indicates a panel combines categories. A valid case file is not a solver run, and convergence alone is not validation.

Export-control thresholds shown in the demonstration are invented placeholders. **ILLUSTRATIVE POLICY — NOT LEGAL ADVICE.** Do not use the preview verdicts for export decisions.

## Quickstart

Requirements: Node.js 20 or newer.

```bash
npm ci
npm run dev
```

Production-scope build and preview:

```bash
npm run build:production
npm run preview
```

`npm run build` retains the extended demo profile for local review; it is not the
production release artifact. `npm run build:production` selects a separate
production entrypoint, bundles only the two allowed sections, and fails if the
built HTML contains demo/scaffold panels or unsupported capability labels. The
browser worker remains inline and the demo-profile CI browser test exercises both
normal execution and fallback when a worker fails.

## Quality checks

```bash
npm run typecheck
npm run lint
npm test             # default suite; excludes the slower golden solve tests
npm run test:golden  # wedge solver against analytic theory
npm run test:inlet   # inlet ramp-shock checks
npm run test:all     # includes the golden tests
npm run test:e2e     # Playwright against the production build (Chromium required)
npm audit --audit-level=high
```

Optional Python integration-contract checks (Python 3.11):

```bash
python3 -m venv .venv
.venv/bin/pip install -r integration/requirements.lock
.venv/bin/pip install --no-deps --no-build-isolation -e integration
.venv/bin/python -m unittest discover -s integration/tests -v
.venv/bin/pip-audit -r integration/requirements.lock
```

CI runs typechecking, lint, the default tests, both build profiles, dependency audits for the Node and Python locks, browser worker/fallback tests, physics goldens, CEP bundle verification, SU2 input/schema and synthetic-parser checks, integration contract tests, and policy/signature/Kubernetes checks. Synthetic SU2 fixtures are explicitly labeled and are not treated as evidence of a real run. The CadQuery/Gmsh/SU2 end-to-end toolchain is optional and is not claimed to have run in CI.

Production promotion is intentionally fail-closed until an operator supplies the immutable image lock, signed provenance, SBOM, vulnerability scan, Kubernetes substitutions, approved KMS/HSM reference, tenant identity/storage configuration, and a real two-grid calibrated evidence matrix. Local checks report those missing inputs as `INCOMPLETE` rather than silently passing.

## Repository map

- `src/lib/` — physics, Euler solver, case writers, result parsing, CEP and policy logic.
- `src/workers/` and `src/hooks/` — worker transport and wedge solve orchestration.
- `src/components/` — cockpit panels; the per-panel provenance registry is in `src/App.tsx`.
- `oracle/`, `policy/`, `scripts/`, `deploy/` — independent checks and external-engine/deployment scaffolding.
- `docs/phase-*.md` — phase evidence and limitations.
- `docs/mock-inventory.md` and `docs/license-and-runtime-matrix.md` — current demo/scaffold inventory and external-runtime boundaries.
- `docs/execution-plan-from-review.md` — prioritized next work. The wedge benchmark is complete; inlet higher-order convergence and physics grading are the next external-engine gates.
