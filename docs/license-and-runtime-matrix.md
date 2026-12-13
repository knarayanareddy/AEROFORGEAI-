# External engine and runtime matrix

**Reviewed:** 2026-12-13  
**Status:** inventory for engineering planning; **not legal advice**.

The Google Drive production-integration review proposes several external projects.
Only the engines already represented in this repository are included as current
runtime dependencies. Candidate tools are recorded so a future implementation
does not silently turn a catalogue mention into a shipped dependency.

| Tool / component | Current role | Boundary | Version / identity | License or evidence status |
| --- | --- | --- | --- | --- |
| React/Vite cockpit | Static UI and offline Euler tier | In-process browser bundle | Versions in `package-lock.json` | Existing application dependencies; run `npm audit` in CI. |
| CadQuery + OCP | Optional STEP generation in the external adapter | Separate Python process/container | CadQuery `2.5.2`, OCP `7.7.2` in `integration/requirements.lock` | Package metadata is inventory only. Native OCP distribution/linking needs counsel review. |
| Gmsh | Optional external meshing adapter | Separate Python process/container | `4.13.1` | Gmsh is treated as GPLv2+ in the existing due-diligence note. Confirm obligations for the exact distribution mode. |
| SU2 | Optional external CFD runner | Fixed executable/process; never request-controlled | `8.6.0`; release archive SHA-256 is checked by the container/runner scripts | Verify the exact source release and bundled-library notices before distribution. |
| FastAPI/SQLite harness | Local development job transport | Loopback-only by default | Python 3.11; exact lock in `integration/requirements.lock` | Not a production service; no identity, tenant isolation, remote TLS or durable object store. |
| CalculiX | FEA candidate from the review | **Not present** | Not selected or pinned | Do not add until structural scope and legal/distribution review are approved. Separate-process boundary required if adopted. |
| FEniCSx / AgentFEM | FEA candidate from the review | **Not present** | Not selected or pinned | Candidate only. Requires a benchmark bake-off and dependency/license review. |
| build123d | CadQuery alternative in the review | **Not present** | Not selected or pinned | Time-boxed adapter spike only if it provides measurable value. |
| Manifold | Mesh-only boolean/check candidate | **Not present** | Not selected or pinned | May be considered for STL/3MF previews; never treat mesh output as B-rep or CFD/FEA geometry. |
| OrcaSlicer / PrusaSlicer | Optional printed test-article path | **Not present** | Not selected or pinned | AGPL tools would run as separate processes. Skip unless fabrication of non-flight test articles is actually in scope. |

## Rules for adding a tool

1. Record exact source/release, platform, image digest and artifact hashes before
   calling a run reproducible. A floating container tag is not an identity.
2. Keep GPL/AGPL or native-engine processes behind an explicit adapter boundary;
   do not import or link them into the static UI without a reviewed distribution
   plan.
3. Add a smoke test and an analytic or independently reviewed benchmark before
   showing the tool's output in a production panel.
4. Record the license text, notices, source-offer obligations and the intended
   distribution mode. A PyPI metadata field is not a legal conclusion.
5. If a source, allowable, standard edition or license review is missing, expose
   the result as `UNAVAILABLE` or keep the feature in the scaffold/offline tier.

See [`docs/integration-due-diligence.md`](./integration-due-diligence.md) and
[`docs/mock-inventory.md`](./mock-inventory.md) for the evidence and feature
status that accompany this matrix.
