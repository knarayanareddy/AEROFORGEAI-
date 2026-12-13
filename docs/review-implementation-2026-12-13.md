# Review reconciliation and implementation note

**Date:** 2026-12-13

I reviewed the repository and the Google Drive file
`aeroforgeai-integration-and-production-plan.zip`. The Drive file is a separate
Next.js/Drizzle plan tracker, not a drop-in replacement for this Vite cockpit. Its
useful guidance is the roadmap and mock inventory; its database/UI stack should
not be merged into this repository without a deliberate hosting and persistence
decision.

## Changes applied in this checkout

- Added [`mock-inventory.md`](./mock-inventory.md), classifying each visible panel,
  the local integration harness, policy files and deployment scaffolds as an
  offline tier, replacement target or unavailable state.
- Added [`license-and-runtime-matrix.md`](./license-and-runtime-matrix.md) to keep
  candidate CAD/FEA/slicer tools separate from currently selected runtimes and to
  make process/licensing boundaries explicit.
- Fixed the browser worker transport's fallback lifecycle:
  - worker instances are tracked per job rather than through one shared slot;
  - cancellation is preserved when a worker fails before or during inline
    fallback;
  - a cancelled fallback resolves as `cancelled`, never as a successful `null`
    result;
  - terminal jobs clean up their worker and stale result events are ignored;
  - local event IDs remain monotonic after the bounded event history rolls over.
- Fixed the wedge UI's mode reporting so an asynchronous worker failure is shown
  as inline fallback rather than continuing to claim that a worker is running.
- Hardened job replacement/teardown in `useJobSolve`: a new run cancels the prior
  job and a late submit cannot leave an unobserved worker or API job running.
- Added regression tests for fallback cancellation and event-ID rollover.

## Remaining promotion blockers

The plan correctly recommends—but this checkout cannot safely fake—the following:

- CadQuery/Gmsh/SU2 real-run promotion, mesh independence and calibrated physics grading;
- the PostgreSQL/object-store durable adapter, production queue, and connected API/worker;
- Kubernetes/Slurm last-mile deployment, managed signing keys, retention/restore drills,
  and operational/security review;
- FEA, an LLM gateway, retrieval, optimization or an AGPL slicer;
- legal export-control rules, standards compliance or design allowables.

Portable contracts and fail-closed foundations now exist for the durable service,
OIDC/RBAC, content-addressed artifacts, evidence matrix, OpenAPI, Kubernetes,
configuration checks, and operator handoff. They are not evidence that those
external systems are connected or ready. The local service and extended demo UI
therefore retain explicit `SCAFFOLD`, `NOT_RUN`, `SIMULATED` and `UNAVAILABLE`
labels, while the production profile excludes them entirely.
