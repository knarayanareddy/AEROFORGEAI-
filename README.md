# AeroForge AI

AeroForge is a static React/TypeScript engineering cockpit with a tested analytical core and an in-browser 2-D Euler wedge solver. It is **not yet** a connected CAD/CFD platform: the app has no application API, persistent job service, production CAD kernel, external CFD runtime, or connected LLM/retrieval backend.

The UI distinguishes computed values from demo content. Read [`docs/pathway-forward.md`](docs/pathway-forward.md) for the phase history, [`docs/execution-plan-from-review.md`](docs/execution-plan-from-review.md) for the execution sequence, [`docs/mock-inventory.md`](docs/mock-inventory.md) for the current replacement plan, and [`docs/integration-due-diligence.md`](docs/integration-due-diligence.md) plus [`docs/license-and-runtime-matrix.md`](docs/license-and-runtime-matrix.md) for standards/license review status. A new local-only CadQuery/Gmsh/SU2 integration harness and FastAPI job-service scaffold live under `integration/`; they are not yet connected to the cockpit or demonstrated in a real end-to-end run.

## Capability status

| Area | What works now | What is not established |
| --- | --- | --- |
| Physics | Tested oblique-shock, atmosphere and materials calculations; deterministic intent parsing; derived inlet KPIs | Not a substitute for real-gas, viscous, structural or design certification analysis |
| CFD | Browser-based 2-D inviscid Euler solver plus real SU2 v8.6.0 wedge benchmark (both shock metrics within 2%) and a first-order Phase 2 inlet run (residual/topology passed) | Inlet shock metrics miss 2% on exploratory first-order extraction; higher-order convergence open; no RANS or validated shock-train model |
| Geometry / CAD | Structured 2-D mesh generators and a planar STEP writer for the wedge workflow | No connected FreeCAD/CadQuery/CATIA kernel; legacy CAD panels are previews, not model generation |
| SU2 | Real serial v8.6.0 wedge benchmark passes both 2% gates; default Phase 2 inlet has a first-order residual-converged run and verified restart topology | Inlet shock accuracy misses 2% on the exploratory first-order scan; higher-order convergence is unresolved; run outputs are external, and the app does not attach solver results |
| Export | Wedge workflow can create a CEP ZIP with hashes and a verification report; signing/audit primitives are tested | Legacy format buttons are previews; no general STEP/IGES/STL/OpenFOAM export pipeline |
| Compliance | Demonstration policy, conformance tests, audit-chain and signature machinery | Thresholds are illustrative placeholders; this is not legal advice, export authorization, or a security certification |
| Knowledge / optimization / LLM | Honest demo panels and deterministic fixtures | No connected graph/retrieval service, optimizer, Ollama or remote LLM gateway |
| Deployment | Static site build; CI checks plus deployment scaffolds | No API or CFD worker hosted by the static site; K8s/Slurm artifacts are not evidence of a production deployment |

**Provenance labels:** `DERIVED` means computed from tested relations; `SOLVED` means produced by an actually executed solver; `EVALUATED` means deterministic software rules ran, without implying their authority; `SIMULATED` means fixtures/timers; `SCAFFOLD` means prepared for an external engine but not executed by it; `UNAVAILABLE` means no defensible value exists yet; `MIXED SOURCES` indicates a panel combines categories. A valid case file is not a solver run, and convergence alone is not validation.

Export-control thresholds shown in the demonstration are invented placeholders. **ILLUSTRATIVE POLICY — NOT LEGAL ADVICE.** Do not use the preview verdicts for export decisions.

## Quickstart

Requirements: Node.js 20 or newer.

```bash
npm ci
npm run dev
```

Production build and preview:

```bash
npm run build
npm run preview
```

The production build is intended to be self-contained, including its inlineable solver worker. CI's browser test checks that the build emits no separate solver-worker file and exercises both normal worker execution and fallback when a worker fails.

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

CI runs typechecking, lint, the default tests, production build, dependency audits for the Node and Python locks, production-browser worker/fallback tests, physics goldens, CEP bundle verification, SU2 input/schema and synthetic-parser checks, integration contract tests, and policy/signature/Kubernetes checks. Synthetic SU2 fixtures are explicitly labeled and are not treated as evidence of a real run. The CadQuery/Gmsh/SU2 end-to-end toolchain is optional and is not claimed to have run in CI.

## Repository map

- `src/lib/` — physics, Euler solver, case writers, result parsing, CEP and policy logic.
- `src/workers/` and `src/hooks/` — worker transport and wedge solve orchestration.
- `src/components/` — cockpit panels; the per-panel provenance registry is in `src/App.tsx`.
- `oracle/`, `policy/`, `scripts/`, `deploy/` — independent checks and external-engine/deployment scaffolding.
- `docs/phase-*.md` — phase evidence and limitations.
- `docs/mock-inventory.md` and `docs/license-and-runtime-matrix.md` — current demo/scaffold inventory and external-runtime boundaries.
- `docs/execution-plan-from-review.md` — prioritized next work. The wedge benchmark is complete; inlet higher-order convergence and physics grading are the next external-engine gates.
